import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { createHighlighter } from 'shiki'

import { renderHomePage } from './home'
import {
  NAV_SECTIONS,
  type PageMeta,
  renderDocPage,
  renderHtmlShell,
  type SidebarGroup,
  type SidebarLink,
  type SidebarNode,
  SITE
} from './layout'
import { parseFrontmatter, renderMarkdown, withBase } from './markdown'

const DOCS_DIR = join(import.meta.dir, '..')
const CONTENT_DIR = join(DOCS_DIR, 'content')
const PUBLIC_DIR = join(DOCS_DIR, 'public')
const DIST_DIR = join(DOCS_DIR, 'dist')

const SECTION_LABELS: Record<string, string> = {
  installation: 'Déployer',
  'core-data-hlm': 'Core Data HLM',
  'core-models-hlm': 'Core Models HLM',
  'core-intelligence-hlm': 'Core Intelligence HLM',
  manuel: 'Manuel utilisateur',
  articles: 'Articles',
  changelog: 'Changelog',
  brand: 'Identité visuelle'
}

const SHIKI_LANGS = [
  'bash',
  'sh',
  'shell',
  'powershell',
  'json',
  'yaml',
  'sql',
  'xml',
  'html',
  'css',
  'javascript',
  'typescript',
  'markdown',
  'csv',
  'ini',
  'toml',
  'http',
  'diff',
  'text'
] as const

type LoadedDoc = {
  meta: PageMeta
  body: string
  raw: string
  groupLabel?: string
}

function sortNodes(nodes: SidebarNode[]): SidebarNode[] {
  return nodes
    .map((node) => (node.type === 'group' ? { ...node, children: sortNodes(node.children) } : node))
    .toSorted((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'fr'))
}

function buildSectionSidebar(section: string, docs: LoadedDoc[]): SidebarNode[] {
  const sectionDocs = docs.filter((d) => d.meta.section === section && !d.meta.sidebarHidden)
  if (sectionDocs.length === 0) return []

  const groups = new Map<string, SidebarGroup>()
  const rootItems: SidebarNode[] = []

  // First pass: index pages of sub-directories define groups
  for (const doc of sectionDocs) {
    const parts = doc.meta.slug.split('/')
    if (parts.length === 1) {
      // Section root index (e.g. `manuel/index.md` -> slug `manuel`)
      rootItems.push({
        type: 'link',
        label: doc.meta.sidebarLabel || 'Vue d’ensemble',
        href: doc.meta.url,
        order: -100
      })
    } else if (parts.length === 2 && doc.meta.relPath.endsWith('/index.md')) {
      const subDir = parts[1] ?? ''
      groups.set(subDir, {
        type: 'group',
        label: doc.groupLabel ?? doc.meta.sidebarLabel,
        indexHref: doc.meta.url,
        order: doc.meta.sidebarOrder,
        children: []
      })
    }
  }

  // Second pass: leaf pages
  for (const doc of sectionDocs) {
    const parts = doc.meta.slug.split('/')
    if (parts.length === 1) continue
    if (parts.length === 2 && doc.meta.relPath.endsWith('/index.md')) continue

    const link: SidebarLink = {
      type: 'link',
      label: doc.meta.sidebarLabel,
      href: doc.meta.url,
      order: doc.meta.sidebarOrder,
      ...(doc.meta.sidebarBadge ? { badge: doc.meta.sidebarBadge } : {})
    }

    if (parts.length === 2) {
      rootItems.push(link)
    } else {
      const subDir = parts[1] ?? ''
      let group = groups.get(subDir)
      if (!group) {
        group = { type: 'group', label: subDir, order: 999, children: [] }
        groups.set(subDir, group)
      }
      group.children.push(link)
    }
  }

  return sortNodes([...rootItems, ...groups.values()])
}

function flattenSidebar(nodes: SidebarNode[]): Array<{ label: string; href: string }> {
  const out: Array<{ label: string; href: string }> = []
  for (const node of nodes) {
    if (node.type === 'link') {
      out.push({ label: node.label, href: node.href })
    } else {
      if (node.indexHref) out.push({ label: node.label, href: node.indexHref })
      out.push(...flattenSidebar(node.children))
    }
  }
  return out
}

async function copyFonts(): Promise<void> {
  const assetsDir = join(DIST_DIR, 'assets')
  mkdirSync(assetsDir, { recursive: true })
  const fontSources = [
    ['@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', 'geist-latin.woff2'],
    [
      '@fontsource-variable/merriweather/files/merriweather-latin-wght-normal.woff2',
      'merriweather-latin.woff2'
    ],
    [
      '@fontsource-variable/merriweather/files/merriweather-latin-wght-italic.woff2',
      'merriweather-latin-italic.woff2'
    ],
    [
      '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2',
      'geist-mono-latin.woff2'
    ]
  ] as const

  for (const [spec, outName] of fontSources) {
    const resolved = Bun.resolveSync(spec, DOCS_DIR)
    await Bun.write(join(assetsDir, outName), Bun.file(resolved))
  }
}

async function bundleClientScripts(): Promise<void> {
  const outdir = join(DIST_DIR, 'assets')
  mkdirSync(outdir, { recursive: true })

  const entries = [
    { input: join(import.meta.dir, 'client.ts'), naming: 'client.js' },
    { input: join(import.meta.dir, 'mermaid-client.ts'), naming: 'mermaid.js' },
    { input: join(import.meta.dir, 'plates/index.ts'), naming: 'home.js' }
  ]

  for (const entry of entries) {
    const result = await Bun.build({
      entrypoints: [entry.input],
      outdir,
      naming: entry.naming,
      target: 'browser',
      format: 'esm',
      minify: true
    })
    if (!result.success) {
      for (const log of result.logs) console.error(log)
      throw new Error(`Échec du bundle client ${entry.naming}`)
    }
  }
}

function renderNotFoundPage(): string {
  const homeHref = withBase('/', SITE.base)
  return renderHtmlShell({
    title: `Page introuvable · ${SITE.title}`,
    description: 'La page demandée n’existe pas ou a été déplacée.',
    canonical: `${SITE.url}${withBase('/404.html', SITE.base)}`,
    currentUrl: '/404',
    showMenu: false,
    noindex: true,
    body: `<main id="main-content" class="not-found">
      <p class="not-found-code">404</p>
      <h1>Page introuvable</h1>
      <p>La page demandée n’existe pas ou a été déplacée.</p>
      <a class="btn btn-secondary" href="${homeHref}">Retour à l’accueil</a>
    </main>`
  })
}

export async function buildSite(): Promise<void> {
  const started = performance.now()
  rmSync(DIST_DIR, { recursive: true, force: true })
  mkdirSync(DIST_DIR, { recursive: true })

  // 1. Copy public/ assets
  if (existsSync(PUBLIC_DIR)) {
    cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true })
  }

  // 2. Bundle & minify CSS natively with Bun.build, copy fonts and bundle client scripts
  async function bundleCss() {
    const res = await Bun.build({
      entrypoints: [join(import.meta.dir, 'style.css')],
      outdir: join(DIST_DIR, 'assets'),
      naming: 'style.css',
      minify: true,
      external: ['*.woff2']
    })
    if (!res.success) {
      for (const log of res.logs) console.error(log)
      throw new Error('Échec du bundle CSS style.css')
    }
  }

  await Promise.all([bundleCss(), copyFonts(), bundleClientScripts()])

  // 3. Load all Markdown files from docs/content/
  const glob = new Bun.Glob('**/*.md')
  const relFiles = [...glob.scanSync({ cwd: CONTENT_DIR })].toSorted()

  const docs: LoadedDoc[] = await Promise.all(
    relFiles.map(async (relPath) => {
      const raw = await Bun.file(join(CONTENT_DIR, relPath)).text()
      const { data, body } = parseFrontmatter(raw)
      const withoutExt = relPath.replace(/\.md$/, '')
      const slug = withoutExt.replace(/\/index$/, '')
      const section = slug.split('/')[0] ?? ''
      const url = `/${slug}/`

      return {
        meta: {
          slug,
          url,
          relPath,
          section,
          title: data.title || slug,
          description: data.description || '',
          sidebarLabel: data.sidebar?.label || data.title || slug,
          sidebarOrder: data.sidebar?.order ?? 999,
          sidebarHidden: Boolean(data.sidebar?.hidden),
          ...(data.sidebar?.badge ? { sidebarBadge: data.sidebar.badge } : {}),
          ...(data.bench ? { bench: data.bench } : {}),
          ...(data.audience ? { audience: data.audience } : {}),
          markdownUrl: `/${slug}/index.md`
        },
        body,
        raw,
        ...(data.sidebar?.group?.label ? { groupLabel: data.sidebar.group.label } : {})
      }
    })
  )

  // 4. Build per-section sidebars & prev/next maps
  const sectionSidebars = new Map<string, SidebarNode[]>()
  const sectionFlats = new Map<string, Array<{ label: string; href: string }>>()
  for (const section of Object.keys(SECTION_LABELS)) {
    const tree = buildSectionSidebar(section, docs)
    if (section === 'installation') {
      const autresChildren: SidebarLink[] = []
      const brandDoc = docs.find((d) => d.meta.slug === 'brand' && !d.meta.sidebarHidden)
      if (brandDoc) {
        autresChildren.push({
          type: 'link',
          label: brandDoc.meta.sidebarLabel,
          href: brandDoc.meta.url,
          order: 0
        })
      }
      const articleDocs = docs
        .filter((d) => d.meta.section === 'articles' && !d.meta.sidebarHidden)
        .toSorted(
          (a, b) =>
            a.meta.sidebarOrder - b.meta.sidebarOrder ||
            a.meta.sidebarLabel.localeCompare(b.meta.sidebarLabel, 'fr')
        )
      for (const article of articleDocs) {
        autresChildren.push({
          type: 'link',
          label: article.meta.slug === 'articles' ? 'Articles' : article.meta.sidebarLabel,
          href: article.meta.url,
          order: article.meta.sidebarOrder + 1
        })
      }
      if (autresChildren.length > 0) {
        tree.push({
          type: 'group',
          label: 'Autres',
          order: 4,
          children: autresChildren
        })
      }
    }
    sectionSidebars.set(section, tree)
    sectionFlats.set(section, flattenSidebar(tree))
  }

  // 5. Render all doc pages with Shiki
  const highlighter = await createHighlighter({
    themes: ['github-light', 'github-dark-default'],
    langs: [...SHIKI_LANGS]
  })
  const loadedLangs = new Set<string>(SHIKI_LANGS)

  const searchIndex: Array<{
    title: string
    description: string
    section: string
    url: string
    headings: string[]
    excerpt: string
  }> = []

  const sitemapUrls: string[] = [`${SITE.url}${withBase('/', SITE.base)}`]
  const llmsSections = new Map<string, string[]>()
  const llmsFullParts: string[] = [`# ${SITE.title}\n\n> ${SITE.description}\n`]

  await Promise.all(
    docs.map(async (doc) => {
      const rendered = renderMarkdown(doc.body, {
        base: SITE.base,
        highlighter,
        loadedLangs
      })

      const sectionLabel = SECTION_LABELS[doc.meta.section] ?? doc.meta.section
      const sidebarSection =
        doc.meta.section === 'brand' || doc.meta.section === 'articles'
          ? 'installation'
          : doc.meta.section
      const sidebarTitle = SECTION_LABELS[sidebarSection] ?? sectionLabel
      const sidebarTree = sectionSidebars.get(sidebarSection) ?? []
      const flat = sectionFlats.get(sidebarSection) ?? []
      const idx = flat.findIndex((item) => item.href === doc.meta.url)
      const prev = idx > 0 ? flat[idx - 1] : undefined
      const next = idx >= 0 && idx < flat.length - 1 ? flat[idx + 1] : undefined

      const pageHtml = renderDocPage({
        page: doc.meta,
        html: rendered.html,
        headings: rendered.headings,
        hasMermaid: rendered.hasMermaid,
        sidebarTree,
        sectionLabel,
        sidebarTitle,
        ...(prev ? { prev } : {}),
        ...(next ? { next } : {})
      })

      const outDir = join(DIST_DIR, doc.meta.slug)
      mkdirSync(outDir, { recursive: true })
      const cleanMd = `# ${doc.meta.title}\n\n${doc.meta.description ? `> ${doc.meta.description}\n\n` : ''}${doc.body.trim()}\n`

      await Promise.all([
        Bun.write(join(outDir, 'index.html'), pageHtml),
        Bun.write(join(outDir, 'index.md'), cleanMd)
      ])

      searchIndex.push({
        title: doc.meta.title,
        description: doc.meta.description,
        section: sectionLabel,
        url: withBase(doc.meta.url, SITE.base),
        headings: rendered.headings.map((h) => h.text),
        excerpt: rendered.plainText.slice(0, 600)
      })

      sitemapUrls.push(`${SITE.url}${withBase(doc.meta.url, SITE.base)}`)

      const lines = llmsSections.get(sectionLabel) ?? []
      lines.push(
        `- [${doc.meta.title}](${SITE.url}${withBase(doc.meta.markdownUrl, SITE.base)})${doc.meta.description ? ` — ${doc.meta.description}` : ''}`
      )
      llmsSections.set(sectionLabel, lines)
      llmsFullParts.push(`\n---\n\n${cleanMd}`)
    })
  )

  highlighter.dispose()

  // 6. Write homepage, 404, search.json, llms.txt, llms-full.txt, sitemap.xml, robots.txt
  const llmsLines = [`# ${SITE.title}`, '', `> ${SITE.description}`, '']
  for (const section of NAV_SECTIONS) {
    const entries = llmsSections.get(section.label)
    if (!entries?.length) continue
    llmsLines.push(`## ${section.label}`, '', ...entries.toSorted(), '')
  }
  const articleEntries = llmsSections.get('Articles')
  if (articleEntries?.length) {
    llmsLines.push('## Articles', '', ...articleEntries.toSorted(), '')
  }

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
    .toSorted()
    .map((u) => `  <url><loc>${u}</loc></url>`)
    .join('\n')}\n</urlset>\n`

  const robotsTxt = `User-agent: *\nAllow: /\nSitemap: ${SITE.url}${withBase('/sitemap.xml', SITE.base)}\n`

  const homeHtml = await renderHomePage()
  mkdirSync(dirname(join(DIST_DIR, 'index.html')), { recursive: true })

  await Promise.all([
    Bun.write(join(DIST_DIR, 'index.html'), homeHtml),
    Bun.write(join(DIST_DIR, '404.html'), renderNotFoundPage()),
    Bun.write(join(DIST_DIR, 'search.json'), JSON.stringify(searchIndex)),
    Bun.write(join(DIST_DIR, 'llms.txt'), llmsLines.join('\n')),
    Bun.write(join(DIST_DIR, 'llms-full.txt'), llmsFullParts.join('\n')),
    Bun.write(join(DIST_DIR, 'sitemap.xml'), sitemapXml),
    Bun.write(join(DIST_DIR, 'robots.txt'), robotsTxt)
  ])

  const ms = Math.round(performance.now() - started)
  console.log(`✓ ${docs.length + 1} pages construites dans docs/dist en ${ms} ms`)
}

if (import.meta.main) {
  await buildSite()
}
