import { openAesGcm, sealAesGcm } from '../../shared/crypto'
import { isRecord } from '../../shared/primitives'
import { openDatastore } from './datastore-db'
import { ensureMasterKey } from './master-key'
import { datastorePaths } from './paths'

export type LlmType = 'anthropic' | 'openai' | 'openai-compatible'

export function parseLlmType(value: string): LlmType | '' {
  const type = value.toLowerCase()
  if (type === 'anthropic' || type === 'openai' || type === 'openai-compatible') return type
  return ''
}

export type CmEmailConfig = {
  provider: 'cm'
  domain: string
  token: string
  account: string
  secret: string
}

export type MailpaceEmailConfig = {
  provider: 'mailpace'
  domain: string
  token: string
  webhookKey: string
}

export type EmailProviderConfig = { provider: '' } | CmEmailConfig | MailpaceEmailConfig

export type CmMobileConfig = {
  provider: 'cm'
  from: string
  token: string
  secret: string
}

export type MobileProviderConfig = { provider: '' } | CmMobileConfig

export type MailevaMailConfig = {
  provider: 'maileva'
  clientId: string
  username: string
  senderId: string
  address: string
  clientSecret: string
  password: string
  totpSecret: string
}

export type MailProviderConfig = { provider: '' } | MailevaMailConfig

export type Providers = {
  llmType: LlmType | ''
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
  llmEffort: string
  email: EmailProviderConfig
  mobile: MobileProviderConfig
  mail: MailProviderConfig
}

export function emptyProviders(): Providers {
  return {
    llmType: '',
    llmBaseUrl: '',
    llmApiKey: '',
    llmModel: '',
    llmEffort: '',
    email: { provider: '' },
    mobile: { provider: '' },
    mail: { provider: '' }
  }
}

export const PROVIDERS_SETUP_ID = 'providers'
const PROVIDERS_AAD_V3 = 'settings:providers:v3'
const PROVIDERS_AAD_V2 = 'settings:providers:v2'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

let cache: { database: string; providers: Providers } | null = null

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function multilineText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r/g, '') : ''
}

function cloneProviders(providers: Providers): Providers {
  return {
    ...providers,
    email: { ...providers.email },
    mobile: { ...providers.mobile },
    mail: { ...providers.mail }
  }
}

function parseEmail(raw: unknown): EmailProviderConfig {
  if (!isRecord(raw)) return { provider: '' }
  const provider = text(raw['provider']).toLowerCase()
  if (provider === 'cm') {
    return {
      provider: 'cm',
      domain: text(raw['domain']).toLowerCase(),
      token: text(raw['token']),
      account: text(raw['account']),
      secret: text(raw['secret'])
    }
  }
  if (provider === 'mailpace') {
    return {
      provider: 'mailpace',
      domain: text(raw['domain']).toLowerCase(),
      token: text(raw['token']),
      webhookKey: text(raw['webhookKey'])
    }
  }
  return { provider: '' }
}

function parseMobile(raw: unknown): MobileProviderConfig {
  if (!isRecord(raw)) return { provider: '' }
  const provider = text(raw['provider']).toLowerCase()
  if (provider === 'cm') {
    return {
      provider: 'cm',
      from: text(raw['from']),
      token: text(raw['token']),
      secret: text(raw['secret'])
    }
  }
  return { provider: '' }
}

function parseMail(raw: unknown): MailProviderConfig {
  if (!isRecord(raw)) return { provider: '' }
  const provider = text(raw['provider']).toLowerCase()
  if (provider === 'maileva') {
    return {
      provider: 'maileva',
      clientId: text(raw['clientId']),
      username: text(raw['username']),
      senderId: text(raw['senderId']),
      address: multilineText(raw['address']),
      clientSecret: text(raw['clientSecret']),
      password: text(raw['password']),
      totpSecret: text(raw['totpSecret'])
    }
  }
  return { provider: '' }
}

function parseProviders(parsed: Record<string, unknown>): Providers {
  return {
    llmType: parseLlmType(text(parsed['llmType'])),
    llmBaseUrl: text(parsed['llmBaseUrl']),
    llmApiKey: text(parsed['llmApiKey']),
    llmModel: text(parsed['llmModel']),
    llmEffort: text(parsed['llmEffort']),
    email: parseEmail(parsed['email']),
    mobile: parseMobile(parsed['mobile']),
    mail: parseMail(parsed['mail'])
  }
}

function migrateV2ToV3(parsed: Record<string, unknown>): Providers {
  const emailDomain = text(parsed['emailDomain']).toLowerCase()
  const emailToken = text(parsed['emailToken'])
  const emailAccount = text(parsed['emailAccount'])
  const emailSecret = text(parsed['emailSecret'])
  const hasEmail = Boolean(emailDomain || emailToken || emailAccount || emailSecret)

  const rcsFrom = text(parsed['rcsFrom'])
  const rcsToken = text(parsed['rcsToken'])
  const rcsSecret = text(parsed['rcsSecret'])
  const hasMobile = Boolean(rcsFrom || rcsToken || rcsSecret)

  const mailevaClientId = text(parsed['mailevaClientId'])
  const mailevaUsername = text(parsed['mailevaUsername'])
  const mailevaSenderId = text(parsed['mailevaSenderId'])
  const mailevaAddress = multilineText(parsed['mailevaAddress'])
  const mailevaClientSecret = text(parsed['mailevaClientSecret'])
  const mailevaPassword = text(parsed['mailevaPassword'])
  const mailevaTotpSecret = text(parsed['mailevaTotpSecret'])
  const hasMail = Boolean(
    mailevaClientId ||
    mailevaUsername ||
    mailevaSenderId ||
    mailevaAddress ||
    mailevaClientSecret ||
    mailevaPassword ||
    mailevaTotpSecret
  )

  return {
    llmType: parseLlmType(text(parsed['llmType'])),
    llmBaseUrl: text(parsed['llmBaseUrl']),
    llmApiKey: text(parsed['llmApiKey']),
    llmModel: text(parsed['llmModel']),
    llmEffort: text(parsed['llmEffort']),
    email: hasEmail
      ? {
          provider: 'cm',
          domain: emailDomain,
          token: emailToken,
          account: emailAccount,
          secret: emailSecret
        }
      : { provider: '' },
    mobile: hasMobile
      ? {
          provider: 'cm',
          from: rcsFrom,
          token: rcsToken,
          secret: rcsSecret
        }
      : { provider: '' },
    mail: hasMail
      ? {
          provider: 'maileva',
          clientId: mailevaClientId,
          username: mailevaUsername,
          senderId: mailevaSenderId,
          address: mailevaAddress,
          clientSecret: mailevaClientSecret,
          password: mailevaPassword,
          totpSecret: mailevaTotpSecret
        }
      : { provider: '' }
  }
}

async function sealProviders(providers: Providers): Promise<string> {
  const key = await ensureMasterKey()
  const activeKey = key.providersKeys.get(key.activeKid)
  if (!activeKey) throw new Error(`Clé maître « ${key.activeKid} » absente de pierre.key.`)
  return sealAesGcm(activeKey, key.activeKid, JSON.stringify(providers), PROVIDERS_AAD_V3)
}

async function openProviders(
  payload: string
): Promise<{ providers: Providers; migrated: boolean }> {
  const key = await ensureMasterKey()
  let plaintext: string
  let migrated = false
  try {
    plaintext = await openAesGcm(key.providersKeys, payload, PROVIDERS_AAD_V3)
  } catch (error) {
    if (error instanceof Error && error.message.includes('absente de pierre.key')) throw error
    try {
      plaintext = await openAesGcm(key.providersKeys, payload, PROVIDERS_AAD_V2)
      migrated = true
    } catch (v2Error) {
      if (v2Error instanceof Error && v2Error.message.includes('absente de pierre.key')) {
        throw v2Error
      }
      throw new Error('Prestataires illisibles.', { cause: v2Error })
    }
  }
  try {
    const parsed = JSON.parse(plaintext) as unknown
    if (!isRecord(parsed)) {
      throw new Error('Prestataires illisibles.')
    }
    return {
      providers: migrated ? migrateV2ToV3(parsed) : parseProviders(parsed),
      migrated
    }
  } catch (error) {
    throw new Error('Prestataires illisibles.', { cause: error })
  }
}

function remember(providers: Providers): Providers {
  cache = { database: datastorePaths().database, providers: cloneProviders(providers) }
  return cloneProviders(providers)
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
  if (cache?.database === datastorePaths().database) return cloneProviders(cache.providers)
  return emptyProviders()
}

export async function loadProviders(): Promise<Providers> {
  const stored = readStoredText()
  if (stored === null) return remember(emptyProviders())
  const { providers, migrated } = await openProviders(stored)
  if (migrated) {
    writeStoredText(await sealProviders(providers))
  }
  return remember(providers)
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
    model: providers.llmModel || 'claude-sonnet-5-6',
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
