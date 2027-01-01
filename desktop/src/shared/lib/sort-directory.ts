export function timeOrFallback(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback
  const timestamp = new Date(iso).getTime()
  return Number.isFinite(timestamp) ? timestamp : fallback
}

export function compareLocale(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { sensitivity: 'base' })
}
