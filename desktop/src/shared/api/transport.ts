import type {
  BinaryDownloadResult,
  DownloadBinaryParams,
  HttpRequestParams,
  HttpResponse,
  IpcApiError,
  IpcDataResult
} from '@/shared/types/window-api'

export function enc(value: string | number) {
  return encodeURIComponent(String(value))
}
export function encPath(id: string) {
  return id.split('/').map(enc).join('/')
}

export function qs(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') search.set(k, String(v))
  }
  return search.toString()
}

export function boardSearch(
  params: {
    limit?: number
    offset?: number
    sort?: string
    bucket?: string
    filters?: Record<string, string[]>
    filter_rules?: unknown[]
  },
  trimFilters = false
): string {
  const search = new URLSearchParams()
  if (params.limit !== undefined) search.set('limit', String(params.limit))
  if (params.offset !== undefined) search.set('offset', String(params.offset))
  if (params.sort) search.set('sort', params.sort)
  if (params.bucket) search.set('bucket', params.bucket)
  if (params.filters) {
    for (const [key, values] of Object.entries(params.filters)) {
      for (const value of values) {
        if (value === undefined || value === null) continue
        const s = trimFilters ? value.trim() : value
        if (s) search.append(key, s)
      }
    }
  }
  if (params.filter_rules && params.filter_rules.length > 0) {
    search.set('rules', JSON.stringify(params.filter_rules))
  }
  return search.toString()
}

const inflightGetRequests = new Map<string, Promise<HttpResponse>>()

function parseJsonResponse(res: HttpResponse): HttpResponse {
  if (!res || res.data !== undefined || !res.text) return res
  try {
    return { ...res, data: JSON.parse(res.text) }
  } catch {
    return res
  }
}

function getRequestDedupKey(params: HttpRequestParams): string | null {
  if ((params.method ?? 'GET') !== 'GET') return null
  if (params.responseType && params.responseType !== 'json') return null
  const headerEntries = params.headers ? Object.entries(params.headers) : []
  const headerSig =
    headerEntries.length === 0
      ? ''
      : headerEntries
          .toSorted(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k.toLowerCase()}:${v}`)
          .join('\0')
  return `${params.baseUrl}\0${params.path}\0${params.query ?? ''}\0${headerSig}`
}

export function raw(params: HttpRequestParams): Promise<HttpResponse> {
  const send = window.api?.httpRequest
  if (!send) return Promise.resolve(null)

  const dedupKey = getRequestDedupKey(params)
  if (dedupKey) {
    const existing = inflightGetRequests.get(dedupKey)
    if (existing) return existing
  }

  const shouldParseJson = !params.responseType || params.responseType === 'json'
  const promise = send(params)
    .then((res) => (shouldParseJson ? parseJsonResponse(res) : res))
    .finally(() => {
      if (dedupKey) inflightGetRequests.delete(dedupKey)
    })

  if (dedupKey) inflightGetRequests.set(dedupKey, promise)
  return promise
}

export function isJson(res: HttpResponse) {
  return Boolean(res?.contentType?.toLowerCase().includes('application/json'))
}

function apiError(res: HttpResponse, fallback?: string): IpcApiError | null {
  const err = (res?.data as { error?: { code?: unknown; message?: unknown } } | undefined)?.error
  const message = typeof err?.message === 'string' ? err.message.trim() : ''
  const code = typeof err?.code === 'string' ? err.code : 'error'
  return message || fallback ? { error: { code, message: message || fallback! } } : null
}

export async function okJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res?.ok && res.data !== undefined ? (res.data as T) : null
}

export async function okStrictJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res?.ok && isJson(res) && res.data !== undefined ? (res.data as T) : null
}

export async function anyJson<T>(params: HttpRequestParams): Promise<T | null> {
  const res = await raw(params)
  return res && res.data !== undefined ? (res.data as T) : null
}

export async function dataOrError<T>(
  params: HttpRequestParams,
  fallbackError?: string
): Promise<IpcDataResult<T>> {
  const res = await raw(params)
  if (!res) return null
  if (!res.ok) return apiError(res, fallbackError)
  return res.data !== undefined ? (res.data as { data: T }) : null
}

export async function delOk(baseUrl: string, path: string): Promise<boolean> {
  const res = await raw({
    baseUrl,
    path,
    method: 'DELETE',
    responseType: 'none'
  })
  return Boolean(res?.ok)
}

export async function arrayBuffer(baseUrl: string, path: string): Promise<ArrayBuffer | null> {
  const res = await raw({ baseUrl, path, responseType: 'arrayBuffer' })
  return res?.ok && res.data instanceof ArrayBuffer ? res.data : null
}

export function download(params: DownloadBinaryParams): Promise<BinaryDownloadResult | null> {
  return window.api?.downloadBinary ? window.api.downloadBinary(params) : Promise.resolve(null)
}
