import type { Highlighter } from 'shiki'

/** Étage de lecteur d’une page : une page, un lecteur, du premier au dernier mot. */
export type Audience = 'decideur' | 'metier' | 'technique'

export const AUDIENCES: readonly Audience[] = ['decideur', 'metier', 'technique']

export function isAudience(value: unknown): value is Audience {
  return typeof value === 'string' && (AUDIENCES as readonly string[]).includes(value)
}

export type Frontmatter = {
  title: string
  description: string
  audience?: Audience
  bench?: 'carl'
  sidebar?: {
    order?: number
    label?: string
    hidden?: boolean
    group?: { label?: string }
    badge?: { text: string; variant?: string }
  }
}

export type Heading = {
  depth: number
  text: string
  id: string
}

export type RenderedMarkdown = {
  html: string
  headings: Heading[]
  hasMermaid: boolean
  plainText: string
}

const ALERT_META: Record<string, { kind: 'note' | 'tip' | 'caution' | 'danger'; label: string }> = {
  NOTE: { kind: 'note', label: 'Note' },
  TIP: { kind: 'tip', label: 'Conseil' },
  IMPORTANT: { kind: 'note', label: 'Important' },
  WARNING: { kind: 'caution', label: 'Attention' },
  CAUTION: { kind: 'danger', label: 'Avertissement' }
}

const COPY_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'

const EXTERNAL_ARROW = '<span class="external-arrow" aria-hidden="true">↗</span>'

function decodeEntities(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

function stripHtml(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ''))
}

export function withBase(href: string, base: string): string {
  const prefix = base.replace(/\/$/, '')
  if (!prefix || !href.startsWith('/') || href.startsWith('//') || href.startsWith(`${prefix}/`)) {
    return href
  }
  return href === '/' ? `${prefix}/` : `${prefix}${href}`
}

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** Parse YAML frontmatter using Bun's native YAML parser. */
export function parseFrontmatter(raw: string): {
  data: Frontmatter
  body: string
  frontmatterLines: number
  hasFrontmatter: boolean
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  if (!match) {
    return {
      data: { title: '', description: '' },
      body: raw,
      frontmatterLines: 0,
      hasFrontmatter: false
    }
  }

  const root = asRecord(Bun.YAML.parse(match[1] ?? '')) ?? {}
  const sidebar = asRecord(root['sidebar'])
  const group = asRecord(sidebar?.['group'])
  const badge = asRecord(sidebar?.['badge'])

  const data: Frontmatter = {
    title: typeof root['title'] === 'string' ? root['title'] : '',
    description: typeof root['description'] === 'string' ? root['description'] : '',
    ...(isAudience(root['audience']) ? { audience: root['audience'] } : {}),
    ...(root['bench'] === 'carl' ? { bench: 'carl' as const } : {}),
    ...(sidebar
      ? {
          sidebar: {
            ...(typeof sidebar['order'] === 'number' ? { order: sidebar['order'] } : {}),
            ...(typeof sidebar['label'] === 'string' ? { label: sidebar['label'] } : {}),
            ...(typeof sidebar['hidden'] === 'boolean' ? { hidden: sidebar['hidden'] } : {}),
            ...(typeof group?.['label'] === 'string' ? { group: { label: group['label'] } } : {}),
            ...(typeof badge?.['text'] === 'string'
              ? {
                  badge: {
                    text: badge['text'],
                    ...(typeof badge['variant'] === 'string' ? { variant: badge['variant'] } : {})
                  }
                }
              : {})
          }
        }
      : {})
  }

  let frontmatterLines = 0
  for (let i = 0; i < match[0].length; i++) {
    if (match[0].charCodeAt(i) === 10) frontmatterLines++
  }

  return {
    data,
    body: raw.slice(match[0].length),
    frontmatterLines,
    hasFrontmatter: true
  }
}

/** Collect optional `title="..."` metadata from fenced code blocks in document order. */
function extractFenceTitles(body: string): Array<string | undefined> {
  const titles: Array<string | undefined> = []
  let openFence: string | null = null
  for (const line of body.split('\n')) {
    const m = /^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/.exec(line)
    if (!m) continue
    const marker = m[1] ?? ''
    if (openFence === null) {
      openFence = marker
      titles.push(/title="([^"]+)"/.exec(m[2] ?? '')?.[1])
    } else if (marker[0] === openFence[0] && marker.length >= openFence.length) {
      openFence = null
    }
  }
  return titles
}

/** Render Markdown to HTML using Bun's native Markdown parser, HTMLRewriter and Shiki. */
export function renderMarkdown(
  body: string,
  options: {
    base: string
    highlighter: Highlighter
    loadedLangs: ReadonlySet<string>
  }
): RenderedMarkdown {
  const { base, highlighter, loadedLangs } = options
  const headings: Heading[] = []
  const slugCounts = new Map<string, number>()
  const fenceTitles = extractFenceTitles(body)
  let hasMermaid = false

  // 1. Native Bun CommonMark + GFM HTML render
  const rawHtml = Bun.markdown.html(body, {
    tables: true,
    strikethrough: true,
    tasklists: true,
    autolinks: true
  })

  // 2. Native Bun HTMLRewriter: base-path links/images, external links, table scroll wrappers
  const rewritten = new HTMLRewriter()
    .on('a[href]', {
      element(el) {
        const href = el.getAttribute('href')
        if (!href) return
        if (/^https?:\/\//i.test(href)) {
          el.setAttribute('target', '_blank')
          el.setAttribute('rel', 'noopener')
          el.onEndTag((end) => {
            end.before(EXTERNAL_ARROW, { html: true })
          })
        } else if (href.startsWith('/') && !href.startsWith('//')) {
          el.setAttribute('href', withBase(href, base))
        }
      }
    })
    .on('img[src]', {
      element(el) {
        const src = el.getAttribute('src')
        if (src && src.startsWith('/') && !src.startsWith('//')) {
          el.setAttribute('src', withBase(src, base))
        }
        el.setAttribute('loading', 'lazy')
      }
    })
    .on('table', {
      element(el) {
        el.before('<div class="table-scroll" tabindex="0" role="region">', {
          html: true
        })
        el.onEndTag((end) => {
          end.after('</div>', { html: true })
        })
      }
    })
    .transform(rawHtml)

  // 3. Fenced code blocks -> Mermaid or Shiki dual-theme with title bar & copy button
  let fenceIdx = 0
  let html = rewritten.replace(
    /<pre><code(?: class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_, rawLang: string | undefined, rawCode: string) => {
      const lang = (rawLang ?? 'text').toLowerCase()
      const title = fenceTitles[fenceIdx++]
      const code = decodeEntities(rawCode).replace(/\n$/, '')

      if (lang === 'mermaid') {
        hasMermaid = true
        return `<pre class="mermaid">${Bun.escapeHTML(code.trim())}</pre>`
      }

      const shikiLang = loadedLangs.has(lang) ? lang : 'text'
      const highlighted = highlighter.codeToHtml(code, {
        lang: shikiLang,
        themes: { light: 'github-light', dark: 'github-dark-default' },
        defaultColor: false
      })
      const showLang = !['text', 'txt', 'plain', 'plaintext'].includes(lang)
      const header = title
        ? `<figcaption class="code-title"><span class="code-title-name">${Bun.escapeHTML(title)}</span>${showLang ? `<span class="code-lang">${Bun.escapeHTML(lang)}</span>` : ''}</figcaption>`
        : ''
      const titledClass = title ? ' code-block-titled' : ''
      const dataLang = showLang ? ` data-lang="${Bun.escapeHTML(lang)}"` : ''

      return `<figure class="code-block${titledClass}"${dataLang}>${header}<button type="button" class="code-copy" aria-label="Copier le code" data-copy-code>${COPY_ICON}</button>${highlighted}</figure>`
    }
  )

  // 4. Headings -> custom {#id} or accent-free French slug, hover anchor & TOC collection
  html = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_, levelStr: string, inner: string) => {
    const depth = Number(levelStr)
    let customId: string | undefined
    const cleaned = inner.replace(/\s*\{#([A-Za-z0-9_-]+)\}\s*$/, (_match, id: string) => {
      customId = id
      return ''
    })
    const plain = stripHtml(cleaned).trim()
    const baseSlug = customId || slugify(plain) || 'section'
    const count = slugCounts.get(baseSlug) ?? 0
    slugCounts.set(baseSlug, count + 1)
    const id = count === 0 ? baseSlug : `${baseSlug}-${count}`

    if (depth >= 2 && depth <= 3) {
      headings.push({ depth, text: plain, id })
    }
    const anchor =
      depth >= 2
        ? `<a class="heading-anchor" href="#${id}" aria-label="Lien vers ${Bun.escapeHTML(plain)}">#</a>`
        : ''
    return `<h${depth} id="${id}">${cleaned}${anchor}</h${depth}>`
  })

  // 5. GitHub Flavored Markdown alerts (> [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION])
  html = html.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](<br\s*\/?>|\s*\n|\s*<\/p>)([\s\S]*?)<\/blockquote>/gi,
    (full, type: string, sep: string, rest: string) => {
      const meta = ALERT_META[type.toUpperCase()]
      if (!meta) return full
      const bodyHtml = (sep.endsWith('</p>') ? rest : `<p>${rest}`).trim()
      return `<aside class="alert alert-${meta.kind}"><p class="alert-title">${meta.label}</p>${bodyHtml}</aside>`
    }
  )

  // 6. Standalone images -> <figure class="doc-figure"> with optional <figcaption> from title
  html = html.replace(/<p>\s*(<img\s+[^>]*>)\s*<\/p>/g, (full, imgTag: string) => {
    const src = /\bsrc="([^"]+)"/.exec(imgTag)?.[1] ?? ''
    if (src.includes('/brand/')) return full
    const title = /\btitle="([^"]+)"/.exec(imgTag)?.[1]
    const cleanImg = imgTag.replace(/\s+title="[^"]*"/, '')
    return title
      ? `<figure class="doc-figure">${cleanImg}<figcaption>${title}</figcaption></figure>`
      : `<figure class="doc-figure">${cleanImg}</figure>`
  })

  const plainText = stripHtml(html).replace(/\s+/g, ' ').trim()
  return { html, headings, hasMermaid, plainText }
}
