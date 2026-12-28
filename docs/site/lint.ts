import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'

import { AUDIENCES, isAudience, parseFrontmatter } from './markdown'

const DOCS_ROOT = join(import.meta.dir, '../content')
const PUBLIC_ROOT = join(import.meta.dir, '../public')

const glob = new Bun.Glob('**/*.md')
const files = [...glob.scanSync({ cwd: DOCS_ROOT })].toSorted()

const validRoutes = new Set<string>(['/'])
for (const rel of files) {
  const withoutExt = rel.replace(/\.md$/, '')
  const route = withoutExt === 'index' ? '/' : `/${withoutExt.replace(/\/index$/, '')}`
  validRoutes.add(route)
}

/**
 * Langages de bloc qui désignent une commande ou un artefact exécutable. Une page écrite
 * pour un décideur ou pour un agent de terrain n’en contient pas : la forme vérifiable
 * d’une preuve vit un étage plus bas.
 */
const EXECUTABLE_LANGS = new Set([
  'bash',
  'sh',
  'shell',
  'powershell',
  'sql',
  'json',
  'yaml',
  'ts',
  'tsx',
  'typescript',
  'javascript'
])

/** Chemin de fichier ou chemin système cité en code en ligne. */
const PATH_LIKE =
  /^\/?[\w.@-]+(?:\/[\w.@-]+)*\.(?:ts|tsx|json|sql|sqlite|csv|md|key|env|gguf|onnx|zip|sh)$/

const RESTRICTED_AUDIENCES = new Set(['decideur', 'metier'])

const errors: string[] = []
function report(file: string, line: number, message: string) {
  errors.push(`${relative(join(import.meta.dir, '..'), file)}:${line}  ${message}`)
}

for (const rel of files) {
  const abs = join(DOCS_ROOT, rel)
  const raw = await Bun.file(abs).text()
  const { data, body, frontmatterLines, hasFrontmatter } = parseFrontmatter(raw)
  if (!hasFrontmatter) {
    report(abs, 1, 'frontmatter YAML manquant')
    continue
  }

  if (!data.title) report(abs, 1, 'champ frontmatter `title` requis')
  if (!data.description) report(abs, 1, 'champ frontmatter `description` requis')
  if (!isAudience(data.audience)) {
    report(abs, 1, `champ frontmatter \`audience\` requis (${AUDIENCES.join(' | ')})`)
  }
  const restricted = RESTRICTED_AUDIENCES.has(String(data.audience))

  const bodyLines = body.split('\n')
  let fence: string | null = null
  let prevHeadingDepth = 1
  const seenHeadings = new Set<string>()

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i] ?? ''
    const lineNo = frontmatterLines + i + 1

    const fenceMatch = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? ''
      if (fence === null) {
        fence = marker
        const lang = (fenceMatch[2] ?? '').trim().split(/\s+/)[0] ?? ''
        if (!lang) report(abs, lineNo, 'bloc de code sans langage déclaré')
        if (restricted && EXECUTABLE_LANGS.has(lang)) {
          report(
            abs,
            lineNo,
            `bloc \`${lang}\` interdit sur une page \`${data.audience}\` : déplacer la commande vers une page \`technique\` et la dire en français ici`
          )
        }
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        fence = null
      }
      continue
    }
    if (fence !== null) continue

    const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (headingMatch) {
      const depth = (headingMatch[1] ?? '').length
      const text = (headingMatch[2] ?? '').replace(/\s*\{#[^}]+\}\s*$/, '').trim()
      if (depth === 1) {
        report(abs, lineNo, 'H1 interdit dans le corps (le titre vient du frontmatter)')
      }
      if (depth > prevHeadingDepth + 1) {
        report(abs, lineNo, `saut de hiérarchie de titre (H${prevHeadingDepth} → H${depth})`)
      }
      const key = `${depth}:${text.toLowerCase()}`
      if (seenHeadings.has(key)) report(abs, lineNo, `titre en doublon : "${text}"`)
      seenHeadings.add(key)
      prevHeadingDepth = depth
    }

    if (restricted) {
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const code = (match[1] ?? '').trim()
        if (PATH_LIKE.test(code) || code.startsWith('/etc/')) {
          report(
            abs,
            lineNo,
            `chemin \`${code}\` interdit sur une page \`${data.audience}\` : nommer la fonction en français et lier la page \`technique\` qui le détaille`
          )
        }
      }
    }

    const withoutInlineCode = line.replace(/`[^`]*`/g, '')
    for (const match of withoutInlineCode.matchAll(/(!)?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const isImage = Boolean(match[1])
      const target = match[2] ?? ''
      if (/^(?:https?:|mailto:|#)/i.test(target)) continue
      const cleanPath = (target.split('#')[0] ?? '').split('?')[0] ?? ''
      if (!cleanPath.startsWith('/')) continue

      if (isImage) {
        if (!existsSync(join(PUBLIC_ROOT, decodeURIComponent(cleanPath)))) {
          report(abs, lineNo, `image introuvable : "${cleanPath}"`)
        }
      } else {
        const normalized = cleanPath.replace(/\/$/, '') || '/'
        const isPublicAsset = existsSync(join(PUBLIC_ROOT, decodeURIComponent(cleanPath)))
        if (!validRoutes.has(normalized) && !isPublicAsset) {
          report(abs, lineNo, `lien interne cassé : "${cleanPath}"`)
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'))
  console.error(`\n✗ ${errors.length} erreur(s) dans ${files.length} fichier(s) .md`)
  process.exit(1)
}

console.log(`✓ ${files.length} fichiers .md vérifiés (0 erreur)`)
