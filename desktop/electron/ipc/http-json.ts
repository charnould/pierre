import type { IpcApiError } from '../../src/shared/types/window-api'

export function joinServerUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

export function parseApiError(payload: string): IpcApiError | null {
  try {
    const parsed = JSON.parse(payload) as {
      error?: { code?: unknown; message?: unknown }
    }
    const message = typeof parsed.error?.message === 'string' ? parsed.error.message.trim() : ''
    const code = typeof parsed.error?.code === 'string' ? parsed.error.code : 'error'
    return message ? { error: { code, message } } : null
  } catch {
    return null
  }
}
