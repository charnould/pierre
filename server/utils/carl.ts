import {
  CARL_COMMON_FIELDS,
  type CarlReclamationResult,
  type CarlRegister,
  type CarlResult,
  type CarlTravauxResult
} from '../../shared/carl'
import { MODEL_SPECS } from '../../shared/models'
import { modelDir } from './paths'

export const CARL_DIR = modelDir('carl')
export const DEFAULT_MAX_TOKENS = 512
const OVERRIDE_THRESHOLD = 0.8
const MIN_SEQ_LEN = 8
const PRIVATE_SPACES = new Set(['jardin_privatif', 'cave_dependance', 'garage_box'])

export const HEADS_BY_REGISTER = {
  reclamation: [...CARL_COMMON_FIELDS, 'code', 'integrite', 'ton'],
  travaux: [...CARL_COMMON_FIELDS, 'actes']
} as const

type SigmoidHead = (typeof CARL_COMMON_FIELDS)[number] | 'actes'
type SoftmaxHead = 'code' | 'integrite' | 'ton'
export type CarlHead = SigmoidHead | SoftmaxHead

const SIGMOID_HEADS: Record<CarlRegister, readonly SigmoidHead[]> = {
  reclamation: CARL_COMMON_FIELDS,
  travaux: [...CARL_COMMON_FIELDS, 'actes']
}

export type CarlConfig = {
  max_tokens?: number
  temperatures: Record<CarlHead, number>
  seuils_f1: Record<SigmoidHead, Record<string, number | null>>
  tau_pmr: number
  tau_logt: number
  tau_inexp: number
  seuil_override?: number
}

export type CarlOntologyIndex = {
  ordre: Record<CarlHead, readonly string[]>
  lieu_parent: Record<string, string | null>
  metier_parent: Record<string, string>
  parents_candidats: Record<string, readonly string[]>
  motif_metier: Record<string, string | null>
  motif_ouvrage: Record<string, string | null>
  masques: Record<CarlRegister, Partial<Record<SigmoidHead, readonly string[]>>>
}

export type CarlLogits = Partial<Record<CarlHead, ArrayLike<number>>>

export async function modelFilesPresent(): Promise<boolean> {
  const present = await Promise.all(
    MODEL_SPECS.carl.files.map((name) => Bun.file(`${CARL_DIR}/${name}`).exists())
  )
  return present.every(Boolean)
}

// ---------------------------------------------------------------------------
// Probabilistic post-processing (L1 -> L5, bit-exact with CARL/legalize.py)
// ---------------------------------------------------------------------------

function sigmoid(value: number): number {
  if (value >= 0) {
    const expNeg = Math.exp(-value)
    return 1 / (1 + expNeg)
  }
  const expPos = Math.exp(value)
  return expPos / (1 + expPos)
}

function softmax(logits: ArrayLike<number>, temperature: number): number[] {
  if (!Number.isFinite(temperature) || temperature <= 0) {
    throw new Error('temperature must be positive')
  }
  const scaled = Array.from({ length: logits.length }, (_, i) => (logits[i] ?? 0) / temperature)
  const maximum = Math.max(...scaled)
  const exps = scaled.map((value) => Math.exp(value - maximum))
  const total = exps.reduce((sum, value) => sum + value, 0)
  return exps.map((value) => value / total)
}

function argmax(
  names: readonly string[],
  logits: ArrayLike<number> | undefined,
  temperature: number
): string {
  if (!logits || logits.length !== names.length) {
    throw new Error(`logits: expected ${names.length} values`)
  }
  const probs = softmax(logits, temperature)
  let best = 0
  for (let i = 1; i < probs.length; i += 1) {
    if (probs[i]! > probs[best]!) best = i
  }
  return names[best]!
}

function emptyTravaux(): CarlTravauxResult {
  return {
    actes: [],
    metiers: [],
    ouvrages: [],
    lieux: [],
    espaces: [],
    imputations: [],
    signaux: ['inexploitable']
  }
}

function emptyReclamation(ton: string, signal: string): CarlReclamationResult {
  return {
    domaine: null,
    motif: null,
    integrite: null,
    ton,
    metiers: [],
    ouvrages: [],
    lieux: [],
    espaces: [],
    imputations: [],
    signaux: [signal]
  }
}

export function unusableResult(registre: 'reclamation', ton?: string): CarlReclamationResult
export function unusableResult(registre: 'travaux', ton?: string): CarlTravauxResult
export function unusableResult(registre: CarlRegister, ton?: string): CarlResult
export function unusableResult(registre: CarlRegister, ton = 'neutre'): CarlResult {
  return registre === 'travaux' ? emptyTravaux() : emptyReclamation(ton, 'inexploitable')
}

function calibrate(
  logits: CarlLogits,
  temperatures: Record<CarlHead, number>,
  order: Record<CarlHead, readonly string[]>,
  heads: readonly SigmoidHead[]
): Record<SigmoidHead, Record<string, number>> {
  const probabilities = {} as Record<SigmoidHead, Record<string, number>>
  for (const head of heads) {
    const temperature = temperatures[head]
    if (!Number.isFinite(temperature) || temperature <= 0) {
      throw new Error(`temperature must be positive: ${head}`)
    }
    const values = logits[head]
    const names = order[head]
    if (!values || values.length !== names.length) {
      throw new Error(`logits ${head}: expected ${names.length} values`)
    }
    const map: Record<string, number> = {}
    for (let i = 0; i < names.length; i += 1) {
      map[names[i]!] = sigmoid((values[i] ?? 0) / temperature)
    }
    probabilities[head] = map
  }
  return probabilities
}

function applyRegisterMask(
  probabilities: Record<SigmoidHead, Record<string, number>>,
  masks: CarlOntologyIndex['masques'],
  registre: CarlRegister
): void {
  for (const [head, names] of Object.entries(masks[registre]) as Array<
    [SigmoidHead, readonly string[] | undefined]
  >) {
    if (!names) continue
    const headProbs = probabilities[head]
    if (!headProbs) continue
    for (const name of names) {
      if (headProbs[name] != null) headProbs[name] = 0
    }
  }
}

function forceProbability(
  probabilities: Record<SigmoidHead, Record<string, number>>,
  head: SigmoidHead,
  name: string | null
): void {
  if (!name) return
  const headProbs = probabilities[head]
  headProbs[name] = Math.max(headProbs[name] ?? 0, 1)
}

function applyL1(
  probabilities: Record<SigmoidHead, Record<string, number>>,
  config: CarlConfig,
  ontology: CarlOntologyIndex
): void {
  for (const [space, parent] of Object.entries(ontology.lieu_parent)) {
    if (parent) {
      probabilities.lieux[parent] = Math.max(
        probabilities.lieux[parent] ?? 0,
        probabilities.espaces[space] ?? 0
      )
    }
  }
  probabilities.lieux['toit_facade'] = Math.max(
    probabilities.lieux['toit_facade'] ?? 0,
    probabilities.metiers['enveloppe'] ?? 0
  )
  if (
    (probabilities.signaux['pmr'] ?? 0) < config.tau_pmr ||
    (probabilities.lieux['logement'] ?? 0) < config.tau_logt
  ) {
    probabilities.lieux['parties_communes'] = Math.max(
      probabilities.lieux['parties_communes'] ?? 0,
      probabilities.metiers['ascenseur'] ?? 0
    )
  }
  for (const [ouvrage, parent] of Object.entries(ontology.metier_parent)) {
    probabilities.metiers[parent] = Math.max(
      probabilities.metiers[parent] ?? 0,
      probabilities.ouvrages[ouvrage] ?? 0
    )
  }
  for (const [ouvrage, candidates] of Object.entries(ontology.parents_candidats)) {
    const ouvrageProb = probabilities.ouvrages[ouvrage] ?? 0
    const best = Math.max(...candidates.map((name) => probabilities.metiers[name] ?? 0))
    if (best < ouvrageProb) {
      let chosen = candidates[0]!
      for (const name of candidates.slice(1)) {
        if ((probabilities.metiers[name] ?? 0) > (probabilities.metiers[chosen] ?? 0)) {
          chosen = name
        }
      }
      probabilities.metiers[chosen] = ouvrageProb
    }
  }
}

function applyThresholds(
  probabilities: Record<SigmoidHead, Record<string, number>>,
  thresholds: CarlConfig['seuils_f1'],
  order: Record<CarlHead, readonly string[]>,
  heads: readonly SigmoidHead[]
): Record<SigmoidHead, string[]> {
  const labels = {} as Record<SigmoidHead, string[]>
  for (const head of heads) {
    const active: string[] = []
    for (const name of order[head]) {
      const threshold = thresholds[head]?.[name]
      if (threshold != null && (probabilities[head][name] ?? 0) >= threshold) {
        active.push(name)
      }
    }
    labels[head] = active
  }
  return labels
}

function applyL4Amiante(labels: Record<SigmoidHead, string[]>): void {
  const actes = new Set(labels.actes)
  const purgeWeak =
    actes.size > 0 &&
    [...actes].every((acte) => acte === 'diagnostic' || acte === 'fourniture' || acte === 'frais')
  const purgeSs3 =
    actes.has('desamiantage') &&
    !actes.has('entretien') &&
    !actes.has('remplacement') &&
    !actes.has('securisation')
  if (purgeWeak || purgeSs3) {
    labels.signaux = labels.signaux.filter((name) => name !== 'amiante')
  }
}

function applyL5(
  labels: Record<SigmoidHead, string[]>,
  imputationOrder: readonly string[],
  registre: CarlRegister,
  domaine: string | null
): void {
  let imputations = [...labels.imputations]
  const actes = new Set(labels.actes ?? [])
  const lieux = new Set(labels.lieux)
  const espaces = new Set(labels.espaces)
  const signaux = new Set(labels.signaux)

  if (imputations.includes('recuperable')) {
    let purge = false
    if (
      registre === 'travaux' &&
      actes.size > 0 &&
      [...actes].every(
        (acte) =>
          acte === 'diagnostic' ||
          acte === 'desamiantage' ||
          acte === 'fourniture' ||
          acte === 'frais'
      )
    ) {
      purge = true
    }
    if (signaux.has('degradation')) purge = true
    if (
      registre === 'travaux' &&
      lieux.size === 1 &&
      lieux.has('toit_facade') &&
      actes.has('remplacement')
    ) {
      purge = true
    }
    if (
      registre === 'travaux' &&
      lieux.size > 0 &&
      [...lieux].every((lieu) => lieu === 'logement' || lieu === 'annexe') &&
      actes.has('remplacement')
    ) {
      purge = true
    }
    if (espaces.size > 0 && [...espaces].every((espace) => PRIVATE_SPACES.has(espace))) {
      purge = true
    }
    if (purge) imputations = imputations.filter((name) => name !== 'recuperable')
  }

  if (
    imputations.includes('locataire') &&
    registre === 'travaux' &&
    lieux.size === 1 &&
    lieux.has('toit_facade') &&
    actes.has('remplacement') &&
    !signaux.has('degradation') &&
    !signaux.has('surete')
  ) {
    imputations = imputations.filter((name) => name !== 'locataire')
  }

  if ((registre === 'travaux' && actes.has('desamiantage')) || signaux.has('pmr')) {
    if (!imputations.includes('bailleur')) imputations.push('bailleur')
    imputations = imputationOrder.filter((name) => imputations.includes(name))
  }

  if (registre === 'reclamation' && domaine !== 'technique' && labels.metiers.length === 0) {
    imputations = []
  }
  labels.imputations = imputations
}

export function legalize(
  logits: CarlLogits,
  config: CarlConfig,
  ontology: CarlOntologyIndex,
  registre: 'reclamation'
): CarlReclamationResult
export function legalize(
  logits: CarlLogits,
  config: CarlConfig,
  ontology: CarlOntologyIndex,
  registre: 'travaux'
): CarlTravauxResult
export function legalize(
  logits: CarlLogits,
  config: CarlConfig,
  ontology: CarlOntologyIndex,
  registre: CarlRegister
): CarlResult
export function legalize(
  logits: CarlLogits,
  config: CarlConfig,
  ontology: CarlOntologyIndex,
  registre: CarlRegister
): CarlResult {
  const sigmoidHeads = SIGMOID_HEADS[registre]
  const probabilities = calibrate(logits, config.temperatures, ontology.ordre, sigmoidHeads)
  applyRegisterMask(probabilities, ontology.masques, registre)

  let domaine: string | null = null
  let motif: string | null = null
  let integrite: string | null = null
  let ton: string | null = null
  let code: string | null = null

  if (registre === 'reclamation') {
    code = argmax(ontology.ordre.code, logits.code, config.temperatures.code)
    integrite = argmax(ontology.ordre.integrite, logits.integrite, config.temperatures.integrite)
    ton = argmax(ontology.ordre.ton, logits.ton, config.temperatures.ton)
    if (code !== 'inexploitable' && code !== 'hors_perimetre') {
      const dot = code.indexOf('.')
      domaine = code.slice(0, dot)
      motif = code.slice(dot + 1)
      if (domaine === 'technique') {
        forceProbability(probabilities, 'metiers', ontology.motif_metier[code] ?? null)
        forceProbability(probabilities, 'ouvrages', ontology.motif_ouvrage[code] ?? null)
      }
    }
  }

  applyL1(probabilities, config, ontology)
  const labels = applyThresholds(probabilities, config.seuils_f1, ontology.ordre, sigmoidHeads)

  if (registre === 'travaux') {
    const maximum = Math.max(
      ...Object.values(probabilities.metiers),
      ...Object.values(probabilities.actes)
    )
    const keepUnusable =
      (probabilities.signaux['inexploitable'] ?? 0) >= config.tau_inexp &&
      maximum < (config.seuil_override ?? OVERRIDE_THRESHOLD)
    if (keepUnusable) return emptyTravaux()
    labels.signaux = labels.signaux.filter((name) => name !== 'inexploitable')
    applyL4Amiante(labels)
    applyL5(labels, ontology.ordre.imputations, 'travaux', null)
    return {
      actes: labels.actes,
      metiers: labels.metiers,
      ouvrages: labels.ouvrages,
      lieux: labels.lieux,
      espaces: labels.espaces,
      imputations: labels.imputations,
      signaux: labels.signaux
    }
  }

  if (code === 'inexploitable' || code === 'hors_perimetre') {
    return emptyReclamation(ton ?? 'neutre', code)
  }
  labels.signaux = labels.signaux.filter(
    (name) => name !== 'inexploitable' && name !== 'hors_perimetre'
  )
  applyL5(labels, ontology.ordre.imputations, 'reclamation', domaine)
  return {
    domaine,
    motif,
    integrite,
    ton,
    metiers: labels.metiers,
    ouvrages: labels.ouvrages,
    lieux: labels.lieux,
    espaces: labels.espaces,
    imputations: labels.imputations,
    signaux: labels.signaux
  }
}

export function padBatch(
  sequences: readonly (readonly number[])[],
  padId: number,
  maxTokens: number = DEFAULT_MAX_TOKENS
): { inputIds: BigInt64Array; attentionMask: BigInt64Array; batch: number; seqLen: number } {
  const batch = sequences.length
  let maxLen = 0
  for (const seq of sequences) {
    const capped = Math.min(seq.length, maxTokens)
    if (capped > maxLen) maxLen = capped
  }
  const seqLen = Math.min(maxTokens, Math.max(MIN_SEQ_LEN, maxLen))
  const inputIds = new BigInt64Array(batch * seqLen)
  const attentionMask = new BigInt64Array(batch * seqLen)
  inputIds.fill(BigInt(padId))

  for (let b = 0; b < batch; b += 1) {
    const seq = sequences[b]!
    const offset = b * seqLen
    const len = Math.min(seq.length, seqLen)
    for (let i = 0; i < len; i += 1) {
      inputIds[offset + i] = BigInt(seq[i] ?? padId)
      attentionMask[offset + i] = 1n
    }
  }
  return { inputIds, attentionMask, batch, seqLen }
}
