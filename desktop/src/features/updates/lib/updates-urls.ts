/** Static documentation site hosting the changelog index and raw Markdown entries. */
export const DOCS_BASE_URL = 'https://charnould.github.io/pierre'

export function updatesIndexUrl(): string {
  return `${DOCS_BASE_URL}/changelog.json`
}

export function updateMarkdownUrl(slug: string): string {
  return `${DOCS_BASE_URL}/changelog/${encodeURIComponent(slug)}.md`
}

export function updateAssetUrl(slug: string, relativePath: string): string {
  const encodedSlug = encodeURIComponent(slug)
  const encodedPath = relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `${DOCS_BASE_URL}/changelog/${encodedSlug}/${encodedPath}`
}
