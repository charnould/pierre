export function assertHttpUrl(url: string): string {
  const trimmed = url.trim()
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`)
  }
  return trimmed.replace(/\/$/, '')
}
