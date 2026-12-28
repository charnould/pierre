export function readStoredPrefs<T>(
  storageKey: string,
  parse: (parsed: Record<string, unknown>) => T,
  fallback: T
): T {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback
    return parse(parsed as Record<string, unknown>)
  } catch {
    return fallback
  }
}

export function writeStoredPrefs(storageKey: string, prefs: unknown): void {
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(prefs))
  } catch {
    // ignore storage quota errors
  }
}
