import type { UpdateEntry } from '@/features/updates/types'

export const DOCS_BASE_URL = 'https://charnould.github.io/pierre'
const TTL_MS = 15 * 60_000
const enc = encodeURIComponent
let cache: { value: UpdateEntry[]; at: number } | null = null
let pending: Promise<UpdateEntry[]> | null = null
const mdCache = new Map<string, string>()

export function updatesIndexUrl() {
  return `${DOCS_BASE_URL}/changelog.json`
}
export function updateMarkdownUrl(slug: string) {
  return `${DOCS_BASE_URL}/changelog/${enc(slug)}.md`
}
export function updateAssetUrl(slug: string, rel: string) {
  return `${DOCS_BASE_URL}/changelog/${enc(slug)}/${rel.split('/').map(enc).join('/')}`
}
export function stripFrontmatter(md: string) {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
}
export function stripLeadingH1(md: string) {
  return md.replace(/^\s*#\s+.+\r?\n+/, '')
}
export function resolveMarkdownImages(md: string, slug: string) {
  return md.replace(
    /!\[([^\]]*)\]\(\.\/([^)]+)\)/g,
    (_, a: string, p: string) => `![${a}](${updateAssetUrl(slug, p)})`
  )
}
export function formatUpdateDate(d: string) {
  return new Date(d).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })
}
function isEntry(v: unknown): v is UpdateEntry {
  return (
    Boolean(v && typeof v === 'object') &&
    ['slug', 'title', 'date'].every((k) => typeof (v as Record<string, unknown>)[k] === 'string')
  )
}
export function parseUpdatesIndex(raw: unknown): UpdateEntry[] {
  return Array.isArray(raw)
    ? raw.filter(isEntry).toSorted((a, b) => b.date.localeCompare(a.date))
    : []
}
export function clearUpdatesCache(): void {
  cache = pending = null
  mdCache.clear()
}
async function fetchText(url: string): Promise<string> {
  const api = typeof window !== 'undefined' ? window.api?.fetchUrl : undefined
  const text = api
    ? await api(url)
    : await fetch(url).then((r) =>
        r.ok ? r.text() : Promise.reject(new Error(`fetch_failed:${r.status}`))
      )
  if (text === null) throw new Error('fetch_failed')
  return text
}
export function fetchUpdatesIndex(opts?: { force?: boolean }): Promise<UpdateEntry[]> {
  if (!opts?.force && cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.value)
  if (!opts?.force && pending) return pending
  return (pending = fetchText(updatesIndexUrl())
    .then((t) => (cache = { value: parseUpdatesIndex(JSON.parse(t)), at: Date.now() }).value)
    .finally(() => void (pending = null)))
}
export async function fetchUpdateMarkdown(slug: string, opts?: { force?: boolean }) {
  const hit = !opts?.force ? mdCache.get(slug) : undefined
  if (hit !== undefined) return hit
  const md = resolveMarkdownImages(
    stripLeadingH1(stripFrontmatter(await fetchText(updateMarkdownUrl(slug)))),
    slug
  )
  mdCache.set(slug, md)
  return md
}
