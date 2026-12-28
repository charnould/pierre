import {
  type InsuranceMessage,
  type MessageModule,
  type ModuleMessage,
  moduleMessageKey,
  type RelocationEmailRecipient,
  type RelocationMessage,
  type RelocationRcsRecipient,
  type RepaymentMessage
} from '../../shared/module-messages'
import { parseRcsChoices } from '../../shared/rcs-message'

export class ModuleMessageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModuleMessageError'
  }
}

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/
const REPAYMENT_RCS_KEYS = ['group', 'action', 'label', 'body', 'sms_fallback', 'choices'] as const
const RELOCATION_RCS_KEYS = [
  'group',
  'action',
  'to',
  'label',
  'body',
  'sms_fallback',
  'choices'
] as const
const EMAIL_KEYS = ['group', 'action', 'to', 'label', 'subject', 'email'] as const
const RELOCATION_RCS_TO = new Set<RelocationRcsRecipient>(['candidat', 'sortant', 'entrant'])
const RELOCATION_EMAIL_TO = new Set<RelocationEmailRecipient>([
  'candidat',
  'sortant',
  'entrant',
  'tiers'
])

function fail(path: string, message: string): never {
  throw new ModuleMessageError(path ? `${path} : ${message}` : message)
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) fail(path, 'texte requis.')
  return value.trim()
}

function only(record: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) fail(path ? `${path}.${key}` : key, 'clé inconnue.')
  }
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1)
  }
  return value
}

function parseRcs(raw: string, module: MessageModule): ModuleMessage {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    fail('', 'JSON invalide.')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('', 'objet JSON requis.')
  const record = data as Record<string, unknown>
  only(record, module === 'relocation' ? RELOCATION_RCS_KEYS : REPAYMENT_RCS_KEYS, '')
  const group = text(record['group'], 'group')
  const action = text(record['action'], 'action')
  const label = text(record['label'], 'label')
  const body = text(record['body'], 'body')
  const choices = parseRcsChoices(record['choices'])
  if (!choices) fail('choices', 'invalides.')
  const fallback = record['sms_fallback']
  if (fallback != null && (typeof fallback !== 'string' || !fallback.trim())) {
    fail('sms_fallback', 'texte requis.')
  }
  const smsFallback = typeof fallback === 'string' && fallback.trim() ? fallback.trim() : body

  if (module === 'relocation') {
    const rawTo = record['to']
    const to: RelocationRcsRecipient =
      rawTo === undefined || rawTo === null || rawTo === ''
        ? 'candidat'
        : typeof rawTo === 'string' && RELOCATION_RCS_TO.has(rawTo.trim() as RelocationRcsRecipient)
          ? (rawTo.trim() as RelocationRcsRecipient)
          : fail('to', 'candidat, sortant ou entrant requis.')
    return {
      kind: 'rcs',
      to,
      group,
      action,
      label,
      body,
      sms_fallback: smsFallback,
      choices
    }
  }

  return {
    kind: 'rcs',
    group,
    action,
    label,
    body,
    sms_fallback: smsFallback,
    choices
  }
}

function frontmatter(raw: string): {
  fields: Map<string, string>
  body: string
} {
  const match = raw.match(FRONTMATTER)
  if (!match) fail('', 'frontmatter requis.')
  const fields = new Map<string, string>()
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const sep = line.indexOf(':')
    if (sep <= 0) fail('', 'frontmatter illisible.')
    const key = line.slice(0, sep).trim()
    if (fields.has(key)) fail(key, 'en double.')
    fields.set(key, unquote(line.slice(sep + 1).trim()))
  }
  for (const key of fields.keys()) {
    if (!EMAIL_KEYS.includes(key as (typeof EMAIL_KEYS)[number])) fail(key, 'clé inconnue.')
  }
  return {
    fields,
    body: raw
      .slice(match[0].length)
      .replace(/^\r?\n/, '')
      .trim()
  }
}

function field(fields: Map<string, string>, key: string): string {
  return text(fields.get(key), key)
}

function parseEmail(raw: string, module: MessageModule): ModuleMessage {
  const { fields, body } = frontmatter(raw)
  const group = field(fields, 'group')
  const action = field(fields, 'action')
  const label = field(fields, 'label')
  const subject = field(fields, 'subject')
  const message = text(body, 'corps')
  const to = field(fields, 'to')
  const email = fields.get('email')?.trim() ?? ''

  if (module === 'relocation') {
    if (!RELOCATION_EMAIL_TO.has(to as RelocationEmailRecipient)) {
      fail('to', 'candidat, sortant, entrant ou tiers requis.')
    }
    if (to === 'tiers' && !EMAIL_ADDRESS.test(email)) fail('email', 'adresse requise.')
    if (to !== 'tiers' && email) fail('email', 'interdit.')
    return {
      kind: 'email',
      to: to as RelocationEmailRecipient,
      group,
      action,
      label,
      subject,
      body: message,
      email: to === 'tiers' ? email : null
    }
  }

  if (module === 'insurance') {
    if (to !== 'locataire') fail('to', 'locataire requis.')
    if (email) fail('email', 'interdit.')
    return {
      kind: 'email',
      to: 'locataire',
      group,
      action,
      label,
      subject,
      body: message,
      email: null
    }
  }

  if (to !== 'locataire' && to !== 'caf') fail('to', 'locataire ou caf requis.')
  if (to === 'locataire' && email) fail('email', 'interdit.')
  if (to === 'caf' && !EMAIL_ADDRESS.test(email)) fail('email', 'adresse requise.')
  return {
    kind: 'email',
    to,
    group,
    action,
    label,
    subject,
    body: message,
    email: to === 'caf' ? email : null
  }
}

export function parseModuleMessage(raw: string, module: 'repayment'): RepaymentMessage
export function parseModuleMessage(raw: string, module: 'relocation'): RelocationMessage
export function parseModuleMessage(raw: string, module: 'insurance'): InsuranceMessage
export function parseModuleMessage(raw: string, module?: MessageModule): ModuleMessage
export function parseModuleMessage(
  raw: string,
  module: MessageModule = 'repayment'
): ModuleMessage {
  const cleaned = raw.replace(/^\uFEFF/, '').trim()
  if (!cleaned) fail('', 'texte requis.')
  return cleaned.startsWith('{') ? parseRcs(cleaned, module) : parseEmail(cleaned, module)
}

export function parseModuleMessages(raw: string, module: 'repayment'): RepaymentMessage[]
export function parseModuleMessages(raw: string, module: 'relocation'): RelocationMessage[]
export function parseModuleMessages(raw: string, module: 'insurance'): InsuranceMessage[]
export function parseModuleMessages(raw: string, module?: MessageModule): ModuleMessage[]
export function parseModuleMessages(
  raw: string,
  module: MessageModule = 'repayment'
): ModuleMessage[] {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    fail('messages', 'JSON invalide.')
  }
  if (!Array.isArray(data) || data.length === 0) fail('messages', 'requis.')
  const messages: ModuleMessage[] = []
  const seen = new Set<string>()
  for (const [index, entry] of data.entries()) {
    if (typeof entry !== 'string' || !entry.trim()) fail(`messages[${index}]`, 'texte requis.')
    let message: ModuleMessage
    try {
      message = parseModuleMessage(entry, module)
    } catch (error) {
      const detail = error instanceof ModuleMessageError ? error.message : 'invalide.'
      fail('', `Message ${index + 1} · ${detail}`)
    }
    const key = moduleMessageKey(message)
    if (seen.has(key)) {
      fail('', `Message ${index + 1} · « ${message.group} · ${message.label} » en double.`)
    }
    seen.add(key)
    messages.push(message)
  }
  return messages
}

export function sortModuleMessages<T extends ModuleMessage>(messages: readonly T[]): T[] {
  return [...messages].toSorted((a, b) => {
    const group = a.group.localeCompare(b.group, 'fr')
    return group || a.label.localeCompare(b.label, 'fr')
  })
}
