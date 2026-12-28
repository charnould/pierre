// Met à jour les articles Markdown de `docs/public/core-intelligence-hlm/knowledge/Wikipédia` depuis l’API parse de fr.wikipedia.org.
// Usage : bun run server:wikipedia (ou bun server/scripts/wikipedia.ts)

import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { Window } from 'happy-dom'
import TurndownService from 'turndown'

// ── Wikipedia pages to scrape ────────────────────────────────────────────────
// Add or edit French Wikipedia article titles to update the knowledge corpus.

const WIKIPEDIA_PAGES = [
  'Agence_nationale_de_contrôle_du_logement_social',
  "Agence_nationale_de_l'habitat",
  'Agence_nationale_pour_la_rénovation_urbaine',
  'Aide_au_logement',
  "Centre_d'hébergement_d'urgence",
  'Centre_national_des_œuvres_universitaires_et_scolaires',
  'Centre_régional_des_œuvres_universitaires_et_scolaires',
  "Code_de_la_construction_et_de_l'habitation",
  'Crises_du_logement_en_France',
  'Droit_au_logement_en_France',
  'Emmanuelle_Cosse',
  "Entreprise_sociale_pour_l'habitat",
  'Fondation_pour_le_logement_des_défavorisés',
  'Garantie_universelle_des_loyers',
  'Habitation_à_loyer_modéré_(France)',
  'Historique_du_logement_social_en_France',
  'Logement_étudiant_en_France',
  'Logement_intermédiaire',
  'Logement_social_en_France',
  "Loi_d'orientation_et_de_programmation_pour_la_ville_et_la_rénovation_urbaine",
  "Loi_portant_évolution_du_logement,_de_l'aménagement_et_du_numérique",
  "Loi_pour_l'accès_au_logement_et_un_urbanisme_rénové",
  "Loi_relative_à_la_différenciation,_la_décentralisation,_la_déconcentration_et_portant_diverses_mesures_de_simplification_de_l'action_publique_locale",
  'Loi_relative_à_la_solidarité_et_au_renouvellement_urbains',
  'Ministre_du_Logement',
  'Mixité_sociale_en_France',
  "Organisme_d'habitations_à_loyer_modéré_(France)",
  "Participation_des_employeurs_à_l'effort_de_construction",
  'Prêt_locatif_à_usage_social',
  'Prêt_locatif_intermédiaire',
  'Prêt_locatif_social',
  'Quartier_prioritaire_de_la_politique_de_la_ville',
  "Union_sociale_pour_l'habitat",
  'Valérie_Létard',
  'Vincent_Jeanbrun',
  'Louis_Loucheur'
] as const

// ── Constants ────────────────────────────────────────────────────────────────

const REPO_ROOT = join(import.meta.dir, '../..')

/** Installed knowledge corpus. One Markdown file per French Wikipedia page. */
const WIKI_OUTPUT_DIR = join(REPO_ROOT, 'docs/public/core-intelligence-hlm/knowledge/Wikipédia')

const WIKIPEDIA_API_URL = 'https://fr.wikipedia.org/w/api.php'
const USER_AGENT = 'PIERRE/1.0 (contact: charnould@pierre-ia.org)'
const REQUEST_TIMEOUT_MS = 30_000

/** Delay between requests to comply with Wikipedia's API usage guidelines. */
const RATE_LIMIT_MS = 2000

const SECTIONS_TO_REMOVE = new Set([
  'Annexe',
  'Annexes',
  'Articles connexes',
  'Bibliographie',
  'Galerie',
  'Lien externe',
  'Liens',
  'Liens externes',
  'Notes',
  'Notes et références',
  'Pour approfondir',
  'Références',
  'Sources',
  'Voir aussi'
])

const NOISE_SELECTOR = [
  '.bandeau-container',
  '.bandeau-portail',
  '.bandeau-article',
  '.homonymie',
  '.hatnote',
  '.metadata',
  '.mw-editsection',
  'figure',
  '.thumb',
  '.gallery',
  '.infobox',
  '.infobox_v2',
  '.infobox-geography',
  'table.infobox',
  '.reflist',
  '.references',
  'sup.reference',
  'sup.need_ref_tag',
  '.navbox',
  '.catlinks',
  '.sister-wikipedia',
  '.noprint',
  '#toc',
  '.toc',
  '.mw-empty-elt'
].join(', ')

// ── HTML → Markdown ──────────────────────────────────────────────────────────

const cleanDocument = (doc: Document, title: string): HTMLElement => {
  const body = doc.querySelector<HTMLElement>('.mw-parser-output') ?? doc.body

  for (const el of body.querySelectorAll(NOISE_SELECTOR)) el.remove()

  // Unwrap <div> and <span> wrappers inner-first so headings are direct siblings of content.
  for (const tag of ['div', 'span'] as const) {
    for (const el of Array.from(body.querySelectorAll(tag)).toReversed()) {
      const parent = el.parentNode
      if (!parent) continue
      while (el.firstChild) parent.insertBefore(el.firstChild, el)
      el.remove()
    }
  }

  for (const heading of Array.from(body.querySelectorAll('h2, h3, h4'))) {
    if (!SECTIONS_TO_REMOVE.has(heading.textContent?.trim() ?? '')) continue

    const level = Number(heading.tagName[1])
    const toRemove: Element[] = [heading]
    let sibling = heading.nextElementSibling

    while (sibling) {
      if (['H1', 'H2', 'H3', 'H4'].includes(sibling.tagName) && Number(sibling.tagName[1]) <= level)
        break
      toRemove.push(sibling)
      sibling = sibling.nextElementSibling
    }

    for (const el of toRemove) el.remove()
  }

  const h1 = doc.createElement('h1')
  h1.textContent = title
  body.prepend(h1)

  return body
}

const markdownTable = (table: HTMLTableElement): string => {
  const rows = Array.from(table.rows)
  if (rows.length === 0) return ''

  const grid: string[][] = []
  for (const [r, row] of rows.entries()) {
    const gridRow = (grid[r] ??= [])
    let c = 0
    for (const cell of Array.from(row.cells)) {
      while (gridRow[c] !== undefined) c++
      const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replaceAll('|', '\\|')
      const rowSpan = Math.max(cell.rowSpan, 1)
      const colSpan = Math.max(cell.colSpan, 1)
      for (let dr = 0; dr < rowSpan; dr++) {
        const targetRow = (grid[r + dr] ??= [])
        for (let dc = 0; dc < colSpan; dc++) {
          targetRow[c + dc] = dc === 0 ? text : ''
        }
      }
      c += colSpan
    }
  }

  const width = Math.max(0, ...grid.map((row) => row.length))
  const header = grid[0]
  if (width === 0 || !header) return ''

  const line = (row: string[]): string =>
    `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`
  const separator = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`
  const caption = table.caption?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  const tableMd = [line(header), separator, ...grid.slice(1).map(line)].join('\n')
  return caption ? `\n\n${caption}\n\n${tableMd}\n\n` : `\n\n${tableMd}\n\n`
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced'
})

turndown.addRule('images', {
  filter: ['img', 'figure', 'figcaption'],
  replacement: () => ''
})

turndown.addRule('table', {
  filter: 'table',
  replacement: (_content, node) => markdownTable(node as HTMLTableElement)
})

turndown.addRule('links', {
  filter: 'a',
  replacement: (_content, node) => node.textContent ?? ''
})

/**
 * Cleans raw Wikipedia `action=parse` HTML and renders Markdown directly from
 * the happy-dom tree without re-parsing.
 */
export const renderWikipediaMarkdown = (html: string, title: string): string => {
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true
    }
  })
  try {
    win.document.body.innerHTML = html
    const root = cleanDocument(win.document as unknown as Document, title)
    return turndown
      .turndown(root)
      .replace(/\u00A0/g, ' ')
      .replace(/\u200B|\u200C|\u200D|\u200E|\u200F|\uFEFF/g, '')
  } finally {
    win.close()
  }
}

// ── Wikipedia API helpers ────────────────────────────────────────────────────

export const buildWikipediaUrl = (page: string): string => {
  const url = new URL(WIKIPEDIA_API_URL)
  url.searchParams.set('action', 'parse')
  url.searchParams.set('prop', 'text')
  url.searchParams.set('formatversion', '2')
  url.searchParams.set('format', 'json')
  url.searchParams.set('redirects', 'true')
  url.searchParams.set('page', page)
  return url.href
}

export const parseWikipediaResponse = (
  payload: unknown,
  page: string
): { title: string; html: string } => {
  if (!payload || typeof payload !== 'object') {
    throw new Error(`Wikipedia "${page}": unexpected non-object response`)
  }
  if ('error' in payload && payload.error && typeof payload.error === 'object') {
    const code =
      'code' in payload.error && typeof payload.error.code === 'string'
        ? payload.error.code
        : 'unknown'
    const info =
      'info' in payload.error && typeof payload.error.info === 'string'
        ? payload.error.info
        : 'no details'
    throw new Error(`Wikipedia "${page}": API error ${code} (${info})`)
  }
  if (!('parse' in payload) || !payload.parse || typeof payload.parse !== 'object') {
    throw new Error(`Wikipedia "${page}": missing parse.title or parse.text`)
  }
  const title = 'title' in payload.parse ? payload.parse.title : undefined
  const html = 'text' in payload.parse ? payload.parse.text : undefined
  if (typeof title !== 'string' || !title.trim() || typeof html !== 'string') {
    throw new Error(`Wikipedia "${page}": missing parse.title or parse.text`)
  }
  if (
    title.includes('/') ||
    title.includes('\\') ||
    title.includes('\0') ||
    title === '.' ||
    title === '..'
  ) {
    throw new Error(`Wikipedia "${page}": unsafe output title "${title}"`)
  }
  return { title, html }
}

// ── Atomic corpus installation ───────────────────────────────────────────────

const replaceDirectoryAtomic = async (
  targetDir: string,
  files: ReadonlyMap<string, string>,
  beforeSwap: (stagingDir: string) => Promise<void>
): Promise<void> => {
  const parent = dirname(targetDir)
  const id = Bun.randomUUIDv7()
  const staging = join(parent, `_tmp-wikipedia-${id}`)
  const backup = join(parent, `_bak-wikipedia-${id}`)
  let movedTarget = false

  try {
    await mkdir(staging, { recursive: true })
    await Promise.all(
      [...files.entries()].map(([filename, content]) => Bun.write(join(staging, filename), content))
    )
    await beforeSwap(staging)

    try {
      await rename(targetDir, backup)
      movedTarget = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }

    await rename(staging, targetDir)
    movedTarget = false
  } catch (error) {
    if (movedTarget) await rename(backup, targetDir).catch(() => {})
    await rm(staging, { recursive: true, force: true }).catch(() => {})
    throw error
  }

  await rm(backup, { recursive: true, force: true })
}

// ── Main entry point ─────────────────────────────────────────────────────────

const scrapeWikipedia = async (): Promise<void> => {
  const rendered = new Map<string, string>()
  const failures: string[] = []

  for (const [index, page] of WIKIPEDIA_PAGES.entries()) {
    if (index > 0) await Bun.sleep(RATE_LIMIT_MS)
    try {
      const response = await fetch(buildWikipediaUrl(page), {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`)
      }
      const { title, html } = parseWikipediaResponse(await response.json(), page)
      const filename = `${title}.md`
      if (rendered.has(filename)) {
        throw new Error(`duplicate redirected title "${title}"`)
      }
      rendered.set(filename, renderWikipediaMarkdown(html, title))
      console.log(`scraped   ${title}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`${page}: ${message}`)
      console.error(`failed    ${page}: ${message}`)
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `Wikipedia scrape aborted (${failures.length}/${WIKIPEDIA_PAGES.length} pages failed); knowledge directory was left untouched`
    )
  }

  await replaceDirectoryAtomic(WIKI_OUTPUT_DIR, rendered, async (stagingDir) => {
    const fmt = Bun.spawn([process.execPath, 'fmt', stagingDir], {
      cwd: REPO_ROOT,
      stdout: 'inherit',
      stderr: 'inherit'
    })
    const exitCode = await fmt.exited
    if (exitCode !== 0) throw new Error(`bun fmt exited ${exitCode}`)
  })

  console.log(`installed ${rendered.size} pages → ${WIKI_OUTPUT_DIR}`)
}

if (import.meta.main) {
  try {
    await scrapeWikipedia()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
