import { isRecord } from '../../../shared/primitives'
import { serverBaseUrl } from '../../utils/auth'
import type { AuthContext } from '../../utils/authenticate-user'
import { readJsonBody } from '../../utils/http-body'
import { mailevaToken } from '../../utils/maileva/http'
import { mailevaAccount, unsubmittedMailevaOperations } from '../../utils/maileva/send'
import { decodeBase32 } from '../../utils/maileva/totp'
import {
  emailConfigured,
  llmConfigured,
  type LlmType,
  mailevaLines,
  mailevaTarget,
  parseLlmType,
  type Providers,
  rcsConfigured,
  readProviders,
  writeProviders
} from '../../utils/providers'
import { invalidateAllVms } from '../../utils/vm-registry'

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i

function invalid(c: AuthContext, message: string) {
  return c.json({ error: { code: 'invalid', message } }, 400)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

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

function secret(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return bytes.toHex()
}

function view(providers: Providers) {
  const origin = serverBaseUrl().replace(/\/$/, '')
  const lines = mailevaLines(providers.mailevaAddress)
  const target = mailevaTarget(providers.mailevaUsername)
  return {
    ai: {
      configured: llmConfigured(providers),
      hasKey: Boolean(providers.llmApiKey),
      type: providers.llmType,
      baseUrl: providers.llmBaseUrl,
      model: providers.llmModel,
      effort: providers.llmEffort
    },
    rcs: {
      configured: rcsConfigured(providers),
      from: providers.rcsFrom,
      secret: providers.rcsSecret
    },
    email: {
      configured: emailConfigured(providers),
      domain: providers.emailDomain,
      account: providers.emailAccount
    },
    maileva: {
      configured: Boolean(
        providers.mailevaClientId &&
        providers.mailevaUsername &&
        providers.mailevaClientSecret &&
        providers.mailevaPassword
      ),
      clientId: providers.mailevaClientId,
      username: providers.mailevaUsername,
      senderId: providers.mailevaSenderId,
      address: providers.mailevaAddress,
      target,
      postalReady: Boolean((lines[0] || lines[1]) && lines[5]),
      electronicReady: Boolean(providers.mailevaSenderId && providers.mailevaTotpSecret)
    },
    webhooks: {
      rcs: origin ? `${origin}/webhooks/rcs` : '',
      email: origin ? `${origin}/webhooks/email` : ''
    }
  }
}

async function probe(type: LlmType, baseUrl: string, apiKey: string): Promise<string | null> {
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
      const refused = await probe(llmType, llmBaseUrl, llmApiKey)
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

  if (group === 'rcs' && body['regenerateSecret'] === true) {
    if (!rcsConfigured(current)) return invalid(c, 'Le RCS n’est pas encore enregistré.')
    const rcsSecret = secret()
    await writeProviders({ ...current, rcsSecret })
    return c.json({ data: { rcsSecret } })
  }

  if (group === 'rcs') {
    const pastedToken = text(body['rcsToken'])
    const rcsFrom = text(body['rcsFrom'])
    const rcsToken = pastedToken || current.rcsToken
    if (!rcsToken || !rcsFrom) {
      return invalid(c, 'Le RCS exige le jeton et le nom d’expéditeur.')
    }
    if (pastedToken && !UUID.test(pastedToken)) {
      return invalid(c, 'Le jeton RCS doit être un UUID avec ses tirets.')
    }
    const pastedSecret = text(body['rcsSecret'])
    if (pastedSecret && !/^[0-9a-f]{64}$/i.test(pastedSecret)) {
      return invalid(c, 'Le secret RCS doit faire 64 caractères hexadécimaux.')
    }
    const generated = !current.rcsSecret && !pastedSecret
    const rcsSecret = pastedSecret || current.rcsSecret || secret()
    await writeProviders({ ...current, rcsToken, rcsFrom, rcsSecret })
    return c.json({ data: generated ? { rcsSecret } : {} })
  }

  if (group === 'email') {
    const emailDomain = text(body['emailDomain']).toLowerCase()
    const pastedToken = text(body['emailToken'])
    const emailAccount = text(body['emailAccount'])
    const pastedSecret = text(body['emailSecret'])
    const emailToken = pastedToken || current.emailToken
    const emailSecret = pastedSecret || current.emailSecret
    if (!emailDomain || !emailToken || !emailAccount || !emailSecret) {
      return invalid(c, 'L’email exige le domaine, le jeton, l’identifiant et le secret.')
    }
    if (!DOMAIN.test(emailDomain)) return invalid(c, 'Le domaine email est invalide.')
    if (pastedToken && !UUID.test(pastedToken)) {
      return invalid(c, 'Le jeton email doit être un UUID avec ses tirets.')
    }
    if (!UUID.test(emailAccount)) {
      return invalid(c, 'L’identifiant de compte doit être un UUID avec ses tirets.')
    }
    await writeProviders({
      ...current,
      emailDomain,
      emailToken,
      emailAccount,
      emailSecret
    })
    return c.json({ data: {} })
  }

  if (group === 'maileva') {
    const clientId = text(body['clientId'])
    const username = text(body['username'])
    const senderId = text(body['senderId'])
    const address = text(body['address'])
    const sameAccount = current.mailevaClientId === clientId && current.mailevaUsername === username
    const clientSecret =
      text(body['clientSecret']) || (sameAccount ? current.mailevaClientSecret : '')
    const password = text(body['password']) || (sameAccount ? current.mailevaPassword : '')
    const totpSecret = text(body['totpSecret']) || (sameAccount ? current.mailevaTotpSecret : '')
    const target = mailevaTarget(username)
    if (!clientId || !username || !clientSecret || !password || !target) {
      return invalid(c, 'Maileva exige l’identifiant, l’utilisateur, le secret et le mot de passe.')
    }
    if (
      senderId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(senderId)
    ) {
      return invalid(c, 'L’expéditeur électronique est l’UUID Maileva, pas un nom.')
    }
    if (totpSecret) {
      try {
        decodeBase32(totpSecret)
      } catch {
        return invalid(
          c,
          'La clé TOTP est la clé permanente de 32 caractères, pas un code à 6 chiffres.'
        )
      }
    }
    const lines = mailevaLines(address)
    if (lines.some((line) => line.length > 38)) {
      return invalid(c, 'Chaque ligne d’adresse expéditeur fait 38 caractères maximum.')
    }
    if (lines.some(Boolean) && (!lines[1] || !/^\d{5}\s+\S/.test(lines[5] ?? ''))) {
      return invalid(c, 'L’adresse exige un nom, un code postal et une ville.')
    }
    const nextAccount = mailevaAccount(clientId, username)
    const previousAccount = mailevaAccount(current.mailevaClientId, current.mailevaUsername)
    if (
      current.mailevaClientId &&
      nextAccount !== previousAccount &&
      unsubmittedMailevaOperations() > 0
    ) {
      return invalid(c, 'Un envoi Maileva n’est pas encore soumis.')
    }
    try {
      await mailevaToken({ target, clientId, clientSecret, username, password }, true)
    } catch {
      return invalid(c, 'Maileva a refusé les identifiants.')
    }
    await writeProviders({
      ...readProviders(),
      mailevaClientId: clientId,
      mailevaUsername: username,
      mailevaSenderId: senderId,
      mailevaAddress: lines.join('\n'),
      mailevaClientSecret: clientSecret,
      mailevaPassword: password,
      mailevaTotpSecret: totpSecret
    })
    c.header('Cache-Control', 'no-store')
    return c.json({ data: {} })
  }

  return invalid(c, 'Groupe inconnu.')
}
