export type IpcApiError = {
  error: {
    code?: string
    message: string
  }
}

export type IpcDataResult<T> = { data: T } | IpcApiError | null

export type BinaryDownloadResult = { saved: true } | { canceled: true } | IpcApiError

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type HttpRequestParams = {
  baseUrl: string
  path: string
  method?: HttpMethod
  query?: string
  headers?: Record<string, string>
  body?: unknown
  rawBody?: string
  binaryBody?: Uint8Array
  responseType?: 'json' | 'arrayBuffer' | 'none'
  label?: string
}

export type HttpResponse = {
  ok: boolean
  status: number
  etag?: string
  contentType?: string
  data?: unknown
  text?: string
} | null

export type DownloadBinaryParams = {
  baseUrl: string
  path: string
  method?: 'GET' | 'POST'
  body?: unknown
  fallbackFilename: string
  fallbackError: string
  label: string
  filters?: Array<{ name: string; extensions: string[] }>
}

export type AppUpdateState =
  | { status: 'idle' }
  | { status: 'downloading' }
  | { status: 'downloaded'; version: string | null }
  | { status: 'error' }
