import { type LlmType, readProviders } from './providers'

const DEFAULT_UPSTREAM_BASE_URLS: Partial<Record<LlmType, string>> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1'
}

const activeTokenHashes = new Set<string>()

function hashToken(token: string): string {
  return new Bun.CryptoHasher('sha512').update(token).digest('hex')
}

export function issueLlmProxyToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = `pierre-vm-${bytes.toHex()}`
  activeTokenHashes.add(hashToken(token))
  return token
}

export function revokeLlmProxyToken(token: string | undefined): void {
  if (!token) return
  activeTokenHashes.delete(hashToken(token))
}

export function isValidLlmProxyToken(token: string | null | undefined): boolean {
  if (!token || !token.startsWith('pierre-vm-')) return false
  return activeTokenHashes.has(hashToken(token))
}

function extractProxyToken(headers: Headers): string | null {
  const apiKey = headers.get('x-api-key')?.trim()
  if (apiKey) return apiKey
  const auth = headers.get('authorization')?.trim()
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim() || null
  }
  return null
}

function resolveUpstreamBase(provider: LlmType, configuredBaseUrl: string): string {
  const trimmed = configuredBaseUrl.trim().replace(/\/+$/, '')
  if (trimmed) return trimmed
  return DEFAULT_UPSTREAM_BASE_URLS[provider] ?? ''
}

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'authorization',
  'x-api-key',
  'content-length'
])

export async function proxyLlmRequest(
  request: Request,
  subpath: string,
  fetcher: typeof fetch = fetch
): Promise<Response> {
  const token = extractProxyToken(request.headers)
  if (!isValidLlmProxyToken(token)) {
    return Response.json(
      { error: { code: 'unauthorized', message: 'Invalid VM proxy token' } },
      { status: 401 }
    )
  }

  const providers = readProviders()
  const provider = providers.llmType
  if (provider !== 'anthropic' && provider !== 'openai' && provider !== 'openai-compatible') {
    return Response.json(
      {
        error: {
          code: 'not_configured',
          message: 'LLM provider not configured'
        }
      },
      { status: 503 }
    )
  }

  const upstreamBase = resolveUpstreamBase(provider, providers.llmBaseUrl)
  if (!upstreamBase) {
    return Response.json(
      {
        error: {
          code: 'not_configured',
          message: 'LLM base URL not configured'
        }
      },
      { status: 503 }
    )
  }

  const cleanSubpath = subpath.replace(/^\/+/, '')
  const reqUrl = new URL(request.url)
  const targetUrl = `${upstreamBase}/${cleanSubpath}${reqUrl.search}`

  const headers = new Headers()
  for (const [key, value] of request.headers.entries()) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value)
    }
  }
  if (providers.llmApiKey) {
    if (provider === 'anthropic') headers.set('x-api-key', providers.llmApiKey)
    else headers.set('authorization', `Bearer ${providers.llmApiKey}`)
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const upstream = await fetcher(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
    signal: request.signal
  })

  const responseHeaders = new Headers()
  for (const [key, value] of upstream.headers.entries()) {
    const lower = key.toLowerCase()
    if (
      lower !== 'content-encoding' &&
      lower !== 'content-length' &&
      lower !== 'transfer-encoding'
    ) {
      responseHeaders.set(key, value)
    }
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders
  })
}
