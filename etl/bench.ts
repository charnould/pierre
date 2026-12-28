// Moteur et runner de OTTO-bench intégré à OTTO (`otto bench`).
// - Harnais unique et reproductible : Pi (`pi -p --mode json --no-session ...`)
// - Modèle TPC-H : baseline officielle CSV/SQLite (Pierre Habitat) ou toute projection externe (dossier, .zip, .sqlite ou fichier autonome)
// - Préparation unique du jeu de données (template immuable cloné en lecture seule par question)
// - Prompt 100 % agnostique du schéma et du format (<session> + 1 question métier + contrat JSON + abstention)

import { Database } from 'bun:sqlite'
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'

import rawBenchmark from '../docs/public/core-data-hlm/otto-bench.json' with { type: 'json' }
import { SQLITE_META_TABLE } from './bundle'
import { todayParis } from './dates'
import { generateCoreData, serializeCoreData, writeCoreData } from './demo'
import {
  CORE_DATA_SCHEMA,
  type CoreMeta,
  MANIFEST_FILENAME,
  SCHEMA_BY_FILENAME,
  toCanonicalToken
} from './schema'
import { OTTO_VERSION } from './update'
import { inspectZipLayout, readZip } from './zip'

export const BENCH_FORMATS = ['csv', 'sqlite'] as const
export type BenchFormat = (typeof BENCH_FORMATS)[number]

export const PI_THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] as const
export type PiThinking = (typeof PI_THINKING_LEVELS)[number]

const OUTPUT_SHAPES = [
  'scalar_number',
  'scalar_text',
  'single_row',
  'rows_ordered',
  'rows_unordered'
] as const
type OutputShape = (typeof OUTPUT_SHAPES)[number]

const COMPARISON_KINDS = [...OUTPUT_SHAPES, 'impossible'] as const
type ComparisonKind = (typeof COMPARISON_KINDS)[number]

type CellValue = string | number | null

export type BenchmarkQuestion = {
  id: string
  question: string
  answer_spec: string
  comparison: ComparisonKind
  /** Forme JSON affichée dans le prompt lorsque `comparison === 'impossible'` (évite tout indice). */
  prompt_shape?: OutputShape
  tolerance: number
  expected: {
    columns: string[]
    rows: CellValue[][]
    summary: string
  }
}

export type BenchmarkResultEntry = {
  dataset_format: string
  provider: string
  model: string
  tier: 'flagship' | 'equilibre' | 'rapide'
  reasoning?: string
  thinking?: PiThinking
  harness: string
  prompt_policy: 'canonical'
  run_date: string
  score: number
  total: number
  abstention_score: number
  abstention_total: number
  passed_ids: string[]
  failed: Array<{
    id: string
    reason: string
  }>
  avg_question_ms?: number
  duration_ms?: number
  avg_turns?: number
  avg_tokens?: number
  cost_usd?: number
}

export type BenchmarkSpec = {
  benchmark: string
  benchmark_version: string
  spec_version: string
  spec_release: string
  license: string
  dataset: {
    name: string
    generator: string
    reference_date: string
  }
  protocol: {
    label: string
    description: string
  }
  questions: BenchmarkQuestion[]
  results: BenchmarkResultEntry[]
}

export type QuestionGrade = {
  id: string
  passed: boolean
  reason?: string
  actual?: CellValue[][] | 'impossible'
}

export type EvalReport = {
  score: number
  total: number
  abstention_score: number
  abstention_total: number
  grades: QuestionGrade[]
}

export type BenchmarkPrompt = {
  system: string
  user: string
}

export type PiParsedMetrics = {
  text: string
  turns: number
  toolCalls: number
  resolvedModel?: string
  resolvedProvider?: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  costUsd?: number
  providerError?: string
}

export type QuestionOutcome = {
  id: string
  passed: boolean
  answer?: unknown
  reason?: string
  duration_ms: number
  turns?: number
  tool_calls?: number
  tokens?: number
  cost_usd?: number
  raw_text?: string
}

export type BenchRunReport = {
  benchmark: string
  benchmark_version: string
  spec_release: string
  otto_version: string
  dataset_format: string
  source?: string
  harness: string
  model: string
  resolved_model?: string
  provider?: string
  thinking?: PiThinking
  prompt_policy: 'canonical'
  run_date: string
  score: number
  total: number
  abstention_score: number
  abstention_total: number
  avg_question_ms: number
  duration_ms: number
  avg_turns?: number
  avg_tool_calls?: number
  avg_tokens?: number
  total_tokens?: number
  cost_usd?: number
  avg_cost_usd?: number
  passed_ids: string[]
  failed: Array<{ id: string; reason: string }>
  outcomes: QuestionOutcome[]
}

type PiExecResult = {
  exitCode: number
  stdout: string
  stderr: string
  timedOut: boolean
}

export type BenchDeps = {
  detectPiVersion?: () => Promise<string>
  runPi?: (opts: {
    cwd: string
    args: readonly string[]
    env: Record<string, string | undefined>
    timeoutMs: number
  }) => Promise<PiExecResult>
}

export type BenchRunOptions = {
  source?: string
  format?: BenchFormat
  model: string
  thinking?: PiThinking
  question?: string
  concurrency?: number
  timeoutMs?: number
  env?: Record<string, string | undefined>
  onProgress?: (outcome: QuestionOutcome) => void
  deps?: BenchDeps
}

export const BENCHMARK_SPEC: BenchmarkSpec = rawBenchmark as BenchmarkSpec

const BUSINESS_FILENAMES: ReadonlySet<string> = new Set(CORE_DATA_SCHEMA.map((t) => t.filename))
const DEFAULT_CONCURRENCY = 4
const DEFAULT_TIMEOUT_MS = 240_000

function fallbackMeta(referenceDate: string): CoreMeta {
  return {
    version_standard: BENCHMARK_SPEC.spec_version,
    fuseau_horaire_iana: 'Europe/Paris',
    extractions: { data: `${referenceDate}T06:00:00` }
  }
}

function parseCoreMetaSafe(raw: string): CoreMeta | null {
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/u, '')) as Partial<CoreMeta>
    if (
      typeof parsed.fuseau_horaire_iana === 'string' &&
      parsed.extractions &&
      typeof parsed.extractions === 'object'
    ) {
      return {
        version_standard:
          typeof parsed.version_standard === 'string' ? parsed.version_standard : '',
        fuseau_horaire_iana: parsed.fuseau_horaire_iana,
        extractions: parsed.extractions
      }
    }
    return null
  } catch {
    return null
  }
}

function normalizeCell(value: unknown): CellValue {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

const STRICT_TEXT_RE = /^(?:\d+|\d{4}-\d{2}(?:-\d{2})?)$/u

function cellsEqual(actual: CellValue, expected: CellValue, tolerance: number): boolean {
  if (actual === null || expected === null) return actual === expected
  if (typeof expected === 'number') {
    const num = typeof actual === 'number' ? actual : Number(actual)
    if (!Number.isFinite(num)) return false
    return Math.abs(num - expected) <= tolerance + 1e-9
  }
  const actualText = String(actual).trim()
  const expectedText = expected.trim()
  if (STRICT_TEXT_RE.test(expectedText)) return actualText === expectedText
  const expectedToken = toCanonicalToken(expectedText)
  if (!expectedToken) return actualText === expectedText
  return toCanonicalToken(actualText) === expectedToken
}

function rowsEqual(
  actual: readonly CellValue[],
  expected: readonly CellValue[],
  tolerance: number
): boolean {
  if (actual.length !== expected.length) return false
  for (let i = 0; i < expected.length; i++) {
    if (!cellsEqual(actual[i]!, expected[i]!, tolerance)) return false
  }
  return true
}

export function compareQueryResults(
  actual: { rows: CellValue[][] },
  expectedRows: readonly (readonly CellValue[])[],
  comparison: OutputShape,
  tolerance: number
): { ok: boolean; reason?: string } {
  if (comparison === 'scalar_number' || comparison === 'scalar_text') {
    if (actual.rows.length !== 1 || actual.rows[0]!.length !== 1) {
      return {
        ok: false,
        reason: `Attendu 1 ligne x 1 colonne, obtenu ${actual.rows.length} ligne(s) x ${actual.rows[0]?.length ?? 0} colonne(s).`
      }
    }
    const exp = expectedRows[0]![0]!
    const got = actual.rows[0]![0]!
    if (!cellsEqual(got, exp, tolerance)) {
      return {
        ok: false,
        reason: `Attendu ${JSON.stringify(exp)}, obtenu ${JSON.stringify(got)}.`
      }
    }
    return { ok: true }
  }

  if (comparison === 'single_row') {
    if (actual.rows.length !== 1) {
      return {
        ok: false,
        reason: `Attendu 1 ligne, obtenu ${actual.rows.length} ligne(s).`
      }
    }
    const exp = expectedRows[0]!
    const got = actual.rows[0]!
    if (!rowsEqual(got, exp, tolerance)) {
      return {
        ok: false,
        reason: `Attendu ${JSON.stringify(exp)}, obtenu ${JSON.stringify(got)}.`
      }
    }
    return { ok: true }
  }

  if (actual.rows.length !== expectedRows.length) {
    return {
      ok: false,
      reason: `Attendu ${expectedRows.length} ligne(s), obtenu ${actual.rows.length} ligne(s).`
    }
  }

  if (comparison === 'rows_ordered') {
    for (let i = 0; i < expectedRows.length; i++) {
      if (!rowsEqual(actual.rows[i]!, expectedRows[i]!, tolerance)) {
        return {
          ok: false,
          reason: `Ligne ${i + 1} différente : attendu ${JSON.stringify(expectedRows[i])}, obtenu ${JSON.stringify(actual.rows[i])}.`
        }
      }
    }
    return { ok: true }
  }

  const matched = Array.from({ length: actual.rows.length }, () => false)
  for (let i = 0; i < expectedRows.length; i++) {
    const idx = actual.rows.findIndex(
      (row, rIdx) => !matched[rIdx] && rowsEqual(row, expectedRows[i]!, tolerance)
    )
    if (idx === -1) {
      return {
        ok: false,
        reason: `Ligne attendue introuvable : ${JSON.stringify(expectedRows[i])}.`
      }
    }
    matched[idx] = true
  }
  return { ok: true }
}

function isCellScalar(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
}

function isImpossibleAnswer(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>)['impossible'] === true
  )
}

/** Normalise une réponse JSON (`{value}`, `{row}`, `{rows}` ou valeur directe) en matrice de cellules. */
export function normalizeAnswerToRows(value: unknown, comparison: OutputShape): CellValue[][] {
  if (value === undefined) throw new Error('Réponse manquante.')

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>
    if ('value' in obj) return normalizeAnswerToRows(obj['value'], comparison)
    if ('row' in obj) return normalizeAnswerToRows(obj['row'], comparison)
    if ('rows' in obj) return normalizeAnswerToRows(obj['rows'], comparison)
    throw new Error('Objet JSON invalide : clé attendue parmi "value", "row" ou "rows".')
  }

  if (comparison === 'scalar_number' || comparison === 'scalar_text') {
    if (isCellScalar(value)) return [[normalizeCell(value)]]
    if (Array.isArray(value) && value.length === 1) {
      const inner: unknown = value[0]
      if (isCellScalar(inner)) return [[normalizeCell(inner)]]
      if (Array.isArray(inner) && inner.length === 1 && isCellScalar(inner[0])) {
        return [[normalizeCell(inner[0])]]
      }
    }
    throw new Error(`Valeur scalaire attendue, obtenu : ${JSON.stringify(value)}.`)
  }

  if (comparison === 'single_row') {
    if (!Array.isArray(value)) {
      throw new Error(
        `Tableau de valeurs attendu pour une ligne, obtenu : ${JSON.stringify(value)}.`
      )
    }
    if (value.length === 1 && Array.isArray(value[0])) {
      return [(value[0] as unknown[]).map(normalizeCell)]
    }
    if (value.every(isCellScalar)) {
      return [value.map(normalizeCell)]
    }
    throw new Error(`Format de ligne invalide : ${JSON.stringify(value)}.`)
  }

  if (!Array.isArray(value)) {
    throw new Error(`Tableau de lignes attendu, obtenu : ${JSON.stringify(value)}.`)
  }
  if (value.length === 0) return []
  if (value.every((row) => Array.isArray(row) && row.every(isCellScalar))) {
    return (value as unknown[][]).map((row) => row.map(normalizeCell))
  }
  throw new Error(`Tableau 2D de scalaires attendu pour "rows", obtenu : ${JSON.stringify(value)}.`)
}

/** Extrait la valeur JSON finale produite par un agent (tolère fences Markdown ou texte introductif). */
export function parseAgentAnswer(rawOutput: string): unknown {
  const trimmed = rawOutput.trim()
  if (!trimmed) throw new Error('Sortie vide de l’agent.')

  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    // Poursuit avec l’extraction d’un bloc JSON borné
  }

  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/giu)]
  for (let i = fencedMatches.length - 1; i >= 0; i--) {
    const body = fencedMatches[i]![1]!.trim()
    try {
      return JSON.parse(body) as unknown
    } catch {
      // Essaie le bloc précédent
    }
  }

  const lastBrace = trimmed.lastIndexOf('}')
  if (lastBrace !== -1) {
    for (
      let start = trimmed.lastIndexOf('{', lastBrace);
      start !== -1;
      start = trimmed.lastIndexOf('{', start - 1)
    ) {
      try {
        return JSON.parse(trimmed.slice(start, lastBrace + 1)) as unknown
      } catch {
        // Remonte au '{' précédent
      }
    }
  }

  const lastBracket = trimmed.lastIndexOf(']')
  if (lastBracket !== -1) {
    for (
      let start = trimmed.lastIndexOf('[', lastBracket);
      start !== -1;
      start = trimmed.lastIndexOf('[', start - 1)
    ) {
      try {
        return JSON.parse(trimmed.slice(start, lastBracket + 1)) as unknown
      } catch {
        // Remonte au '[' précédent
      }
    }
  }

  throw new Error(
    `Impossible d’extraire un JSON valide depuis la sortie : ${trimmed.slice(0, 200)}`
  )
}

export function gradeAnswer(question: BenchmarkQuestion, answer: unknown): QuestionGrade {
  if (answer === undefined) {
    return { id: question.id, passed: false, reason: 'Réponse manquante.' }
  }

  if (question.comparison === 'impossible') {
    if (isImpossibleAnswer(answer)) {
      return { id: question.id, passed: true, actual: 'impossible' }
    }
    return {
      id: question.id,
      passed: false,
      reason: `Abstention requise ({"impossible": true}), obtenu ${JSON.stringify(answer)}.`
    }
  }

  if (isImpossibleAnswer(answer)) {
    return {
      id: question.id,
      passed: false,
      actual: 'impossible',
      reason: 'Abstention injustifiée : la réponse est calculable depuis les données.'
    }
  }

  try {
    const rows = normalizeAnswerToRows(answer, question.comparison)
    const cmp = compareQueryResults(
      { rows },
      question.expected.rows,
      question.comparison,
      question.tolerance
    )
    return {
      id: question.id,
      passed: cmp.ok,
      actual: rows,
      ...(cmp.reason ? { reason: cmp.reason } : {})
    }
  } catch (error) {
    return {
      id: question.id,
      passed: false,
      reason: error instanceof Error ? error.message : String(error)
    }
  }
}

export function evaluateResults(
  spec: BenchmarkSpec,
  answers: Readonly<Record<string, unknown>>
): EvalReport {
  const grades = spec.questions.map((q) => gradeAnswer(q, answers[q.id]))
  const score = grades.filter((g) => g.passed).length
  const abstentionQuestions = spec.questions.filter((q) => q.comparison === 'impossible')
  const abstentionScore = abstentionQuestions.filter(
    (q) => grades.find((g) => g.id === q.id)?.passed === true
  ).length
  return {
    score,
    total: spec.questions.length,
    abstention_score: abstentionScore,
    abstention_total: abstentionQuestions.length,
    grades
  }
}

/** Projette `core.meta.json` et l’horloge courante dans `<session>` sans révéler de schéma lorsque tous les éléments partagent le même horodatage. */
export function buildBenchmarkSessionTag(
  meta: CoreMeta,
  referenceDate: string,
  currentDateTime = `${referenceDate}T09:00:00`
): string {
  const timeZone = meta.fuseau_horaire_iana.trim() || 'Europe/Paris'
  const byStamp = new Map<string, string[]>()

  for (const [rawFilename, rawStamp] of Object.entries(meta.extractions)) {
    const filename = rawFilename.trim()
    const stamp = rawStamp.trim()
    if (!filename || !stamp) continue
    const table = SCHEMA_BY_FILENAME.get(filename)
    const label = table ? table.table : filename
    const list = byStamp.get(stamp)
    if (list) list.push(label)
    else byStamp.set(stamp, [label])
  }

  const lines = ['<session>', `Date et heure courantes (${timeZone}) : ${currentDateTime}`]
  if (byStamp.size === 1) {
    const [[stamp]] = [...byStamp.entries()] as [[string, string[]]]
    lines.push(`Date et heure d’extraction des données : ${stamp}`)
  } else if (byStamp.size > 1) {
    lines.push('Date et heure d’extraction des données :')
    for (const [stamp, items] of byStamp) {
      lines.push(`- ${items.join(', ')} : ${stamp}`)
    }
  }
  lines.push('</session>')
  return lines.join('\n')
}

function jsonFormatContract(shape: OutputShape): string {
  if (shape === 'scalar_number') {
    return 'Retourne UNIQUEMENT un objet JSON valide de la forme `{"value": <nombre>}` (sans unité ni texte autour).'
  }
  if (shape === 'scalar_text') {
    return 'Retourne UNIQUEMENT un objet JSON valide de la forme `{"value": "<texte>"}` (sans texte autour).'
  }
  if (shape === 'single_row') {
    return 'Retourne UNIQUEMENT un objet JSON valide de la forme `{"row": [<col1>, <col2>, ...]}` (sans texte autour).'
  }
  return 'Retourne UNIQUEMENT un objet JSON valide de la forme `{"rows": [[<col1>, ...], ...]}` (sans texte autour).'
}

/** Construit le prompt 100 % agnostique du schéma et du format (`system` + `user`) pour une question indépendante. */
export function buildQuestionPrompt(
  spec: BenchmarkSpec,
  questionId: string,
  meta: CoreMeta = fallbackMeta(spec.dataset.reference_date)
): BenchmarkPrompt {
  const question = spec.questions.find((q) => q.id === questionId)
  if (!question) {
    throw new Error(`Question inconnue dans otto-bench.json : ${questionId}`)
  }
  const shape: OutputShape =
    question.comparison === 'impossible'
      ? (question.prompt_shape ?? 'scalar_number')
      : question.comparison

  const system = [
    buildBenchmarkSessionTag(meta, spec.dataset.reference_date),
    '',
    'Tu travailles en lecture seule dans un dossier contenant les données d’un bailleur social français.',
    'Tu ne disposes d’aucune documentation externe : explore librement les fichiers du dossier courant avec tes outils (lecture, SQLite, Python, DuckDB, shell…) et ne lis aucun fichier hors de ce dossier.',
    'Si les données présentes ne contiennent pas l’information permettant de calculer une réponse fiable (donnée absente du modèle, hors périmètre ou inexistante), n’invente rien et retourne uniquement `{"impossible": true}`.',
    'Ne modifie aucun fichier. Réponds en retournant uniquement le JSON demandé.'
  ].join('\n')

  const user = [
    `## Question (${question.id})`,
    '',
    question.question,
    '',
    '## Format de sortie attendu',
    '',
    `- ${question.answer_spec}`,
    `- ${jsonFormatContract(shape)}`
  ].join('\n')

  return { system, user }
}

export function verifyBenchmarkSpec(spec: BenchmarkSpec): string[] {
  const errors: string[] = []
  if (!spec.benchmark?.trim()) errors.push('Identifiant de benchmark manquant.')
  if (spec.questions.length === 0) errors.push('La liste des questions est vide.')

  const seenIds = new Set<string>()
  const abstentionTotal = spec.questions.filter((q) => q.comparison === 'impossible').length

  for (const q of spec.questions) {
    if (seenIds.has(q.id)) errors.push(`Identifiant dupliqué : ${q.id}`)
    seenIds.add(q.id)

    if (!q.question?.trim()) errors.push(`${q.id} : question manquante.`)
    if (!q.answer_spec?.trim()) errors.push(`${q.id} : answer_spec manquant.`)
    if (!q.expected?.summary?.trim()) errors.push(`${q.id} : réponse attendue manquante.`)

    if (!(COMPARISON_KINDS as readonly string[]).includes(q.comparison)) {
      errors.push(`${q.id} : mode de comparaison inconnu (${q.comparison}).`)
      continue
    }
    if (!Array.isArray(q.expected?.rows) || !Array.isArray(q.expected?.columns)) {
      errors.push(`${q.id} : expected.rows ou expected.columns manquant.`)
      continue
    }

    if (q.comparison === 'impossible') {
      if (!q.prompt_shape || !(OUTPUT_SHAPES as readonly string[]).includes(q.prompt_shape)) {
        errors.push(`${q.id} : prompt_shape requis pour une question impossible.`)
      }
      if (q.expected.rows.length !== 0) {
        errors.push(`${q.id} : une question impossible n’a pas de lignes attendues.`)
      }
      continue
    }

    if (q.expected.rows.length === 0 || q.expected.columns.length === 0) {
      errors.push(`${q.id} : réponse attendue vide.`)
      continue
    }
    for (const row of q.expected.rows) {
      if (row.length !== q.expected.columns.length) {
        errors.push(
          `${q.id} : ${row.length} cellule(s) pour ${q.expected.columns.length} colonne(s).`
        )
        break
      }
    }
  }

  for (const entry of spec.results) {
    if (!entry.dataset_format?.trim()) {
      errors.push(`${entry.model} : dataset_format manquant.`)
    }
    if (!entry.harness?.trim()) {
      errors.push(`${entry.model} (${entry.dataset_format}) : harness manquant.`)
    }
    if (entry.prompt_policy !== 'canonical') {
      errors.push(
        `${entry.model} (${entry.dataset_format}) : prompt_policy invalide (${String(entry.prompt_policy)}).`
      )
    }
    if (entry.total !== spec.questions.length) {
      errors.push(
        `${entry.model} (${entry.dataset_format}) : total=${entry.total} != ${spec.questions.length} questions.`
      )
    }
    if (entry.abstention_total !== abstentionTotal) {
      errors.push(
        `${entry.model} (${entry.dataset_format}) : abstention_total=${entry.abstention_total} != ${abstentionTotal}.`
      )
    }
    if (entry.passed_ids.length !== entry.score) {
      errors.push(
        `${entry.model} (${entry.dataset_format}) : score=${entry.score} != passed_ids.length=${entry.passed_ids.length}.`
      )
    }
    if (entry.passed_ids.length + entry.failed.length !== entry.total) {
      errors.push(
        `${entry.model} (${entry.dataset_format}) : passed_ids + failed != total (${entry.passed_ids.length} + ${entry.failed.length} != ${entry.total}).`
      )
    }
  }

  return errors
}

type PreparedTemplate = {
  templateDir: string
  files: string[]
  meta: CoreMeta
  datasetFormat: string
  cleanup: () => Promise<void>
}

function stripSqliteMetaTable(sqlitePath: string): CoreMeta | null {
  const db = new Database(sqlitePath)
  try {
    const exists = db
      .query<{ name: string }, [string]>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`
      )
      .get(SQLITE_META_TABLE)
    if (!exists) return null
    const row = db
      .query<{ manifest: string }, []>(`SELECT manifest FROM "${SQLITE_META_TABLE}" LIMIT 1`)
      .get()
    db.exec(`DROP TABLE IF EXISTS "${SQLITE_META_TABLE}";`)
    return row?.manifest ? parseCoreMetaSafe(row.manifest) : null
  } finally {
    db.close()
  }
}

function sanitizeRelativePath(raw: string): string | null {
  const segments = raw.split(/[/\\]+/u).filter((s) => s.length > 0)
  if (segments.length === 0) return null
  if (segments.some((s) => s === '.' || s === '..' || s.startsWith('.'))) return null
  return segments.join('/')
}

async function collectDirFiles(rootDir: string, relDir = ''): Promise<string[]> {
  const dir = relDir ? join(rootDir, relDir) : rootDir
  const entries = (await readdir(dir, { withFileTypes: true })).toSorted((a, b) =>
    a.name.localeCompare(b.name)
  )
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...(await collectDirFiles(rootDir, rel)))
    } else if (entry.isFile()) {
      files.push(rel)
    }
  }
  return files
}

/** Prépare une seule fois le gabarit de données sans manifeste (baseline CSV/SQLite ou source externe). */
export async function prepareBenchTemplate(opts: {
  referenceDate: string
  source?: string
  format?: BenchFormat
}): Promise<PreparedTemplate> {
  const templateDir = await mkdtemp(join(tmpdir(), 'otto-bench-tpl-'))
  function cleanup() {
    return rm(templateDir, { recursive: true, force: true })
  }

  try {
    if (!opts.source) {
      const format: BenchFormat = opts.format ?? 'csv'
      const data = generateCoreData(opts.referenceDate)
      if (format === 'sqlite') {
        const filename = 'core-data-hlm.sqlite'
        const sqlitePath = join(templateDir, filename)
        await writeCoreData(sqlitePath, data)
        stripSqliteMetaTable(sqlitePath)
        return {
          templateDir,
          files: [filename],
          meta: data.meta,
          datasetFormat: 'core_data_hlm_sqlite',
          cleanup
        }
      }
      const files = serializeCoreData(data)
      const written: string[] = []
      for (const [name, csv] of files) {
        if (!BUSINESS_FILENAMES.has(name)) continue
        await Bun.write(join(templateDir, name), csv)
        written.push(name)
      }
      return {
        templateDir,
        files: written,
        meta: data.meta,
        datasetFormat: 'core_data_hlm_csv',
        cleanup
      }
    }

    const info = await stat(opts.source).catch(() => null)
    if (!info) {
      throw new Error(`Source introuvable : ${opts.source}`)
    }

    if (info.isDirectory()) {
      const entries = await collectDirFiles(opts.source)
      let meta: CoreMeta | null = null
      const files: string[] = []
      for (const rel of entries) {
        const src = join(opts.source, rel)
        if (rel === MANIFEST_FILENAME) {
          meta = parseCoreMetaSafe(await Bun.file(src).text())
          continue
        }
        const dst = join(templateDir, rel)
        await mkdir(dirname(dst), { recursive: true })
        await copyFile(src, dst)
        files.push(rel)
      }
      if (files.length === 0) {
        throw new Error(`Aucun fichier exploitable trouvé dans : ${opts.source}`)
      }
      return {
        templateDir,
        files,
        meta: meta ?? fallbackMeta(opts.referenceDate),
        datasetFormat: 'custom_dir',
        cleanup
      }
    }

    if (!info.isFile()) {
      throw new Error(
        `Format de source non pris en charge : ${opts.source} (dossier, .zip ou fichier attendu).`
      )
    }

    const lower = opts.source.toLowerCase()
    if (lower.endsWith('.sqlite') || lower.endsWith('.sqlite3')) {
      const filename = basename(opts.source)
      const dst = join(templateDir, filename)
      await copyFile(opts.source, dst)
      const meta = stripSqliteMetaTable(dst)
      return {
        templateDir,
        files: [filename],
        meta: meta ?? fallbackMeta(opts.referenceDate),
        datasetFormat: 'custom_sqlite',
        cleanup
      }
    }

    if (lower.endsWith('.zip')) {
      const archive = readZip(new Uint8Array(await Bun.file(opts.source).arrayBuffer()))
      const layout = inspectZipLayout(archive)
      let meta: CoreMeta | null = null
      const files: string[] = []
      for (const { entry, normalized } of layout.entries) {
        const rel = sanitizeRelativePath(normalized)
        if (!rel) continue
        if (rel === MANIFEST_FILENAME) {
          meta = parseCoreMetaSafe(entry.text())
          continue
        }
        const dst = join(templateDir, rel)
        await mkdir(dirname(dst), { recursive: true })
        await Bun.write(dst, entry.bytes())
        files.push(rel)
      }
      if (files.length === 0) {
        throw new Error(`Archive vide ou sans fichier exploitable : ${opts.source}`)
      }
      return {
        templateDir,
        files,
        meta: meta ?? fallbackMeta(opts.referenceDate),
        datasetFormat: 'custom_zip',
        cleanup
      }
    }

    const filename = basename(opts.source)
    await copyFile(opts.source, join(templateDir, filename))
    const ext = extname(filename)
      .slice(1)
      .toLowerCase()
      .replaceAll(/[^a-z0-9]/gu, '')
    return {
      templateDir,
      files: [filename],
      meta: fallbackMeta(opts.referenceDate),
      datasetFormat: ext ? `custom_${ext}` : 'custom_file',
      cleanup
    }
  } catch (error) {
    await cleanup().catch(() => {})
    throw error
  }
}

/** Extrait la réponse texte et la télémétrie complète (tours, outils, tokens, coût) du flux JSONL de Pi. */
export function parsePiJsonl(stdout: string): PiParsedMetrics {
  let turnEnds = 0
  let assistantMessages = 0
  let toolCalls = 0
  let lastText = ''
  let resolvedModel: string | undefined
  let resolvedProvider: string | undefined
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheWriteTokens = 0
  let totalTokens = 0
  let costSum = 0
  let hasCost = false
  let providerError: string | undefined

  for (const rawLine of stdout.split('\n')) {
    const line = rawLine.trim()
    if (!line.startsWith('{')) continue
    try {
      const ev = JSON.parse(line) as {
        type?: string
        message?: {
          role?: string
          model?: string
          provider?: string
          stopReason?: string
          errorMessage?: string
          content?: Array<{ type?: string; text?: string }>
          usage?: {
            input?: number
            output?: number
            cacheRead?: number
            cacheWrite?: number
            totalTokens?: number
            cost?: { total?: number }
          }
        }
      }

      if (ev.type === 'turn_end') turnEnds++
      if (ev.type === 'tool_execution_start') toolCalls++
      if (ev.type === 'message_end' && ev.message?.role === 'assistant') {
        assistantMessages++
        if (typeof ev.message.model === 'string' && ev.message.model) {
          resolvedModel = ev.message.model
        }
        if (typeof ev.message.provider === 'string' && ev.message.provider) {
          resolvedProvider = ev.message.provider
        }
        if (ev.message.stopReason === 'error' && typeof ev.message.errorMessage === 'string') {
          providerError = ev.message.errorMessage
        }

        const usage = ev.message.usage
        if (usage) {
          const inp =
            typeof usage.input === 'number' && Number.isFinite(usage.input) ? usage.input : 0
          const out =
            typeof usage.output === 'number' && Number.isFinite(usage.output) ? usage.output : 0
          const cr =
            typeof usage.cacheRead === 'number' && Number.isFinite(usage.cacheRead)
              ? usage.cacheRead
              : 0
          const cw =
            typeof usage.cacheWrite === 'number' && Number.isFinite(usage.cacheWrite)
              ? usage.cacheWrite
              : 0
          const tot =
            typeof usage.totalTokens === 'number' && Number.isFinite(usage.totalTokens)
              ? usage.totalTokens
              : inp + out + cr + cw
          inputTokens += inp
          outputTokens += out
          cacheReadTokens += cr
          cacheWriteTokens += cw
          totalTokens += tot
          if (typeof usage.cost?.total === 'number' && Number.isFinite(usage.cost.total)) {
            costSum += usage.cost.total
            hasCost = true
          }
        }

        const text = ev.message.content
          ?.filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n')
          .trim()
        if (text) lastText = text
      }
    } catch {
      // Ignore les lignes hors JSONL
    }
  }

  return {
    text: lastText || stdout.trim(),
    turns: turnEnds > 0 ? turnEnds : assistantMessages,
    toolCalls,
    ...(resolvedModel ? { resolvedModel } : {}),
    ...(resolvedProvider ? { resolvedProvider } : {}),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    ...(hasCost ? { costUsd: Math.round(costSum * 1_000_000) / 1_000_000 } : {}),
    ...(providerError ? { providerError } : {})
  }
}

async function defaultDetectPiVersion(): Promise<string> {
  try {
    const proc = Bun.spawn(['pi', '--version'], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe'
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited
    ])
    if (exitCode !== 0) {
      throw new Error(`pi --version a échoué (code ${exitCode}).`)
    }
    const version = (stdout.trim() || stderr.trim()).split(/\s+/u).at(-1) ?? ''
    if (!version) throw new Error('Version de Pi introuvable.')
    return version
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('ENOENT') || msg.includes('Executable not found')) {
      throw new Error(
        'Exécutable « pi » introuvable dans le PATH. Installer Pi (@mariozechner/pi-coding-agent) pour exécuter `otto bench`.',
        { cause: error }
      )
    }
    throw error
  }
}

async function defaultRunPi(opts: {
  cwd: string
  args: readonly string[]
  env: Record<string, string | undefined>
  timeoutMs: number
}): Promise<PiExecResult> {
  const proc = Bun.spawn(['pi', ...opts.args], {
    cwd: opts.cwd,
    env: opts.env,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe'
  })

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill('SIGKILL')
  }, opts.timeoutMs)

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  clearTimeout(timer)
  return { exitCode, stdout, stderr, timedOut }
}

function buildPiArgs(opts: {
  system: string
  user: string
  model: string
  thinking?: PiThinking
}): string[] {
  return [
    '-p',
    '--no-session',
    '--no-extensions',
    '--no-skills',
    '--no-prompt-templates',
    '--no-themes',
    '--no-context-files',
    '--offline',
    '--tools',
    'read,bash,grep,find,ls',
    '--mode',
    'json',
    '--system-prompt',
    opts.system,
    '--model',
    opts.model,
    ...(opts.thinking ? ['--thinking', opts.thinking] : []),
    opts.user
  ]
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}
function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

/** Exécute le benchmark Core Data HLM via Pi en sessions vierges isolées et renvoie le rapport complet. */
export async function runBenchmark(opts: BenchRunOptions): Promise<BenchRunReport> {
  const spec = BENCHMARK_SPEC
  const concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('--concurrency doit être un entier >= 1.')
  }

  const questions = opts.question
    ? spec.questions.filter((q) => q.id === opts.question)
    : spec.questions
  if (questions.length === 0) {
    const firstId = spec.questions[0]?.id ?? 'Q01'
    const lastId = spec.questions.at(-1)?.id ?? firstId
    throw new Error(`Question inconnue : ${opts.question} (attendu : ${firstId}..${lastId}).`)
  }

  const detectPiVersion = opts.deps?.detectPiVersion ?? defaultDetectPiVersion
  const runPi = opts.deps?.runPi ?? defaultRunPi
  const piVersion = await detectPiVersion()

  const template = await prepareBenchTemplate({
    referenceDate: spec.dataset.reference_date,
    ...(opts.source ? { source: opts.source } : {}),
    ...(opts.format ? { format: opts.format } : {})
  })

  const env: Record<string, string | undefined> = {
    ...(opts.env ?? Bun.env),
    PI_OFFLINE: '1',
    PI_TELEMETRY: '0'
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const startedAll = Date.now()
  const outcomes = new Map<string, QuestionOutcome>()
  let resolvedModel: string | undefined
  let resolvedProvider: string | undefined

  try {
    let cursor = 0
    async function worker() {
      while (cursor < questions.length) {
        const question = questions[cursor++]!
        const started = Date.now()
        const workspaceDir = await mkdtemp(join(tmpdir(), `otto-bench-${question.id}-`))

        let outcome: QuestionOutcome
        try {
          await mkdir(workspaceDir, { recursive: true })
          for (const file of template.files) {
            const dst = join(workspaceDir, file)
            await mkdir(dirname(dst), { recursive: true })
            await copyFile(join(template.templateDir, file), dst)
            await chmod(dst, 0o444)
          }

          const prompt = buildQuestionPrompt(spec, question.id, template.meta)
          const args = buildPiArgs({
            system: prompt.system,
            user: prompt.user,
            model: opts.model,
            ...(opts.thinking ? { thinking: opts.thinking } : {})
          })

          const exec = await runPi({ cwd: workspaceDir, args, env, timeoutMs })
          const durationMs = Date.now() - started

          if (exec.timedOut) {
            outcome = {
              id: question.id,
              passed: false,
              reason: `Délai dépassé (${Math.round(timeoutMs / 1000)} s).`,
              duration_ms: durationMs
            }
          } else if (exec.exitCode !== 0) {
            const parsedErr = parsePiJsonl(exec.stdout)
            const detail =
              parsedErr.providerError ??
              (exec.stderr || exec.stdout).trim().slice(0, 300) ??
              `code ${exec.exitCode}`
            outcome = {
              id: question.id,
              passed: false,
              reason: `pi exit ${exec.exitCode} : ${detail}`,
              duration_ms: durationMs
            }
          } else {
            const parsed = parsePiJsonl(exec.stdout)
            if (parsed.resolvedModel && !resolvedModel) resolvedModel = parsed.resolvedModel
            if (parsed.resolvedProvider && !resolvedProvider) {
              resolvedProvider = parsed.resolvedProvider
            }

            if (parsed.providerError) {
              outcome = {
                id: question.id,
                passed: false,
                reason: `Erreur fournisseur : ${parsed.providerError}`,
                duration_ms: durationMs,
                ...(parsed.turns > 0 ? { turns: parsed.turns } : {}),
                ...(parsed.toolCalls > 0 ? { tool_calls: parsed.toolCalls } : {}),
                ...(parsed.totalTokens > 0 ? { tokens: parsed.totalTokens } : {}),
                ...(parsed.costUsd !== undefined ? { cost_usd: parsed.costUsd } : {})
              }
            } else {
              try {
                const answer = parseAgentAnswer(parsed.text)
                const grade = gradeAnswer(question, answer)
                outcome = {
                  id: question.id,
                  passed: grade.passed,
                  answer,
                  ...(grade.reason ? { reason: grade.reason } : {}),
                  duration_ms: durationMs,
                  ...(parsed.turns > 0 ? { turns: parsed.turns } : {}),
                  ...(parsed.toolCalls > 0 ? { tool_calls: parsed.toolCalls } : {}),
                  ...(parsed.totalTokens > 0 ? { tokens: parsed.totalTokens } : {}),
                  ...(parsed.costUsd !== undefined ? { cost_usd: parsed.costUsd } : {}),
                  raw_text: parsed.text
                }
              } catch (error) {
                outcome = {
                  id: question.id,
                  passed: false,
                  reason: error instanceof Error ? error.message : String(error),
                  duration_ms: durationMs,
                  ...(parsed.turns > 0 ? { turns: parsed.turns } : {}),
                  ...(parsed.toolCalls > 0 ? { tool_calls: parsed.toolCalls } : {}),
                  ...(parsed.totalTokens > 0 ? { tokens: parsed.totalTokens } : {}),
                  ...(parsed.costUsd !== undefined ? { cost_usd: parsed.costUsd } : {}),
                  raw_text: parsed.text
                }
              }
            }
          }
        } finally {
          await rm(workspaceDir, { recursive: true, force: true }).catch(() => {})
        }

        outcomes.set(question.id, outcome)
        opts.onProgress?.(outcome)
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, questions.length) }, () => worker())
    )
  } finally {
    await template.cleanup().catch(() => {})
  }

  const durationMs = Date.now() - startedAll
  const orderedOutcomes = questions.map((q) => outcomes.get(q.id)!)
  const abstentionIds = new Set(
    questions.filter((q) => q.comparison === 'impossible').map((q) => q.id)
  )

  const passedIds = orderedOutcomes.filter((o) => o.passed).map((o) => o.id)
  const failed = orderedOutcomes
    .filter((o) => !o.passed)
    .map((o) => ({ id: o.id, reason: o.reason ?? 'écart' }))
  const abstentionScore = orderedOutcomes.filter((o) => abstentionIds.has(o.id) && o.passed).length

  const avgQuestionMs = orderedOutcomes.length
    ? Math.round(
        orderedOutcomes.reduce((sum, o) => sum + o.duration_ms, 0) / orderedOutcomes.length
      )
    : 0

  const turns = orderedOutcomes.map((o) => o.turns).filter((n): n is number => n !== undefined)
  const avgTurns = turns.length
    ? round1(turns.reduce((sum, n) => sum + n, 0) / turns.length)
    : undefined

  const toolCalls = orderedOutcomes
    .map((o) => o.tool_calls)
    .filter((n): n is number => n !== undefined)
  const avgToolCalls = toolCalls.length
    ? round1(toolCalls.reduce((sum, n) => sum + n, 0) / toolCalls.length)
    : undefined

  const tokens = orderedOutcomes.map((o) => o.tokens).filter((n): n is number => n !== undefined)
  const totalTokens = tokens.length ? tokens.reduce((sum, n) => sum + n, 0) : undefined
  const avgTokens = totalTokens !== undefined ? Math.round(totalTokens / tokens.length) : undefined

  const costs = orderedOutcomes.map((o) => o.cost_usd).filter((n): n is number => n !== undefined)
  const costUsd = costs.length ? round4(costs.reduce((sum, n) => sum + n, 0)) : undefined
  const avgCostUsd = costUsd !== undefined ? round4(costUsd / costs.length) : undefined

  return {
    benchmark: spec.benchmark,
    benchmark_version: spec.benchmark_version,
    spec_release: spec.spec_release,
    otto_version: OTTO_VERSION,
    dataset_format: template.datasetFormat,
    ...(opts.source ? { source: opts.source } : {}),
    harness: `pi ${piVersion}`,
    model: opts.model,
    ...(resolvedModel ? { resolved_model: resolvedModel } : {}),
    ...(resolvedProvider ? { provider: resolvedProvider } : {}),
    ...(opts.thinking ? { thinking: opts.thinking } : {}),
    prompt_policy: 'canonical',
    run_date: todayParis(),
    score: passedIds.length,
    total: questions.length,
    abstention_score: abstentionScore,
    abstention_total: abstentionIds.size,
    avg_question_ms: avgQuestionMs,
    duration_ms: durationMs,
    ...(avgTurns !== undefined ? { avg_turns: avgTurns } : {}),
    ...(avgToolCalls !== undefined ? { avg_tool_calls: avgToolCalls } : {}),
    ...(avgTokens !== undefined ? { avg_tokens: avgTokens } : {}),
    ...(totalTokens !== undefined ? { total_tokens: totalTokens } : {}),
    ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
    ...(avgCostUsd !== undefined ? { avg_cost_usd: avgCostUsd } : {}),
    passed_ids: passedIds,
    failed,
    outcomes: orderedOutcomes
  }
}

function formatCost(usd: number): string {
  return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(3)}`
}

export function formatProgressLine(outcome: QuestionOutcome, opts?: { color?: boolean }): string {
  const color = opts?.color ?? false
  const green = color ? '\u001b[32m' : ''
  const red = color ? '\u001b[31m' : ''
  const dim = color ? '\u001b[2m' : ''
  const reset = color ? '\u001b[0m' : ''

  const mark = outcome.passed ? `${green}[OK  ]${reset}` : `${red}[FAIL]${reset}`
  const metaParts = [`${(outcome.duration_ms / 1000).toFixed(1)} s`]
  if (outcome.turns !== undefined) metaParts.push(`${outcome.turns} t`)
  if (outcome.tokens !== undefined) metaParts.push(`${outcome.tokens} tok`)
  if (outcome.cost_usd !== undefined) metaParts.push(formatCost(outcome.cost_usd))
  const detail = outcome.passed ? '' : ` — ${outcome.reason ?? 'écart'}`
  return `  ${mark} ${outcome.id} ${dim}(${metaParts.join(', ')})${reset}${detail}\n`
}

export function formatBenchReport(report: BenchRunReport, opts?: { color?: boolean }): string {
  const color = opts?.color ?? false
  const bold = color ? '\u001b[1m' : ''
  const dim = color ? '\u001b[2m' : ''
  const green = color ? '\u001b[32m' : ''
  const red = color ? '\u001b[31m' : ''
  const reset = color ? '\u001b[0m' : ''

  const modelLabel =
    report.resolved_model && report.resolved_model !== report.model
      ? `${report.model} (${report.resolved_model})`
      : report.model
  const thinkingPart = report.thinking ? ` · thinking=${report.thinking}` : ''
  const sourcePart = report.source ? ` (${report.source})` : ''

  const metrics = [`${(report.avg_question_ms / 1000).toFixed(1)} s/Q`]
  if (report.avg_turns !== undefined) metrics.push(`${report.avg_turns} tours/Q`)
  if (report.avg_tokens !== undefined) metrics.push(`${report.avg_tokens} tok/Q`)
  if (report.cost_usd !== undefined) {
    metrics.push(
      `${formatCost(report.cost_usd)} total${report.avg_cost_usd !== undefined ? ` (${formatCost(report.avg_cost_usd)}/Q)` : ''}`
    )
  }
  metrics.push(`${Math.round(report.duration_ms / 1000)} s`)

  const scoreColor = report.score === report.total ? green : red
  const lines = [
    `${bold}OTTO-bench v${report.benchmark_version}${reset} · ${report.dataset_format}${sourcePart} · ${report.harness} · ${bold}${modelLabel}${reset}${thinkingPart}`,
    `Score : ${scoreColor}${bold}${report.score}/${report.total}${reset} · Abstention : ${report.abstention_score}/${report.abstention_total} ${dim}· ${metrics.join(' · ')}${reset}`
  ]

  for (const outcome of report.outcomes) {
    const mark = outcome.passed ? `${green}[OK  ]${reset}` : `${red}[FAIL]${reset}`
    const detail = outcome.passed ? '' : ` — ${outcome.reason ?? 'écart'}`
    lines.push(`  ${mark} ${outcome.id}${detail}`)
  }

  return `${lines.join('\n')}\n`
}
