import {
  type Capability,
  type ChatbotAccess,
  DEFAULT_INTERNAL_CAPABILITIES,
  type ModuleCapabilitiesMap,
  normalizeCapabilities
} from '../../shared/access'
import type { ActivityModule } from '../../shared/activities'
import { TRACE_MODES } from '../../shared/chat'
import { validateExternalApplication } from '../../shared/external-application'
import {
  DEFAULT_INSURANCE_CONFIG,
  DEFAULT_INSURANCE_MESSAGES,
  type InsuranceConfig,
  parseInsuranceConfig
} from '../../shared/insurance'
import {
  EMPTY_MODULE_ACTIONS,
  type ModuleActions,
  parseModuleActions
} from '../../shared/module-actions'
import { isPromptId, type PromptId } from '../../shared/prompts'
import {
  DEFAULT_RELOCATION_CONFIG,
  parseRelocationConfig,
  type RelocationConfig
} from '../../shared/relocation'
import { MAX_SCHEDULE_MONTHS } from '../../shared/repayment-case-file'
import { RECLASSIFY_PHASE, resolveRepaymentPhase } from '../../shared/repayment-phases'
import { CapabilitySchema, ChatbotAccessSchema } from './_schema'
import reportPrompt from './automations/report-prompt.md' with { type: 'text' }
import { openDatastore, readDatastore } from './datastore-db'
import { formatMarkdown } from './format-markdown'
import { ModuleMessageError, parseModuleMessages, sortModuleMessages } from './module-messages'
import { minimalChildEnv } from './paths'
import aboutPrompt from './prompts/about.md' with { type: 'text' }
import insurancePrompt from './prompts/insurance.md' with { type: 'text' }
import mentionPrompt from './prompts/mention.md' with { type: 'text' }
import relocationPrompt from './prompts/relocation.md' with { type: 'text' }
import repaymentPrompt from './prompts/repayment.md' with { type: 'text' }
import repliesPrompt from './prompts/replies.md' with { type: 'text' }
import { PROVIDERS_SETUP_ID } from './providers'
import { MAX_REPAYMENT_TEMPLATE_BYTES, repaymentTemplateIssue } from './repayment-documents'

const CHATBOT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/
const EMAIL_FIELDS = ['logo_inline_cid', 'message'] as const
const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const REPAYMENT_DOCUMENT_IDS = [
  'repayment/plan.docx',
  'repayment/protocole.docx',
  'repayment/diagnostic.docx',
  'repayment/courrier.docx'
] as const

const INSURANCE_LETTER_DOCX = /^insurance\/letters\/[a-z0-9_]+\.docx$/

function isRepaymentDocument(id: string): boolean {
  return (REPAYMENT_DOCUMENT_IDS as readonly string[]).includes(id)
}

function isInsuranceLetterDocument(id: string): boolean {
  return INSURANCE_LETTER_DOCX.test(id)
}

export class SetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SetupError'
  }
}

type Row = { key: string; value: Uint8Array }

const textDecoder = new TextDecoder()
const textEncoder = new TextEncoder()

function textOf(content: Uint8Array): string {
  return textDecoder.decode(content)
}

function bytesOf(text: string): Uint8Array {
  return textEncoder.encode(text)
}

type TicketsSetup = Record<string, unknown> & {
  actions: ModuleActions
  buckets?: unknown[]
}

type RepaymentSetup = Record<string, unknown> & {
  actions: ModuleActions
  phases: string[]
  tags: string[]
}

type ChatbotSetup = Record<string, unknown> & {
  id: string
  display: string
  capabilities: Capability[]
}

export const AI_CAPABILITIES_SETUP_ID = 'ai/capabilities'

type SetupCache = {
  version: string
  rows: Map<string, Uint8Array | null>
  texts: Map<string, string | null>
  lengths: Map<string, number>
  jsons: Map<string, Record<string, unknown> | null>
  prefixes: Map<string, string[]>
  ticketsReady?: { value: TicketsSetup | null }
  repaymentGaps?: string[]
  repaymentReady?: { value: RepaymentSetup | null }
  defaultChatbotReady?: { value: ChatbotSetup | null }
}

let setupCache: SetupCache | null = null

function currentCache(): {
  db: ReturnType<typeof readDatastore>['db']
  cache: SetupCache
} {
  const { db, version } = readDatastore()
  if (!setupCache || setupCache.version !== version) {
    setupCache = {
      version,
      rows: new Map(),
      texts: new Map(),
      lengths: new Map(),
      jsons: new Map(),
      prefixes: new Map()
    }
  }
  return { db, cache: setupCache }
}

function rowByteLength(id: string): number {
  const { db, cache } = currentCache()
  const cached = cache.lengths.get(id)
  if (cached !== undefined) return cached
  const row = db
    .query<{ n: number | null }, [string]>('SELECT length(value) AS n FROM settings WHERE key = ?')
    .get(id)
  const length = row?.n ?? -1
  cache.lengths.set(id, length)
  return length
}

function hasRow(id: string): boolean {
  return rowByteLength(id) >= 0
}

function readRow(id: string): Uint8Array | null {
  const { db, cache } = currentCache()
  if (cache.rows.has(id)) return cache.rows.get(id) ?? null
  const row = db.query<Row, [string]>('SELECT key, value FROM settings WHERE key = ?').get(id)
  const bytes = row ? new Uint8Array(row.value) : null
  cache.rows.set(id, bytes)
  cache.lengths.set(id, bytes ? bytes.byteLength : -1)
  return bytes
}

function readText(id: string): string | null {
  const { cache } = currentCache()
  if (cache.texts.has(id)) return cache.texts.get(id) ?? null
  const content = readRow(id)
  const text = content ? textOf(content) : null
  cache.texts.set(id, text)
  return text
}

function writeRow(id: string, content: Uint8Array): void {
  const db = openDatastore()
  try {
    db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [id, content]
    )
  } finally {
    db.close()
  }
}

function listIds(prefix: string): string[] {
  const { db, cache } = currentCache()
  const cached = cache.prefixes.get(prefix)
  if (cached) return cached
  const ids = db
    .query<{ key: string }, [string]>('SELECT key FROM settings WHERE key LIKE ? ORDER BY key')
    .all(`${prefix}%`)
    .map((row) => row.key)
  cache.prefixes.set(prefix, ids)
  return ids
}

function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

function objectOf(text: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    throw new SetupError('JSON invalide.')
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new SetupError('JSON objet requis.')
  }
  return value as Record<string, unknown>
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new SetupError(`${label} requis.`)
  return value.trim()
}

function requireStringList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new SetupError(`${label} requis.`)
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new SetupError(`${label}[${index}] requis.`)
    }
    return entry.trim()
  })
}

function buckets(
  value: unknown,
  required: readonly string[],
  namespace: string
): { id: string; label: string }[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new SetupError(`${namespace}.buckets requis.`)
  const seen = new Set<string>()
  const rows = value.map((entry, index) => {
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new SetupError(`${namespace}.buckets[${index}] requis.`)
    }
    const row = entry as { id?: unknown; label?: unknown }
    const id = requireString(row.id, `${namespace}.buckets[${index}].id`)
    const label = requireString(row.label, `${namespace}.buckets[${index}].label`)
    if (seen.has(id)) throw new SetupError(`${namespace}.buckets id en double.`)
    seen.add(id)
    return { id, label }
  })
  for (const id of required) {
    if (!seen.has(id)) throw new SetupError(`${namespace}.buckets « ${id} » requis.`)
  }
  return rows
}

function labels(value: unknown, label: string): string[] {
  return requireStringList(value, label)
}

function uniqueLabels(value: unknown, label: string): string[] {
  const rows = requireStringList(value, label)
  const seen = new Set<string>()
  for (const row of rows) {
    if (seen.has(row)) throw new SetupError(`${label} « ${row} » en double.`)
    seen.add(row)
  }
  return rows
}

function onlyKeys(root: object, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(root)) {
    if (!allowed.includes(key)) throw new SetupError(`${label}.${key} : clé inconnue.`)
  }
}

function isIana(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

const PUBLIC_FORBIDDEN_CAPABILITIES = new Set<string>([
  'records',
  'activities:write',
  'knowledge:internal'
])

function parseCapabilitiesArray(
  raw: unknown,
  scope: 'public' | 'internal',
  label: string
): Capability[] {
  if (!Array.isArray(raw)) throw new SetupError(`${label} requis.`)
  const validated: Capability[] = []
  for (const [index, entry] of raw.entries()) {
    const parsed = CapabilitySchema.safeParse(entry)
    if (!parsed.success) throw new SetupError(`${label}[${index}] invalide.`)
    if (scope === 'public' && PUBLIC_FORBIDDEN_CAPABILITIES.has(parsed.data)) {
      throw new SetupError(`Capacité « ${parsed.data} » interdite sur l’agent public.`)
    }
    validated.push(parsed.data)
  }
  return normalizeCapabilities(validated, scope)
}

function chatbotFields(root: Record<string, unknown>, id: string): ChatbotSetup {
  if (root['id'] !== id) throw new SetupError('id incohérent.')
  const display = requireString(root['display'], 'display')
  if ('community_knowledge' in root) {
    throw new SetupError('community_knowledge remplacé par capabilities.')
  }
  const scope = id === 'default' ? 'public' : 'internal'
  const capabilities = parseCapabilitiesArray(root['capabilities'], scope, 'capabilities')
  if (typeof root['attachments'] !== 'boolean') throw new SetupError('attachments requis.')
  if (id === 'default' && root['attachments']) {
    throw new SetupError('Les pièces jointes sont interdites sur l’agent public.')
  }
  if (!(TRACE_MODES as readonly string[]).includes(String(root['trace'])))
    throw new SetupError('trace requis.')
  requireStringList(root['greetings'], 'greetings')
  requireStringList(root['examples'], 'examples')
  requireString(root['disclaimer'], 'disclaimer')
  if ('instructions' in root || 'prompt' in root)
    throw new SetupError('prompt système hors du JSON.')
  const { reasoning_effort: _, ...clean } = root
  return {
    ...clean,
    id,
    display,
    capabilities,
    attachments: id === 'default' ? false : root['attachments']
  }
}

function parseAiCapabilities(root: Record<string, unknown>): ModuleCapabilitiesMap {
  const result: ModuleCapabilitiesMap = {}
  for (const [key, value] of Object.entries(root)) {
    if (!isPromptId(key)) {
      throw new SetupError(`ai/capabilities.${key} : module IA inconnu.`)
    }
    result[key] = parseCapabilitiesArray(value, 'internal', `ai/capabilities.${key}`)
  }
  return result
}

function optionalEmail(root: Record<string, unknown>, label: string) {
  const emailFrom = root['email_from']
  if (!('email_from' in root) || emailFrom == null || emailFrom === '') return
  if (typeof emailFrom !== 'string' || !EMAIL_ADDRESS.test(emailFrom.trim())) {
    throw new SetupError(`${label}.email_from invalide.`)
  }
}

function moduleActionsFrom(raw: unknown, label: string): ModuleActions {
  try {
    return parseModuleActions(raw, label)
  } catch (error) {
    throw new SetupError(error instanceof Error ? error.message : `${label}.actions invalide.`)
  }
}

function parseTickets(root: Record<string, unknown>): TicketsSetup {
  buckets(root['buckets'], ['non_traitees'], 'tickets')
  const actions = moduleActionsFrom(root['actions'], 'tickets')
  labels(root['tags'], 'tickets.tags')
  if ('prompt' in root) throw new SetupError('prompt système hors du JSON.')
  if ('external_application' in root && root['external_application'] != null) {
    const errors = validateExternalApplication(
      root['external_application'],
      'tickets.external_application'
    )
    if (errors.length > 0) throw new SetupError(errors.join('\n'))
  }
  optionalEmail(root, 'tickets')
  return {
    ...root,
    actions,
    ...(Array.isArray(root['buckets']) ? { buckets: root['buckets'] } : {})
  }
}

function parseRepayment(root: Record<string, unknown>): RepaymentSetup {
  onlyKeys(root, ['phases', 'actions', 'tags', 'senderEmail', 'schedule'], 'repayment')
  const phases = uniqueLabels(root['phases'], 'repayment.phases')
  if (phases.length < 2) throw new SetupError('repayment.phases requiert au moins deux phases.')
  if (phases.includes(RECLASSIFY_PHASE)) {
    throw new SetupError(`repayment.phases « ${RECLASSIFY_PHASE} » est réservé.`)
  }
  const actions = moduleActionsFrom(root['actions'], 'repayment')
  const tags = uniqueLabels(root['tags'], 'repayment.tags')
  const senderEmail = root['senderEmail']
  if ('senderEmail' in root && senderEmail != null && senderEmail !== '') {
    if (typeof senderEmail !== 'string' || !EMAIL_ADDRESS.test(senderEmail.trim())) {
      throw new SetupError('repayment.senderEmail invalide.')
    }
  }
  parseSchedule(root['schedule'])
  return { ...root, actions, phases, tags }
}

function parseAllowedDays(value: unknown): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new SetupError('schedule.allowedDays requis.')
  }
  const seen = new Set<number>()
  for (const [index, day] of value.entries()) {
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) {
      throw new SetupError(`schedule.allowedDays[${index}] doit être un entier de 1 à 31.`)
    }
    if (seen.has(day)) throw new SetupError(`schedule.allowedDays « ${day} » en double.`)
    seen.add(day)
  }
}

function parseSchedule(value: unknown): void {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw new SetupError('repayment.schedule requis.')
  }
  onlyKeys(
    value,
    [
      'defaultInstallments',
      'allowedDays',
      'maxEffortPercent',
      'minDailyRemainderEuros',
      'confirmAfterInstallments'
    ],
    'schedule'
  )
  const row = value as {
    defaultInstallments?: unknown
    allowedDays?: unknown
    maxEffortPercent?: unknown
    minDailyRemainderEuros?: unknown
    confirmAfterInstallments?: unknown
  }
  parseAllowedDays(row.allowedDays)
  const defaultInstallments = row.defaultInstallments
  if (
    typeof defaultInstallments !== 'number' ||
    !Number.isInteger(defaultInstallments) ||
    defaultInstallments < 1 ||
    defaultInstallments > MAX_SCHEDULE_MONTHS
  ) {
    throw new SetupError(
      `schedule.defaultInstallments doit être un entier de 1 à ${MAX_SCHEDULE_MONTHS}.`
    )
  }
  const maxEffortPercent = row.maxEffortPercent
  if (
    typeof maxEffortPercent !== 'number' ||
    !Number.isFinite(maxEffortPercent) ||
    maxEffortPercent <= 0 ||
    maxEffortPercent > 100
  ) {
    throw new SetupError('schedule.maxEffortPercent doit être un nombre > 0 et ≤ 100.')
  }
  const minDailyRemainderEuros = row.minDailyRemainderEuros
  if (
    typeof minDailyRemainderEuros !== 'number' ||
    !Number.isFinite(minDailyRemainderEuros) ||
    minDailyRemainderEuros < 0
  ) {
    throw new SetupError('schedule.minDailyRemainderEuros doit être un nombre ≥ 0.')
  }
  const confirmations = row.confirmAfterInstallments
  if (confirmations == null || typeof confirmations !== 'object' || Array.isArray(confirmations)) {
    throw new SetupError('schedule.confirmAfterInstallments requis.')
  }
  for (const [key, message] of Object.entries(confirmations)) {
    if (!/^[1-9]\d*$/.test(key)) {
      throw new SetupError(`schedule.confirmAfterInstallments.${key} : clé invalide.`)
    }
    const installments = Number(key)
    if (installments < defaultInstallments || installments >= MAX_SCHEDULE_MONTHS) {
      throw new SetupError(
        `schedule.confirmAfterInstallments.${key} doit être un entier de ${defaultInstallments} à ${MAX_SCHEDULE_MONTHS - 1}.`
      )
    }
    requireString(message, `schedule.confirmAfterInstallments.${key}`)
  }
}

function parseGlobal(root: Record<string, unknown>): {
  name: string
  timezone: string
} {
  const agentName = requireString(root['name'], 'name')
  const tz = requireString(root['timezone'], 'timezone')
  if (!isIana(tz)) throw new SetupError('fuseau IANA requis.')
  return { name: agentName, timezone: tz }
}

function parseRelocation(root: Record<string, unknown>): RelocationConfig {
  try {
    return parseRelocationConfig(root)
  } catch (error) {
    throw new SetupError(error instanceof Error ? error.message : 'relocation invalide.')
  }
}

function parseInsurance(root: Record<string, unknown>): InsuranceConfig {
  try {
    return parseInsuranceConfig(root)
  } catch (error) {
    throw new SetupError(error instanceof Error ? error.message : 'insurance invalide.')
  }
}

const MODULE_AGENTS_MD = /^(?:about|tickets|repayment|report|relocation|insurance)\/AGENTS\.md$/
const AGENTS_MD =
  /^(?:about|tickets|repayment|report|relocation|insurance)\/AGENTS\.md$|^chatbots\/[a-z0-9][a-z0-9_-]{0,63}\/AGENTS\.md$/

function agentsText(id: string): string | null {
  const text = readText(id)?.trim()
  return text ? text : null
}

function normalizeChatbotAccess(raw: unknown): ChatbotAccess {
  if (raw === undefined) return 'all'
  const parsed = ChatbotAccessSchema.safeParse(raw)
  if (!parsed.success) throw new SetupError('access invalide.')
  if (typeof parsed.data === 'string') return parsed.data
  if ('modules' in parsed.data) return { modules: [...new Set(parsed.data.modules)] }
  return { profiles: [...new Set(parsed.data.profiles)] }
}

function parseDefaultChatbot(root: Record<string, unknown>): ChatbotSetup {
  const { enabled: _, ...rest } = root
  const clean = chatbotFields(rest, 'default')
  if ('custom_data' in clean) throw new SetupError('custom_data retiré.')
  if ('access' in clean) throw new SetupError('access interdit sur l’agent public.')
  return clean
}

function parseInternalChatbot(root: Record<string, unknown>, id: string): ChatbotSetup {
  const clean = chatbotFields(root, id)
  if ('enabled' in clean || 'custom_data' in clean) throw new SetupError('champ public interdit.')
  return { ...clean, access: normalizeChatbotAccess(clean['access']) }
}

function jsonText(id: string): Record<string, unknown> | null {
  const { cache } = currentCache()
  if (cache.jsons.has(id)) return cache.jsons.get(id) ?? null
  const text = readText(id)
  let parsed: Record<string, unknown> | null = null
  if (text) {
    try {
      parsed = objectOf(text)
    } catch {
      parsed = null
    }
  }
  cache.jsons.set(id, parsed)
  return parsed
}

export function repaymentPhases(): string[] {
  const phases = repaymentReady()?.phases
  return Array.isArray(phases)
    ? phases.filter((phase: unknown): phase is string => typeof phase === 'string')
    : []
}

export function resolveStoredRepaymentPhase(stored: string | null | undefined): string {
  return resolveRepaymentPhase(stored, repaymentPhases())
}

export function relocationConfig(): RelocationConfig {
  const root = jsonText('relocation')
  if (!root) return DEFAULT_RELOCATION_CONFIG
  try {
    return parseRelocationConfig(root)
  } catch {
    return DEFAULT_RELOCATION_CONFIG
  }
}

export function insuranceConfig(): InsuranceConfig {
  const root = jsonText('insurance')
  if (!root) return DEFAULT_INSURANCE_CONFIG
  try {
    return parseInsuranceConfig(root)
  } catch {
    return DEFAULT_INSURANCE_CONFIG
  }
}

export function moduleEmailFrom(
  context: 'tickets' | 'repayment' | 'relocation' | 'insurance'
): string | null {
  if (context === 'relocation') {
    return relocationConfig().senderEmail ?? null
  }
  if (context === 'insurance') {
    return insuranceConfig().senderEmail ?? null
  }
  const root = jsonText(context)
  if (!root) return null
  try {
    if (context === 'tickets') parseTickets(root)
    else parseRepayment(root)
  } catch {
    return null
  }
  const key = context === 'repayment' ? 'senderEmail' : 'email_from'
  const value = root[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function ticketsReady(): TicketsSetup | null {
  const { cache } = currentCache()
  if (cache.ticketsReady) return cache.ticketsReady.value
  const root = jsonText('tickets')
  let ready: TicketsSetup | null = null
  if (root) {
    try {
      const parsed = parseTickets(root)
      if (hasRow('tickets/letter.docx')) ready = parsed
    } catch {
      ready = null
    }
  }
  cache.ticketsReady = { value: ready }
  return ready
}

const REPAYMENT_DOCUMENT_LABELS = {
  'repayment/plan.docx': 'Plan d’apurement',
  'repayment/protocole.docx': 'Protocole de cohésion sociale',
  'repayment/diagnostic.docx': 'Diagnostic social et financier',
  'repayment/courrier.docx': 'Courrier standard'
} as const satisfies Record<(typeof REPAYMENT_DOCUMENT_IDS)[number], string>

export function repaymentGaps(): string[] {
  const { cache } = currentCache()
  if (cache.repaymentGaps) return [...cache.repaymentGaps]
  const gaps: string[] = []
  const root = jsonText('repayment')
  if (!root) gaps.push('Configuration')
  else {
    try {
      parseRepayment(root)
    } catch {
      gaps.push('Configuration')
    }
  }
  for (const id of REPAYMENT_DOCUMENT_IDS) {
    if (!hasRow(id)) gaps.push(REPAYMENT_DOCUMENT_LABELS[id])
  }
  cache.repaymentGaps = gaps
  return [...gaps]
}

export function repaymentReady(): RepaymentSetup | null {
  const { cache } = currentCache()
  if (cache.repaymentReady) return cache.repaymentReady.value
  const root = jsonText('repayment')
  const ready = repaymentGaps().length === 0 && root ? parseRepayment(root) : null
  cache.repaymentReady = { value: ready }
  return ready
}

export function moduleActions(module: ActivityModule): ModuleActions {
  if (module === 'reclamations') return ticketsReady()?.actions ?? EMPTY_MODULE_ACTIONS
  if (module === 'impayes') return repaymentReady()?.actions ?? EMPTY_MODULE_ACTIONS
  if (module === 'relocation') return relocationConfig().actions
  if (module === 'assurances') return insuranceConfig().actions
  return EMPTY_MODULE_ACTIONS
}

export function repaymentMessages() {
  const text = readText('repayment/messages')
  if (!text || !repaymentReady()) return []
  try {
    return sortModuleMessages(parseModuleMessages(text, 'repayment'))
  } catch {
    return []
  }
}

export function relocationMessages() {
  const text = readText('relocation/messages')
  if (!text) return []
  try {
    return sortModuleMessages(parseModuleMessages(text, 'relocation'))
  } catch {
    return []
  }
}

export function insuranceMessages() {
  const text = readText('insurance/messages') ?? JSON.stringify(DEFAULT_INSURANCE_MESSAGES)
  try {
    return sortModuleMessages(parseModuleMessages(text, 'insurance'))
  } catch {
    return sortModuleMessages(
      parseModuleMessages(JSON.stringify(DEFAULT_INSURANCE_MESSAGES), 'insurance')
    )
  }
}

export function aboutReady(): { prompt: string } {
  return { prompt: agentsText('about/AGENTS.md') ?? '' }
}

const BUILTIN_PROMPTS = {
  about: aboutPrompt.trim(),
  report: reportPrompt.trim(),
  replies: repliesPrompt.trim(),
  repayment: repaymentPrompt.trim(),
  relocation: relocationPrompt.trim(),
  insurance: insurancePrompt.trim(),
  mention: mentionPrompt.trim()
} as const

export type BuiltinPromptId = keyof typeof BUILTIN_PROMPTS

export function builtinPrompt(id: BuiltinPromptId): string {
  return BUILTIN_PROMPTS[id]
}

export function moduleCapabilities(promptId: PromptId): Capability[] {
  const root = jsonText(AI_CAPABILITIES_SETUP_ID)
  if (!root || !(promptId in root)) return [...DEFAULT_INTERNAL_CAPABILITIES]
  try {
    return parseCapabilitiesArray(root[promptId], 'internal', `ai/capabilities.${promptId}`)
  } catch {
    return [...DEFAULT_INTERNAL_CAPABILITIES]
  }
}

export function moduleInstructions(module: ActivityModule | 'about'): string | null {
  if (module === 'reclamations') return agentsText('tickets/AGENTS.md')
  if (module === 'impayes') return agentsText('repayment/AGENTS.md')
  if (module === 'relocation') return agentsText('relocation/AGENTS.md')
  if (module === 'assurances') return agentsText('insurance/AGENTS.md')
  if (module === 'about') return agentsText('about/AGENTS.md')
  if (module === 'automatisations') return agentsText('report/AGENTS.md')
  return null
}

export function emailReady(): boolean {
  const html = readText('email/html') ?? ''
  if (!html.trim() || EMAIL_FIELDS.some((field) => !html.includes(`{{ ${field} }}`))) return false
  return rowByteLength('email/logo.png') > 0
}

export function defaultChatbotReady(): ChatbotSetup | null {
  const { cache } = currentCache()
  if (cache.defaultChatbotReady) return cache.defaultChatbotReady.value
  const root = jsonText('chatbots/default')
  let ready: ChatbotSetup | null = null
  if (root) {
    try {
      const chatbot = parseDefaultChatbot(root)
      if (agentsText('chatbots/default/AGENTS.md')) ready = chatbot
    } catch {
      ready = null
    }
  }
  cache.defaultChatbotReady = { value: ready }
  return ready
}

export function name(): string {
  const value = jsonText('global')?.['name']
  return typeof value === 'string' && value.trim() ? value.trim() : 'PIERRE'
}

export function timezone(): string {
  const value = jsonText('global')?.['timezone']
  return typeof value === 'string' && isIana(value.trim()) ? value.trim() : 'Europe/Paris'
}

export function internalChatbot(id: string): ChatbotSetup | null {
  if (id === 'default' || !CHATBOT_ID.test(id)) return null
  const root = jsonText(`chatbots/${id}`)
  if (!root) return null
  try {
    const chatbot = parseInternalChatbot(root, id)
    if (!agentsText(`chatbots/${id}/AGENTS.md`)) return null
    return chatbot
  } catch {
    return null
  }
}

function listChatbots(): Array<{ id: string; display: string }> {
  return listIds('chatbots/')
    .filter((rowId) => /^chatbots\/[a-z0-9][a-z0-9_-]{0,63}$/.test(rowId))
    .flatMap((rowId) => {
      const id = rowId.slice('chatbots/'.length)
      const config = id === 'default' ? jsonText('chatbots/default') : internalChatbot(id)
      const display = config?.['display']
      return typeof display === 'string' ? [{ id, display }] : []
    })
    .toSorted((a, b) => a.display.localeCompare(b.display, 'fr'))
}

export function listInternalChatbots(): Array<{ id: string; display: string }> {
  return listChatbots().filter((chatbot) => chatbot.id !== 'default')
}

export function anyChatbotReady(): boolean {
  return defaultChatbotReady() != null || listInternalChatbots().length > 0
}

export function skillPrompt(id: string): string | null {
  if (id === 'about') return BUILTIN_PROMPTS.about
  if (id === 'report') return BUILTIN_PROMPTS.report
  if (id === 'replies') return ticketsReady() ? BUILTIN_PROMPTS.replies : null
  if (id === 'repayment') return repaymentReady() ? BUILTIN_PROMPTS.repayment : null
  if (id === 'relocation') return BUILTIN_PROMPTS.relocation
  if (id === 'insurance') return BUILTIN_PROMPTS.insurance
  return null
}

export function chatbotAgents(id: string): string {
  return readText(`chatbots/${id}/AGENTS.md`)?.trim() ?? ''
}

export function readSetupBytes(id: string): Uint8Array | null {
  if (id === PROVIDERS_SETUP_ID) return null
  return readRow(id)
}

const PHONE_ICONS = [
  ['chatbots/icons/apple-touch-icon.png', 180],
  ['chatbots/icons/icon-192.png', 192],
  ['chatbots/icons/icon-512.png', 512]
] as const

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const SETUP_FILE_TYPES: ReadonlyMap<string, string> = new Map<string, string>([
  ['email/logo.png', 'image/png'],
  ['tickets/letter.docx', DOCX_MIME],
  ['chatbots/icons/icon.svg', 'image/svg+xml'],
  ...REPAYMENT_DOCUMENT_IDS.map((id): [string, string] => [id, DOCX_MIME]),
  ...PHONE_ICONS.map(([id]): [string, string] => [id, 'image/png'])
])

export function setupFileContentType(id: string): string | null {
  if (isInsuranceLetterDocument(id)) return DOCX_MIME
  return SETUP_FILE_TYPES.get(id) ?? null
}

async function writePhoneIcons(svg: string): Promise<void> {
  const bin = Bun.which('magick') ?? 'convert'
  for (const [id, size] of PHONE_ICONS) {
    const proc = Bun.spawn(
      [bin, '-background', 'none', 'svg:-', '-resize', `${size}x${size}`, 'png:-'],
      {
        stdin: new Blob([svg]),
        stdout: 'pipe',
        stderr: 'pipe',
        env: minimalChildEnv()
      }
    )
    const timer = setTimeout(() => proc.kill(), 10_000)
    try {
      const [bytes, , code] = await Promise.all([
        new Response(proc.stdout).bytes(),
        new Response(proc.stderr).bytes(),
        proc.exited
      ])
      if (code !== 0 || bytes.byteLength === 0) throw new SetupError('icône illisible.')
      writeRow(id, bytes)
    } finally {
      clearTimeout(timer)
    }
  }
}

export async function writeSetup(id: string, content: Uint8Array): Promise<void> {
  if (id === 'email/html') {
    const html = textOf(content)
    if (!html.trim() || EMAIL_FIELDS.some((field) => !html.includes(`{{ ${field} }}`))) {
      throw new SetupError('gabarit de courriel incomplet.')
    }
    writeRow(id, bytesOf(html))
    return
  }
  if (id === 'email/logo.png') {
    if (content.byteLength < 8 || content[0] !== 0x89 || content[1] !== 0x50) {
      throw new SetupError('logo.png requis.')
    }
    writeRow(id, content)
    return
  }
  if (id === 'tickets/letter.docx' || isRepaymentDocument(id) || isInsuranceLetterDocument(id)) {
    if (content.byteLength < 4 || content[0] !== 0x50 || content[1] !== 0x4b) {
      throw new SetupError('docx requis.')
    }
    if (
      (isRepaymentDocument(id) || isInsuranceLetterDocument(id)) &&
      content.byteLength > MAX_REPAYMENT_TEMPLATE_BYTES
    ) {
      throw new SetupError('Le modèle Word dépasse 5 Mo.')
    }
    if (id === 'tickets/letter.docx' || isRepaymentDocument(id)) {
      const issue = repaymentTemplateIssue(id, content)
      if (issue) throw new SetupError(issue)
    }
    writeRow(id, content)
    return
  }
  if (id === 'chatbots/icons/icon.svg') {
    const svg = textOf(content)
    if (!svg.includes('<svg')) throw new SetupError('icon.svg requis.')
    writeRow(id, bytesOf(svg))
    await writePhoneIcons(svg)
    return
  }
  if (id === 'repayment/messages' || id === 'relocation/messages' || id === 'insurance/messages') {
    const text = textOf(content)
    const mod =
      id === 'relocation/messages'
        ? 'relocation'
        : id === 'insurance/messages'
          ? 'insurance'
          : 'repayment'
    if (mod === 'relocation' || mod === 'insurance') {
      try {
        const parsed = JSON.parse(text) as unknown
        if (Array.isArray(parsed) && parsed.length === 0) {
          deleteSetupRows([id])
          return
        }
      } catch {
        // handled below by parseModuleMessages
      }
    }
    try {
      parseModuleMessages(text, mod)
    } catch (error) {
      const message = error instanceof ModuleMessageError ? error.message : 'messages invalides.'
      throw new SetupError(message)
    }
    writeRow(id, bytesOf(formatJson(JSON.parse(text))))
    return
  }
  if (AGENTS_MD.test(id)) {
    const formatted = await formatMarkdown(textOf(content))
    if (!formatted) {
      if (MODULE_AGENTS_MD.test(id)) {
        deleteSetupRows([id])
        return
      }
      throw new SetupError('AGENTS.md vide.')
    }
    writeRow(id, bytesOf(formatted))
    return
  }
  if (
    id === 'global' ||
    id === AI_CAPABILITIES_SETUP_ID ||
    id === 'tickets' ||
    id === 'repayment' ||
    id === 'relocation' ||
    id === 'insurance' ||
    id.startsWith('chatbots/')
  ) {
    const root = objectOf(textOf(content))
    let stored: unknown
    if (id === 'global') stored = parseGlobal(root)
    else if (id === AI_CAPABILITIES_SETUP_ID) stored = parseAiCapabilities(root)
    else if (id === 'tickets') stored = parseTickets(root)
    else if (id === 'repayment') stored = parseRepayment(root)
    else if (id === 'relocation') stored = parseRelocation(root)
    else if (id === 'insurance') stored = parseInsurance(root)
    else if (id === 'chatbots/default') stored = parseDefaultChatbot(root)
    else {
      const chatbotId = id.slice('chatbots/'.length)
      if (chatbotId.includes('/') || !CHATBOT_ID.test(chatbotId) || chatbotId === 'default') {
        throw new SetupError('chatbot inconnu.')
      }
      stored = parseInternalChatbot(root, chatbotId)
    }
    writeRow(id, bytesOf(formatJson(stored)))
    return
  }
  throw new SetupError('pièce inconnue.')
}

export function deleteInternalChatbot(id: string): void {
  if (id === 'default') {
    deleteSetupRows([
      'chatbots/default',
      'chatbots/default/AGENTS.md',
      'chatbots/icons/icon.svg',
      ...PHONE_ICONS.map(([iconId]) => iconId)
    ])
    return
  }
  if (!CHATBOT_ID.test(id)) throw new SetupError('chatbot inconnu.')
  deleteSetupRows([`chatbots/${id}`, `chatbots/${id}/AGENTS.md`])
}

function deleteSetupRows(ids: readonly string[]): void {
  const db = openDatastore()
  try {
    db.run(`DELETE FROM settings WHERE key IN (${ids.map(() => '?').join(', ')})`, [...ids])
  } finally {
    db.close()
  }
}
