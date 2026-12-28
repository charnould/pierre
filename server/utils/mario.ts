import { MODEL_SPECS } from '../../shared/models'
import { modelDir } from './paths'

export const MARIO_DIR = modelDir('mario')
export const DEFAULT_MAX_TOKENS = 2048
const OVERRIDE_THRESHOLD = 0.8

export const HEADS = ['corps_etat', 'acte', 'lieu', 'espaces', 'signaux'] as const
export const FIELDS = [
  'corps_etat',
  'acte',
  'lieu',
  'espaces',
  'signaux',
  'sous_domaines_carl'
] as const

export type MarioHead = (typeof HEADS)[number]
type MarioField = (typeof FIELDS)[number]
export type MarioResult = Record<MarioField, string[]>
import type { NormalizationMode } from './mario-normalize'

export type MarioTaxonomyIndex = {
  tetes: readonly MarioHead[]
  ordre: Record<MarioHead, readonly string[]>
  lieu_parent: Record<string, string | null>
  pont_carl: Record<string, readonly string[]>
}

export type MarioConfig = {
  normalization_mode?: NormalizationMode
  max_tokens?: number
  temperatures: Record<MarioHead, number>
  seuils_f1: Record<MarioHead, Record<string, number | null>>
  tau_pmr: number
  tau_logt: number
  tau_inexp: number
  seuil_override?: number
}

export async function modelFilesPresent(): Promise<boolean> {
  const present = await Promise.all(
    MODEL_SPECS.mario.files.map((name) => Bun.file(`${MARIO_DIR}/${name}`).exists())
  )
  return present.every(Boolean)
}

// ---------------------------------------------------------------------------
// Probabilistic post-processing (L1 -> L4, bit-exact with MARIO/legalize.py)
// ---------------------------------------------------------------------------

function sigmoid(value: number): number {
  if (value >= 0) {
    const expNeg = Math.exp(-value)
    return 1 / (1 + expNeg)
  }
  const expPos = Math.exp(value)
  return expPos / (1 + expPos)
}

function buildResult(
  labels: Record<MarioHead, string[]>,
  pontCarl: Record<string, readonly string[]>
): MarioResult {
  const carlSubdomains: string[] = []
  for (const head of ['corps_etat', 'signaux'] as const) {
    for (const label of labels[head]) {
      for (const mapped of pontCarl[label] ?? []) {
        if (!carlSubdomains.includes(mapped)) carlSubdomains.push(mapped)
      }
    }
  }
  return {
    corps_etat: labels.corps_etat,
    acte: labels.acte,
    lieu: labels.lieu,
    espaces: labels.espaces,
    signaux: labels.signaux,
    sous_domaines_carl: carlSubdomains
  }
}

export function unusableResult(): MarioResult {
  return {
    corps_etat: [],
    acte: [],
    lieu: [],
    espaces: [],
    signaux: ['inexploitable'],
    sous_domaines_carl: ['inexploitable']
  }
}

export function decodeLogits(
  logits: Record<MarioHead, ArrayLike<number>>,
  config: MarioConfig,
  taxonomy: MarioTaxonomyIndex
): MarioResult {
  const probabilities = {} as Record<MarioHead, Record<string, number>>
  for (const head of HEADS) {
    const temperature = config.temperatures[head]
    if (!Number.isFinite(temperature) || temperature <= 0) {
      throw new Error(`température invalide: ${head}`)
    }
    const values = logits[head]
    const names = taxonomy.ordre[head]
    if (values.length !== names.length) {
      throw new Error(`logits ${head}: ${names.length} valeurs attendues`)
    }
    const map: Record<string, number> = {}
    for (let index = 0; index < names.length; index += 1) {
      map[names[index]!] = sigmoid((values[index] ?? 0) / temperature)
    }
    probabilities[head] = map
  }

  // L1 — Upward spatial coherence
  for (const [space, parent] of Object.entries(taxonomy.lieu_parent)) {
    if (parent) {
      probabilities.lieu[parent] = Math.max(
        probabilities.lieu[parent] ?? 0,
        probabilities.espaces[space] ?? 0
      )
    }
  }
  probabilities.lieu['toit_facade'] = Math.max(
    probabilities.lieu['toit_facade'] ?? 0,
    probabilities.corps_etat['enveloppe'] ?? 0
  )
  if (
    (probabilities.signaux['adaptation_pmr'] ?? 0) < config.tau_pmr ||
    (probabilities.lieu['logement'] ?? 0) < config.tau_logt
  ) {
    probabilities.lieu['parties_communes'] = Math.max(
      probabilities.lieu['parties_communes'] ?? 0,
      probabilities.corps_etat['ascenseur'] ?? 0
    )
  }

  // Apply calibrated F1 thresholds
  const labels = {} as Record<MarioHead, string[]>
  for (const head of HEADS) {
    const active: string[] = []
    for (const label of taxonomy.ordre[head]) {
      const threshold = config.seuils_f1[head]?.[label]
      if (threshold != null && (probabilities[head][label] ?? 0) >= threshold) {
        active.push(label)
      }
    }
    labels[head] = active
  }

  // L2 — inexploitable arbitration with high-confidence trade/act override
  const unusableProb = probabilities.signaux['inexploitable'] ?? 0
  const maxTradeProb = Math.max(
    ...Object.values(probabilities.corps_etat),
    ...Object.values(probabilities.acte)
  )
  const keepUnusable =
    unusableProb >= config.tau_inexp && maxTradeProb < (config.seuil_override ?? OVERRIDE_THRESHOLD)

  if (keepUnusable) {
    for (const head of HEADS) labels[head] = []
    labels.signaux = ['inexploitable']
  } else {
    labels.signaux = labels.signaux.filter((label) => label !== 'inexploitable')
  }

  // L3 — Asbestos coherence
  const acts = new Set(labels.acte)
  if (
    (acts.size === 1 && (acts.has('diagnostic') || acts.has('fourniture'))) ||
    (acts.has('desamiantage') && !acts.has('intervention') && !acts.has('mise_en_securite'))
  ) {
    labels.signaux = labels.signaux.filter((label) => label !== 'risque_amiante_invasif')
  }

  // L4 — Deterministic CARL projection
  return buildResult(labels, taxonomy.pont_carl)
}

/**
 * Truncates to `maxTokens` while preserving `<eos>` at the final slot (parity with
 * HuggingFace `PreTrainedTokenizerFast(truncation=True, max_length=2048)`), then pads
 * to a multiple of 8 >= 8 (matching ONNX export `Dim("seq", min=8, max=2048)`).
 */
export function padTokens(
  ids: readonly number[],
  padId: number,
  maxTokens: number = DEFAULT_MAX_TOKENS,
  eosId?: number
): { inputIds: BigInt64Array; attentionMask: BigInt64Array } {
  const trimmed =
    ids.length > maxTokens
      ? eosId !== undefined
        ? [...ids.slice(0, maxTokens - 1), eosId]
        : ids.slice(0, maxTokens)
      : ids
  const paddedLength = Math.min(maxTokens, Math.max(8, Math.ceil(trimmed.length / 8) * 8))
  const inputIds = new BigInt64Array(paddedLength)
  const attentionMask = new BigInt64Array(paddedLength)
  inputIds.fill(BigInt(padId))
  for (let index = 0; index < trimmed.length; index += 1) {
    inputIds[index] = BigInt(trimmed[index] ?? padId)
    attentionMask[index] = 1n
  }
  return { inputIds, attentionMask }
}
