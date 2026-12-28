import { openAesGcm, sealAesGcm } from '../../shared/crypto'
import { openDatastore } from './datastore-db'
import { ensureMasterKey } from './master-key'
import { datastorePaths } from './paths'

export type LlmType = 'anthropic' | 'openai' | 'openai-compatible'

export function parseLlmType(value: string): LlmType | '' {
  const type = value.toLowerCase()
  if (type === 'anthropic' || type === 'openai' || type === 'openai-compatible') return type
  return ''
}

export type Providers = {
  llmType: LlmType | ''
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
  llmEffort: string
  rcsToken: string
  rcsFrom: string
  rcsSecret: string
  emailDomain: string
  emailToken: string
  emailAccount: string
  emailSecret: string
  mailevaClientId: string
  mailevaUsername: string
  mailevaSenderId: string
  mailevaAddress: string
  mailevaClientSecret: string
  mailevaPassword: string
  mailevaTotpSecret: string
}

const EMPTY: Providers = {
  llmType: '',
  llmBaseUrl: '',
  llmApiKey: '',
  llmModel: '',
  llmEffort: '',
  rcsToken: '',
  rcsFrom: '',
  rcsSecret: '',
  emailDomain: '',
  emailToken: '',
  emailAccount: '',
  emailSecret: '',
  mailevaClientId: '',
  mailevaUsername: '',
  mailevaSenderId: '',
  mailevaAddress: '',
  mailevaClientSecret: '',
  mailevaPassword: '',
  mailevaTotpSecret: ''
}

export function emptyProviders(): Providers {
  return { ...EMPTY }
}

export const PROVIDERS_SETUP_ID = 'providers'
const PROVIDERS_AAD_PREFIX = 'settings:providers:v2'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const POSTAL_CITY = /^\d{5}\s+\S/

let cache: { database: string; providers: Providers } | null = null

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function addressText(value: unknown): string {
  return typeof value === 'string' ? mailevaLines(value).join('\n') : ''
}

export function mailevaTarget(username: string): 'sandbox' | 'production' | '' {
  const value = username.trim()
  if (!value) return ''
  return value.toLowerCase().startsWith('sandbox.') ? 'sandbox' : 'production'
}

export function mailevaLines(address: string): string[] {
  const raw = address
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
  while (raw.length < 6) raw.push('')
  const lines = raw.slice(0, 6)
  if (lines[5]) return lines
  const filled = lines.filter(Boolean)
  const last = filled.at(-1) ?? ''
  if (!POSTAL_CITY.test(last)) return lines
  return ['', filled[0] ?? '', '', filled.slice(1, -1).join(' '), '', last]
}

function parseProviders(parsed: Record<string, unknown>): Providers {
  return {
    llmType: parseLlmType(text(parsed['llmType'])),
    llmBaseUrl: text(parsed['llmBaseUrl']),
    llmApiKey: text(parsed['llmApiKey']),
    llmModel: text(parsed['llmModel']),
    llmEffort: text(parsed['llmEffort']),
    rcsToken: text(parsed['rcsToken']),
    rcsFrom: text(parsed['rcsFrom']),
    rcsSecret: text(parsed['rcsSecret']),
    emailDomain: text(parsed['emailDomain']).toLowerCase(),
    emailToken: text(parsed['emailToken']),
    emailAccount: text(parsed['emailAccount']),
    emailSecret: text(parsed['emailSecret']),
    mailevaClientId: text(parsed['mailevaClientId']),
    mailevaUsername: text(parsed['mailevaUsername']),
    mailevaSenderId: text(parsed['mailevaSenderId']),
    mailevaAddress: addressText(parsed['mailevaAddress']),
    mailevaClientSecret: text(parsed['mailevaClientSecret']),
    mailevaPassword: text(parsed['mailevaPassword']),
    mailevaTotpSecret: text(parsed['mailevaTotpSecret'])
  }
}

async function sealProviders(providers: Providers): Promise<string> {
  const key = await ensureMasterKey()
  const activeKey = key.providersKeys.get(key.activeKid)
  if (!activeKey) throw new Error(`Clé maître « ${key.activeKid} » absente de pierre.key.`)
  return sealAesGcm(activeKey, key.activeKid, JSON.stringify(providers), PROVIDERS_AAD_PREFIX)
}

async function openProviders(payload: string): Promise<Providers> {
  const key = await ensureMasterKey()
  let plaintext: string
  try {
    plaintext = await openAesGcm(key.providersKeys, payload, PROVIDERS_AAD_PREFIX)
  } catch (error) {
    if (error instanceof Error && error.message.includes('absente de pierre.key')) throw error
    throw new Error('Prestataires illisibles.', { cause: error })
  }
  try {
    const parsed = JSON.parse(plaintext) as unknown
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Prestataires illisibles.')
    }
    return parseProviders(parsed as Record<string, unknown>)
  } catch (error) {
    throw new Error('Prestataires illisibles.', { cause: error })
  }
}

function remember(providers: Providers): Providers {
  cache = { database: datastorePaths().database, providers: { ...providers } }
  return { ...providers }
}

function readStoredText(): string | null {
  const db = openDatastore({ readonly: true })
  try {
    const row = db
      .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
      .get(PROVIDERS_SETUP_ID)
    return row ? decoder.decode(row.value) : null
  } finally {
    db.close()
  }
}

function writeStoredText(stored: string): void {
  const db = openDatastore()
  try {
    db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [PROVIDERS_SETUP_ID, encoder.encode(stored)]
    )
  } finally {
    db.close()
  }
}

export function readProviders(): Providers {
  if (cache?.database === datastorePaths().database) return { ...cache.providers }
  return emptyProviders()
}

export async function loadProviders(): Promise<Providers> {
  const stored = readStoredText()
  if (stored === null) return remember(emptyProviders())
  return remember(await openProviders(stored))
}

export async function writeProviders(next: Providers): Promise<void> {
  const normalized = parseProviders(next)
  writeStoredText(await sealProviders(normalized))
  remember(normalized)
}

export function readAi(providers: Providers = readProviders()): {
  type: LlmType
  model: string
  effort: string
} {
  return {
    type: providers.llmType || 'anthropic',
    model: providers.llmModel || 'claude-sonnet-5-5',
    effort: providers.llmEffort || 'medium'
  }
}

export function llmConfigured(providers: Providers = readProviders()): boolean {
  return Boolean(
    providers.llmType &&
    providers.llmBaseUrl &&
    (providers.llmType === 'openai-compatible' || providers.llmApiKey)
  )
}

export function rcsConfigured(providers: Providers = readProviders()): boolean {
  return Boolean(providers.rcsToken && providers.rcsFrom && providers.rcsSecret)
}

export function emailConfigured(providers: Providers = readProviders()): boolean {
  return Boolean(
    providers.emailDomain && providers.emailToken && providers.emailAccount && providers.emailSecret
  )
}
