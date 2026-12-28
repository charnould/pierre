import type { HttpRequestParams, HttpResponse } from '../../../src/shared/types/window-api'
import { joinServerUrl } from '../http-json'

export type HttpFetcher = (
  url: string,
  init: RequestInit & { session: unknown; timeoutMs?: number }
) => Promise<Response>

export function resolveHttpUrl(baseUrl: string, path: string, query?: string): string {
  const full = `${joinServerUrl(baseUrl, path)}${query ? `?${query}` : ''}`
  const parsed = new URL(full)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`)
  }
  return full
}

export async function performHttpRequest(
  params: HttpRequestParams,
  deps: {
    fetcher: HttpFetcher
    session: unknown
    logError: (label: string, error: unknown) => void
  }
): Promise<HttpResponse> {
  const {
    baseUrl,
    path,
    method = 'GET',
    query,
    headers: extraHeaders,
    body,
    rawBody,
    binaryBody,
    responseType = 'json',
    timeoutMs,
    label = `${method.toLowerCase()} ${path}`
  } = params

  try {
    const url = resolveHttpUrl(baseUrl, path, query)
    const headers: Record<string, string> = { ...extraHeaders }
    let requestBody: BodyInit | undefined

    if (binaryBody !== undefined && binaryBody.byteLength > 0) {
      headers['Content-Type'] ??= 'application/octet-stream'
      requestBody = new Uint8Array(binaryBody)
    } else if (rawBody !== undefined) {
      headers['Content-Type'] ??= 'text/plain; charset=utf-8'
      requestBody = rawBody
    } else if (body !== undefined) {
      headers['Content-Type'] ??= 'application/json'
      requestBody = JSON.stringify(body)
    }

    const response = await deps.fetcher(url, {
      method,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: requestBody,
      session: deps.session,
      ...(timeoutMs !== undefined ? { timeoutMs } : {})
    })

    const contentType = response.headers.get('content-type') ?? ''
    const etag = response.headers.get('etag') ?? ''

    if (responseType === 'none') {
      return { ok: response.ok, status: response.status, etag, contentType }
    }

    if (responseType === 'arrayBuffer') {
      return response.ok
        ? {
            ok: true,
            status: response.status,
            etag,
            contentType,
            data: await response.arrayBuffer()
          }
        : { ok: false, status: response.status, etag, contentType }
    }

    if (response.status === 304) {
      return { ok: false, status: 304, etag, contentType }
    }

    const text = await response.text()

    if (!response.ok) {
      deps.logError(label, new Error(`${response.status} ${text.slice(0, 500)}`))
    }

    return {
      ok: response.ok,
      status: response.status,
      etag,
      contentType,
      text
    }
  } catch (error) {
    deps.logError(label, error)
    return null
  }
}
