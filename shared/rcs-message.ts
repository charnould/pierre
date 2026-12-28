import { z } from 'zod'

export const RCS_CHOICES_MAX = 11
const RCS_LABEL_MAX = 25

const nonEmptyTrimmed = z.string().trim().min(1)

export const RcsChoiceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reply'), label: nonEmptyTrimmed }).strict(),
  z
    .object({
      type: z.literal('dial'),
      label: nonEmptyTrimmed,
      phone: nonEmptyTrimmed
    })
    .strict(),
  z
    .object({
      type: z.literal('url'),
      label: nonEmptyTrimmed,
      url: nonEmptyTrimmed
    })
    .strict()
])

export type RcsChoice = z.infer<typeof RcsChoiceSchema>

export type RcsContenu = {
  body: string
  choices: RcsChoice[]
  sms_fallback?: string
  action?: string
}

export type RcsComposeValue = {
  destinataire: string
  body: string
  sms_fallback: string
  choices: RcsChoice[]
}

export function emptyRcsCompose(destinataire = ''): RcsComposeValue {
  return { destinataire, body: '', sms_fallback: '', choices: [] }
}

function trimText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text || null
}

function readChoice(raw: unknown): RcsChoice | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const entry = raw as Record<string, unknown>
  const label = trimText(entry['label'])
  if (!label) return null
  switch (entry['type']) {
    case 'reply':
      return { type: 'reply', label }
    case 'dial': {
      const phone = trimText(entry['phone'])
      return phone ? { type: 'dial', label, phone } : null
    }
    case 'url': {
      const url = trimText(entry['url'])
      return url ? { type: 'url', label, url } : null
    }
    default:
      return null
  }
}

export function parseRcsChoice(raw: unknown): RcsChoice | null {
  const choice = readChoice(raw)
  if (!choice) return null
  if (Array.from(choice.label).length > RCS_LABEL_MAX) return null
  if (choice.type === 'url' && !choice.url.startsWith('https://')) return null
  return choice
}

export function parseRcsChoices(raw: unknown): RcsChoice[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > RCS_CHOICES_MAX) return null
  const choices: RcsChoice[] = []
  const labels = new Set<string>()
  for (const entry of raw) {
    const choice = parseRcsChoice(entry)
    if (!choice || labels.has(choice.label)) return null
    labels.add(choice.label)
    choices.push(choice)
  }
  return choices
}

export function parseStoredRcsChoices(raw: unknown): RcsChoice[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return null
  const choices: RcsChoice[] = []
  for (const entry of raw) {
    const parsed = RcsChoiceSchema.safeParse(entry)
    if (!parsed.success) return null
    choices.push(parsed.data)
  }
  return choices
}

export function parseRcsContent(raw: unknown): RcsContenu | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const body = trimText(value['body'])
  if (!body) return null
  const choices = parseRcsChoices(value['choices'])
  if (!choices) return null
  const smsFallback = trimText(value['sms_fallback'])
  const action = trimText(value['action'])
  return {
    body,
    choices,
    ...(smsFallback ? { sms_fallback: smsFallback } : {}),
    ...(action ? { action } : {})
  }
}

export function withSmsFallback(parsed: RcsContenu): RcsContenu & { sms_fallback: string } {
  return {
    body: parsed.body,
    sms_fallback: parsed.sms_fallback ?? parsed.body,
    choices: parsed.choices,
    ...(parsed.action ? { action: parsed.action } : {})
  }
}

export function rcsComposePayload(value: RcsComposeValue): {
  destinataire: string
  contenu: RcsContenu
} | null {
  const destinataire = value.destinataire.trim()
  const parsed = parseRcsContent(value)
  if (!destinataire || !parsed) return null
  return { destinataire, contenu: withSmsFallback(parsed) }
}

export function rcsComposeReady(value: RcsComposeValue): boolean {
  return rcsComposePayload(value) !== null
}
