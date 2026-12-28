import { type Heading, withBase } from './markdown'

export const SITE = {
  url: 'https://charnould.github.io',
  base: '/pierre',
  title: 'PIERRE',
  description:
    'PIERRE — application IA-First open code pour le logement social français, Core Data HLM, Core Models HLM (CARL, PÉPIN, MORSE) et Core Intelligence HLM.',
  github: 'https://github.com/charnould/pierre',
  editPattern: 'https://github.com/charnould/pierre/edit/master/docs/content/{path}'
} as const

export const NAV_SECTIONS = [
  { id: 'installation', label: 'Déployer', href: '/installation/' },
  { id: 'core-data-hlm', label: 'Core Data HLM', href: '/core-data-hlm/' },
  {
    id: 'core-models-hlm',
    label: 'Core Models HLM',
    href: '/core-models-hlm/'
  },
  {
    id: 'core-intelligence-hlm',
    label: 'Core Intelligence HLM',
    href: '/core-intelligence-hlm/'
  },
  { id: 'manuel', label: 'Manuel utilisateur', href: '/manuel/' },
  { id: 'changelog', label: 'Changelog', href: '/changelog/' }
] as const

export type SidebarLink = {
  type: 'link'
  label: string
  href: string
  order: number
  badge?: { text: string; variant?: string }
}

export type SidebarGroup = {
  type: 'group'
  label: string
  indexHref?: string
  order: number
  children: SidebarNode[]
}

export type SidebarNode = SidebarLink | SidebarGroup

export type PageMeta = {
  slug: string
  url: string
  relPath: string
  section: string
  title: string
  description: string
  sidebarLabel: string
  sidebarOrder: number
  sidebarHidden: boolean
  sidebarBadge?: { text: string; variant?: string }
  bench?: 'carl'
  audience?: 'human'
  markdownUrl: string
}

const PAGE_ICONS: Record<string, string> = {
  '/brand': '/brand/pierre.svg',
  '/core-data-hlm/otto': '/brand/otto.svg',
  '/core-models-hlm/carl': '/brand/carl.svg',
  '/core-models-hlm/pepin': '/brand/pepin.svg',
  '/core-models-hlm/morse': '/brand/morse.svg'
}

const ICON_SEARCH = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`
const ICON_GITHUB = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.31.1-2.73 0 0 .84-.27 2.75 1.05A9.36 9.36 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z"/></svg>`
const ICON_SUN = `<svg class="icon-sun" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`
const ICON_MOON = `<svg class="icon-moon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`
const ICON_MENU = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>`
const ICON_COPY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`
const ICON_MD = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`

const THEME_INIT_SCRIPT = `<script>(function(){try{var k='pierre-docs-theme',s=localStorage.getItem(k);if(s==='dark'||s==='light'){document.documentElement.setAttribute('data-mode',s);document.documentElement.style.colorScheme=s}}catch(e){}})()</script>`

type BenchRegister = 'reclamation' | 'travaux'

type BenchRegisterConfig = {
  id: BenchRegister
  label: string
  inputLabel: string
  placeholder: string
  emptyError: string
  examples: ReadonlyArray<readonly [label: string, text: string]>
}

type BenchConfig = {
  api: string
  title: string
  rows: number
  registers: ReadonlyArray<BenchRegisterConfig>
}

const BENCHES: Record<'carl', BenchConfig> = {
  carl: {
    api: 'https://agent.pierre-ia.org/carl',
    title: 'Tester CARL en direct',
    rows: 6,
    registers: [
      {
        id: 'reclamation',
        label: 'Réclamation',
        inputLabel: 'Message locataire ou candidat',
        placeholder: 'Écrire un message…',
        emptyError: 'Écrivez un message, ou choisissez un exemple.',
        examples: [
          ['Fuite', "Fuite d'eau dans la salle de bain, au lavabo, en filet depuis hier."],
          ['Toiture', 'L’eau passe par le toit et coule au plafond de ma salle de bain.'],
          ['Chauffage', 'Plus de chauffage depuis hier soir, les radiateurs sont froids.'],
          ['Courant', "Plus de courant dans tout l'appartement depuis ce matin."],
          ['Ascenseur', "L'ascenseur est en panne depuis ce matin."],
          ['Moisissure', 'Il y a des taches noires de moisissure dans la chambre.'],
          ['Hall', 'Les parties communes sont sales, le hall est plein de sacs.'],
          ['Volet', 'Le volet de la chambre ne remonte plus.'],
          ['Porte', 'Vous êtes des incapables, ma porte ne ferme plus.'],
          ['Quittance', "Pouvez-vous m'envoyer ma quittance de loyer ?"],
          ['Préavis', 'Je souhaite donner mon préavis pour quitter le logement.'],
          ['Candidature', 'Où en est ma demande de logement ?'],
          ['Assurance', "Je vous transmets mon attestation d'assurance habitation."],
          ['Musique', 'Les voisins ont mis la musique jusqu’à minuit.'],
          ['Harcèlement', "Mon voisin me harcèle et m'insulte dans le hall."],
          ['Squat', "Le logement d'à côté est squatté depuis une semaine."],
          ['Détresse', "Je suis tombé dans la salle de bain, je n'arrive pas à me relever."],
          ['Isolement', 'Ma voisine âgée ne répond plus depuis plusieurs jours.']
        ]
      },
      {
        id: 'travaux',
        label: 'Travaux',
        inputLabel: 'Prestation unitaire de travaux (BPU)',
        placeholder: 'Écrire un libellé de prestation…',
        emptyError: 'Écrivez une prestation, ou choisissez un exemple.',
        examples: [
          ['Sol PVC (amiante)', 'Dépose et pose revêtement de sol PVC séjour'],
          ['Vigik hall', 'Remplacement du lecteur Vigik sur la porte du hall'],
          ['Mitigeur SDB', 'Remplacement mitigeur douche salle de bain'],
          ['Tableau NFC', 'Mise aux normes tableau électrique NFC 15-100'],
          ['Chaudière P2', 'Visite annuelle entretien chaudière individuelle gaz forfait P2'],
          ['Porte entrée', 'Remplacement cylindre européen porte d’entrée pavillon'],
          ['Haie pavillon', 'Taille de haie et tonte pelouse jardin privatif pavillon'],
          ['Douche PMR', 'Fourniture et pose barre d’appui et siège de douche PMR'],
          ['Bâchage toit', 'Mise en sécurité bâchage provisoire toiture suite tempête'],
          ['Diagnostic RAAT', 'Repérage amiante avant travaux RAAT logement'],
          ['Désamiantage SS3', 'Retrait dalles de sol amiantées en sous-section 3 SS3'],
          ['Forfait frais', 'Forfait déplacement et prise en charge chantier']
        ]
      }
    ]
  }
}

function renderModelBench(model: 'carl'): string {
  const bench = BENCHES[model]
  const inputId = `model-bench-input-${model}`
  const initial = bench.registers[0]!

  const registerButtons = bench.registers
    .map((reg, index) => {
      const pressed = index === 0 ? 'true' : 'false'
      return `<button type="button" class="bench-register" data-bench-register="${reg.id}" data-input-label="${Bun.escapeHTML(reg.inputLabel)}" data-placeholder="${Bun.escapeHTML(reg.placeholder)}" data-empty-error="${Bun.escapeHTML(reg.emptyError)}" aria-pressed="${pressed}">${Bun.escapeHTML(reg.label)}</button>`
    })
    .join('')

  const exampleGroups = bench.registers
    .map((reg, index) => {
      const chips = reg.examples
        .map(
          ([label, text]) =>
            `<button type="button" class="bench-chip" data-texte="${Bun.escapeHTML(text)}" aria-pressed="false">${Bun.escapeHTML(label)}</button>`
        )
        .join('')
      const hiddenAttr = index === 0 ? '' : ' hidden'
      return `<div class="bench-examples" data-bench-examples="${reg.id}"${hiddenAttr}>${chips}</div>`
    })
    .join('\n  ')

  return `<aside class="model-bench" data-model-bench data-api="${bench.api}" data-register="${initial.id}" data-placeholder="${Bun.escapeHTML(initial.placeholder)}" data-empty-error="${Bun.escapeHTML(initial.emptyError)}">
  <div class="bench-head">
    <p class="bench-title"><img class="bench-mascot" src="${withBase(`/brand/${model}.svg`, SITE.base)}" width="32" height="32" alt="" aria-hidden="true" /><span>${Bun.escapeHTML(bench.title)}</span></p>
    <div class="bench-head-right">
      <div class="bench-registers" role="group" aria-label="Registre CARL" data-bench-registers>${registerButtons}</div>
      <span class="bench-endpoint">POST /${model}</span>
    </div>
  </div>
  ${exampleGroups}
  <div class="bench-grid">
    <form class="bench-form" data-bench-form>
      <label class="bench-label" for="${inputId}" data-bench-input-label>${Bun.escapeHTML(initial.inputLabel)}</label>
      <textarea id="${inputId}" name="texte" rows="${bench.rows}" placeholder="${Bun.escapeHTML(initial.placeholder)}" autocomplete="off"></textarea>
      <div><button type="submit" class="bench-submit" data-bench-submit>Qualifier</button></div>
    </form>
    <div class="bench-output">
      <div class="bench-output-head">
        <span class="bench-label">Résultat</span>
        <span class="bench-duration" data-bench-duration aria-live="polite"></span>
      </div>
      <p class="bench-box bench-idle" data-bench-idle>Le JSON apparaît ici.</p>
      <p class="bench-box bench-error" data-bench-error hidden aria-live="polite"></p>
      <pre class="bench-box bench-result" data-bench-result hidden aria-live="polite"></pre>
    </div>
  </div>
</aside>`
}

function normalizeRoute(url: string): string {
  return url.replace(/\/$/, '') || '/'
}

function nodeHasActive(node: SidebarNode, current: string): boolean {
  if (node.type === 'link') return normalizeRoute(node.href) === current
  if (node.indexHref && normalizeRoute(node.indexHref) === current) return true
  return node.children.some((child) => nodeHasActive(child, current))
}

function renderSidebarNodes(nodes: SidebarNode[], current: string, nested = false): string {
  const items = nodes
    .map((node) => {
      if (node.type === 'link') {
        const route = normalizeRoute(node.href)
        const active = route === current
        const icon = PAGE_ICONS[route]
        const iconHtml = icon
          ? `<img class="sidebar-mascot" src="${withBase(icon, SITE.base)}" width="16" height="16" alt="" aria-hidden="true" />`
          : ''
        const badge = node.badge
          ? `<span class="sidebar-badge">${Bun.escapeHTML(node.badge.text)}</span>`
          : ''
        return `<li><a class="sidebar-link" href="${withBase(node.href, SITE.base)}"${active ? ' aria-current="page"' : ''}><span class="sidebar-link-main">${iconHtml}<span>${Bun.escapeHTML(node.label)}</span></span>${badge}</a></li>`
      }

      const active = nodeHasActive(node, current)
      const childLinks: SidebarNode[] = node.indexHref
        ? [
            {
              type: 'link',
              label: 'Vue d’ensemble',
              href: node.indexHref,
              order: -1
            },
            ...node.children
          ]
        : node.children

      if (!nested) {
        return `<li class="sidebar-section">
          <div class="sidebar-group-title">${Bun.escapeHTML(node.label)}</div>
          <ul class="sidebar-list">${renderSidebarNodes(childLinks, current, true)}</ul>
        </li>`
      }

      return `<li>
        <details class="sidebar-details"${active ? ' open' : ''}>
          <summary class="sidebar-summary"${active ? ' data-active' : ''}>${Bun.escapeHTML(node.label)}</summary>
          <ul class="sidebar-sublist">${renderSidebarNodes(childLinks, current, true)}</ul>
        </details>
      </li>`
    })
    .join('')

  return items
}

function renderHeader(currentUrl: string, showMenu: boolean): string {
  const current = normalizeRoute(currentUrl)
  const tabs = NAV_SECTIONS.map((section) => {
    const prefix = normalizeRoute(section.href)
    const active =
      current === prefix ||
      current.startsWith(`${prefix}/`) ||
      (section.id === 'installation' &&
        (current === '/brand' || current === '/articles' || current.startsWith('/articles/')))
    return `<a class="nav-tab" href="${withBase(section.href, SITE.base)}"${active ? ' aria-current="page"' : ''}>${Bun.escapeHTML(section.label)}</a>`
  }).join('')

  return `<header class="site-header">
  <div class="header-inner">
    <div class="header-left">
      <a class="brand" href="${withBase('/', SITE.base)}" aria-label="${SITE.title} — Accueil">
        <img class="brand-logo" src="${withBase('/brand/pierre.svg', SITE.base)}" width="32" height="32" alt="" aria-hidden="true" />
      </a>
      <nav class="header-nav" aria-label="Sections">${tabs}</nav>
    </div>
    <div class="header-actions">
      <button type="button" class="search-trigger" data-search-open aria-label="Rechercher dans la documentation">
        ${ICON_SEARCH}
        <span class="search-trigger-label">Rechercher…</span>
        <kbd>⌘K</kbd>
      </button>
      <a class="icon-btn" href="${SITE.github}" target="_blank" rel="noopener" aria-label="GitHub">${ICON_GITHUB}</a>
      <button type="button" class="icon-btn" data-theme-toggle aria-label="Changer de thème">${ICON_SUN}${ICON_MOON}</button>
      ${showMenu ? `<button type="button" class="icon-btn menu-btn" data-menu-open aria-label="Ouvrir la navigation">${ICON_MENU}</button>` : ''}
    </div>
  </div>
  <nav class="mobile-tabs" aria-label="Sections">${tabs}</nav>
</header>`
}

const FOOTER_HTML = `<footer class="site-footer">
  <div class="footer-inner">
    <p>
      Un bailleur social peut utiliser PIERRE gratuitement pour son activité ; pour les autres cas d’usage, les conditions figurent dans la
      <a href="https://github.com/charnould/pierre/blob/master/LICENSE.md" target="_blank" rel="noopener">licence</a>.
      Core Data HLM, Core Intelligence HLM, les taxonomies de CARL et la documentation sont sous licence
      <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener">CC BY 4.0</a> ;
      le schéma déclaratif, OTTO et OTTO-bench sont sous licence Apache 2.0.
    </p>
    <p>
      Copyright © 2024-aujourd’hui ·
      <a href="mailto:charnould@pierre-ia.org">Charles-Henri Arnould</a> / BECKREL SAS et les contributeurs ·
      <a href="${withBase('/brand/', SITE.base)}">Identité visuelle</a>.
    </p>
  </div>
</footer>`

const SEARCH_DIALOG_HTML = `<dialog class="search-dialog" data-search-dialog aria-label="Rechercher dans la documentation">
  <div class="search-modal">
    <div class="search-input-row">
      ${ICON_SEARCH}
      <input type="search" data-search-input placeholder="Rechercher une page, une table, une commande…" autocomplete="off" spellcheck="false" />
      <kbd>ESC</kbd>
    </div>
    <ul class="search-results" data-search-results role="listbox"></ul>
    <p class="search-empty" data-search-empty hidden>Aucun résultat pour cette recherche.</p>
  </div>
</dialog>`

export type DocPageRenderInput = {
  page: PageMeta
  html: string
  headings: Heading[]
  hasMermaid: boolean
  sidebarTree: SidebarNode[]
  sectionLabel: string
  sidebarTitle?: string
  prev?: { label: string; href: string }
  next?: { label: string; href: string }
}

export function renderDocPage(input: DocPageRenderInput): string {
  const { page, html, headings, hasMermaid, sidebarTree, sectionLabel, sidebarTitle, prev, next } =
    input
  const current = normalizeRoute(page.url)
  const canonical = `${SITE.url}${withBase(page.url, SITE.base)}`
  const mdHref = withBase(page.markdownUrl, SITE.base)
  const editHref = SITE.editPattern.replace('{path}', page.relPath)
  const pageIcon = PAGE_ICONS[current]
  const headingHtml = pageIcon
    ? `<div class="page-title-row"><img class="page-mascot" src="${withBase(pageIcon, SITE.base)}" width="48" height="48" alt="" aria-hidden="true" /><h1>${Bun.escapeHTML(page.title)}</h1></div>`
    : `<h1>${Bun.escapeHTML(page.title)}</h1>`

  const sidebarHtml =
    sidebarTree.length > 0
      ? `<aside class="sidebar" data-sidebar aria-label="Navigation latérale">
          <div class="sidebar-sticky">
            <div class="sidebar-head">
              <a class="sidebar-home" href="${withBase('/', SITE.base)}" aria-label="Accueil">← Accueil</a>
              <span class="sidebar-section-name">${Bun.escapeHTML(sidebarTitle ?? sectionLabel)}</span>
            </div>
            <input type="search" class="sidebar-filter" data-sidebar-filter placeholder="Filtrer…" aria-label="Filtrer la navigation" />
            <nav aria-label="Documentation">
              <ul class="sidebar-list">${renderSidebarNodes(sidebarTree, current)}</ul>
            </nav>
          </div>
        </aside>`
      : ''

  const tocHtml =
    headings.length > 0
      ? `<aside class="toc" aria-label="Sur cette page">
          <div class="toc-sticky">
            <p class="toc-title">Sur cette page</p>
            <ul class="toc-list" data-toc>
              ${headings
                .map(
                  (h) =>
                    `<li class="toc-item toc-depth-${h.depth}"><a href="#${h.id}">${Bun.escapeHTML(h.text)}</a></li>`
                )
                .join('')}
            </ul>
          </div>
        </aside>`
      : ''

  const paginationHtml =
    prev || next
      ? `<nav class="pagination" aria-label="Pages précédente et suivante">
          ${prev ? `<a class="page-nav page-nav-prev" href="${withBase(prev.href, SITE.base)}"><span class="page-nav-dir">← Précédent</span><span class="page-nav-label">${Bun.escapeHTML(prev.label)}</span></a>` : '<span></span>'}
          ${next ? `<a class="page-nav page-nav-next" href="${withBase(next.href, SITE.base)}"><span class="page-nav-dir">Suivant →</span><span class="page-nav-label">${Bun.escapeHTML(next.label)}</span></a>` : '<span></span>'}
        </nav>`
      : ''

  return renderHtmlShell({
    title: `${page.title} · ${SITE.title}`,
    description: page.description,
    canonical,
    markdownHref: mdHref,
    currentUrl: page.url,
    showMenu: sidebarTree.length > 0,
    hasMermaid,
    body: `<div class="docs-shell">
      ${sidebarHtml}
      <main id="main-content" class="docs-main">
        <div class="page-header">
          <div class="page-header-top">
            <p class="page-eyebrow">${Bun.escapeHTML(sectionLabel)}</p>
            <div class="page-actions">
              <button type="button" class="action-btn" data-copy-page="${Bun.escapeHTML(mdHref)}">${ICON_COPY}<span data-copy-page-label>Copier la page</span></button>
              <a class="action-btn" href="${Bun.escapeHTML(mdHref)}" target="_blank" rel="noopener">${ICON_MD}<span>Markdown</span></a>
            </div>
          </div>
          ${headingHtml}
          ${page.description ? `<p class="page-description">${Bun.escapeHTML(page.description)}</p>` : ''}
        </div>
        ${page.bench ? renderModelBench(page.bench) : ''}
        <article class="prose">${html}</article>
        <div class="page-footer">
          <a class="edit-link" href="${Bun.escapeHTML(editHref)}" target="_blank" rel="noopener">Modifier cette page sur GitHub ↗</a>
        </div>
        ${paginationHtml}
      </main>
      ${tocHtml}
    </div>`
  })
}

export function renderHtmlShell(options: {
  title: string
  description: string
  canonical: string
  markdownHref?: string
  currentUrl: string
  showMenu: boolean
  hasMermaid?: boolean
  extraScripts?: string[]
  noindex?: boolean
  body: string
}): string {
  const base = SITE.base
  const scripts = [
    `<script type="module" src="${withBase('/assets/client.js', base)}"></script>`,
    ...(options.hasMermaid
      ? [`<script type="module" src="${withBase('/assets/mermaid.js', base)}"></script>`]
      : []),
    ...(options.extraScripts ?? []).map(
      (src) => `<script type="module" src="${withBase(src, base)}"></script>`
    )
  ].join('\n  ')

  return `<!doctype html>
<html lang="fr" data-base="${base}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${Bun.escapeHTML(options.title)}</title>
  <meta name="description" content="${Bun.escapeHTML(options.description)}" />
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff" />
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0b0d12" />
  ${options.noindex ? '<meta name="robots" content="noindex" />' : ''}
  <link rel="canonical" href="${Bun.escapeHTML(options.canonical)}" />
  ${options.markdownHref ? `<link rel="alternate" type="text/markdown" href="${Bun.escapeHTML(options.markdownHref)}" />` : ''}
  <link rel="icon" href="${withBase('/favicon.svg', base)}" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${Bun.escapeHTML(options.title)}" />
  <meta property="og:description" content="${Bun.escapeHTML(options.description)}" />
  <meta property="og:url" content="${Bun.escapeHTML(options.canonical)}" />
  <link rel="preload" href="${withBase('/assets/geist-latin.woff2', base)}" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="${withBase('/assets/merriweather-latin.woff2', base)}" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="${withBase('/assets/geist-mono-latin.woff2', base)}" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="${withBase('/assets/style.css', base)}" />
  ${THEME_INIT_SCRIPT}
</head>
<body>
  <a class="skip-link" href="#main-content">Aller au contenu</a>
  ${renderHeader(options.currentUrl, options.showMenu)}
  ${options.body}
  ${FOOTER_HTML}
  ${SEARCH_DIALOG_HTML}
  <div class="sidebar-backdrop" data-menu-close hidden></div>
  ${scripts}
</body>
</html>
`
}
