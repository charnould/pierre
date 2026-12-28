import { net, type Session } from 'electron'

const DEFAULT_FETCH_TIMEOUT_MS = 30_000

/** Electron `net.fetch` options — DOM RequestInit omits `session`. */
export type NetFetchInit = RequestInit & {
  bypassCustomProtocolHandlers?: boolean
  session?: Session
  /** Request timeout in ms; pass `0` to disable timeout (e.g., streaming endpoints). */
  timeoutMs?: number
}

export function netFetch(input: string | URL, init?: NetFetchInit): ReturnType<typeof net.fetch> {
  const url = typeof input === 'string' ? input : input.href
  const { session, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, signal, ...rest } = init ?? {}
  const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
  const combinedSignal =
    signal && timeoutSignal ? AbortSignal.any([signal, timeoutSignal]) : (signal ?? timeoutSignal)
  const options: RequestInit = {
    ...rest,
    ...(combinedSignal ? { signal: combinedSignal } : {})
  }
  if (!session) return net.fetch(url, options)
  return session.fetch(url, { credentials: 'include', ...options })
}
