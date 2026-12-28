import { isRecord } from '../../../shared/primitives'
import { serverBaseUrl } from '../../utils/auth'
import type { AuthContext } from '../../utils/authenticate-user'
import {
  channelAdminView,
  parseEmailAdmin,
  parseMailAdmin,
  parseMobileAdmin
} from '../../utils/channels/index'
import { readJsonBody } from '../../utils/http-body'
import {
  llmConfigured,
  type LlmType,
  parseLlmType,
  type Providers,
  readProviders,
  writeProviders
} from '../../utils/providers'
import { invalidateAllVms } from '../../utils/vm-registry'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function invalid(c: AuthContext, message: string) {
  return c.json({ error: { code: 'invalid', message } }, 400)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (LOCAL_HOSTS.has(host)) return true
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return false
  const octets = match.slice(1).map(Number)
  if (octets.some((octet) => octet < 0 || octet > 255)) return false
  const [a, b] = octets as [number, number, number, number]
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function allowedLlmUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hostname.length === 0) return false
    if (url.protocol === 'https:') return true
    if (url.protocol === 'http:') return isLocalOrPrivateHost(url.hostname)
    return false
  } catch {
    return false
  }
}

function view(providers: Providers) {
  const origin = serverBaseUrl().replace(/\/$/, '')
  const channels = channelAdminView(providers)
  return {
    ai: {
      configured: llmConfigured(providers),
      hasKey: Boolean(providers.llmApiKey),
      type: providers.llmType,
      baseUrl: providers.llmBaseUrl,
      model: providers.llmModel,
      effort: providers.llmEffort
    },
    ...channels,
    webhooks: {
      email: origin ? `${origin}/webhooks/email` : '',
      mobile: origin ? `${origin}/webhooks/rcs` : ''
    }
  }
}

async function probeLlm(type: LlmType, baseUrl: string, apiKey: string): Promise<string | null> {
  const root = baseUrl.replace(/\/+$/, '')
  try {
    const response =
      type === 'anthropic'
        ? await fetch(`${root}/v1/models`, {
            headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            redirect: 'error',
            signal: AbortSignal.timeout(10_000)
          })
        : await fetch(`${root}/models`, {
            headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
            redirect: 'error',
            signal: AbortSignal.timeout(10_000)
          })
    if (response.status === 200) return null
    if (response.status === 401 || response.status === 403) return 'La clé a été refusée.'
    return 'Le prestataire est injoignable.'
  } catch {
    return 'Le prestataire est injoignable.'
  }
}

export function getProviders(c: AuthContext) {
  c.header('Cache-Control', 'no-store')
  return c.json({ data: view(readProviders()) })
}

export async function putProviders(c: AuthContext) {
  const parsed = await readJsonBody(c, 'JSON requis.', 'invalid_providers')
  if (!parsed.ok) return parsed.response
  if (!isRecord(parsed.data)) return invalid(c, 'JSON requis.')
  const body = parsed.data
  const current = readProviders()
  const group = text(body['group'])

  if (group === 'ai') {
    const llmType = parseLlmType(text(body['llmType']))
    if (!llmType) return invalid(c, 'Le type vaut anthropic, openai ou openai-compatible.')
    const llmBaseUrl = text(body['llmBaseUrl'])
    const llmModel = text(body['llmModel'])
    const llmEffort = text(body['llmEffort'])
    const pastedKey = text(body['llmApiKey'])
    const sameEndpoint = current.llmType === llmType && current.llmBaseUrl === llmBaseUrl
    const llmApiKey = pastedKey || (sameEndpoint ? current.llmApiKey : '')
    if (!allowedLlmUrl(llmBaseUrl)) {
      return invalid(c, 'L’adresse doit être en https (ou http en local / réseau privé).')
    }
    if (llmType !== 'openai-compatible' && !llmApiKey) {
      return invalid(c, 'La clé est obligatoire.')
    }
    if (!llmModel) return invalid(c, 'Le modèle est obligatoire.')
    if (!llmEffort) return invalid(c, 'L’effort est obligatoire.')
    if (pastedKey || !sameEndpoint) {
      const refused = await probeLlm(llmType, llmBaseUrl, llmApiKey)
      if (refused) return invalid(c, refused)
    }
    await writeProviders({
      ...readProviders(),
      llmType,
      llmBaseUrl,
      llmApiKey,
      llmModel,
      llmEffort
    })
    await invalidateAllVms()
    return c.json({ data: {} })
  }

  if (group === 'mobile') {
    const result = parseMobileAdmin(body, current.mobile)
    if (!result.ok) return invalid(c, result.message)
    await writeProviders({ ...current, mobile: result.config })
    c.header('Cache-Control', 'no-store')
    return c.json({ data: result.extra ?? {} })
  }

  if (group === 'email') {
    const result = await parseEmailAdmin(body, current.email)
    if (!result.ok) return invalid(c, result.message)
    await writeProviders({ ...current, email: result.config })
    c.header('Cache-Control', 'no-store')
    return c.json({ data: result.extra ?? {} })
  }

  if (group === 'mail') {
    const result = await parseMailAdmin(body, current.mail)
    if (!result.ok) return invalid(c, result.message)
    await writeProviders({ ...readProviders(), mail: result.config })
    c.header('Cache-Control', 'no-store')
    return c.json({ data: result.extra ?? {} })
  }

  return invalid(c, 'Groupe inconnu.')
}
