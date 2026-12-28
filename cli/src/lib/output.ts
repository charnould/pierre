import type { Context } from './system.ts'

const WORDMARK = [
  '  ██████╗ ██╗███████╗██████╗ ██████╗ ███████╗',
  '  ██╔══██╗██║██╔════╝██╔══██╗██╔══██╗██╔════╝',
  '  ██████╔╝██║█████╗  ██████╔╝██████╔╝█████╗',
  '  ██╔═══╝ ██║██╔══╝  ██╔══██╗██╔══██╗██╔══╝',
  '  ██║     ██║███████╗██║  ██║██║  ██║███████╗',
  '  ╚═╝     ╚═╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝'
]

const HELP: Array<[string, string]> = [
  ['install', 'Installe les services'],
  ['update', 'Met à jour les services'],
  ['restart', 'Redémarre les services'],
  ['backup', 'Sauvegarde la base de données'],
  ['restore', 'Restaure une sauvegarde de la base'],
  ['reset', 'Réinitialise tout ou partie de la base'],
  ['logs', 'Affiche les journaux'],
  ['env', 'Affiche le domaine et le dimensionnement'],
  ['rotate-key', 'Fait tourner la clé maître de chiffrement'],
  ['remove', 'Supprime les services et les données']
]

type StatusLevel = 'ok' | 'warn' | 'bad'

export type StatusLine = {
  level: StatusLevel
  label: string
  value: string
  next?: string
  hint?: string
}

const COLUMN = 12
const GRAPHEME_SEGMENTER = new Intl.Segmenter('fr', {
  granularity: 'grapheme'
})

function graphemes(text: string): string[] {
  return Array.from(GRAPHEME_SEGMENTER.segment(text), (entry) => entry.segment)
}

function pad(text: string, width: number): string {
  const measured = graphemes(text).length
  return `${text}${' '.repeat(Math.max(0, width - measured))}`
}

function truncate(text: string, width: number): string {
  const characters = graphemes(text)
  if (characters.length <= width) return text
  if (width <= 1) return '…'
  return `${characters.slice(0, width - 1).join('')}…`
}

function renderLogo(ctx: Context): string {
  const { bold, reset } = ctx.runtime.palette
  const mark = ctx.runtime.columns < 56 ? ['  PIERRE'] : WORDMARK
  return ['', ...mark.map((line) => `${bold}${line}${reset}`), ''].join('\n')
}

function renderCommands(ctx: Context): string {
  const { bold, dim, reset } = ctx.runtime.palette
  return HELP.map(
    ([verb, text]) => `  ${bold}${pad(verb, COLUMN)}${reset}${dim}${text}${reset}\n`
  ).join('')
}

export function renderStatus(ctx: Context, lines: StatusLine[]): string {
  const { dim, green, red, reset, yellow } = ctx.runtime.palette
  const mark = {
    ok: `${green}■${reset}`,
    warn: `${yellow}□${reset}`,
    bad: `${red}■${reset}`
  }
  function plain(line: StatusLine) {
    return line.next ? `${line.value} → ${line.next}` : line.value
  }
  const room = Math.max(8, ctx.runtime.columns - (2 + COLUMN + 3))
  const width = Math.min(room, Math.max(8, ...lines.map((line) => graphemes(plain(line)).length)))
  const rendered = lines.flatMap((line) => {
    const next = line.next ? ` → ${line.next}` : ''
    const nextLen = graphemes(next).length
    const valueRoom = Math.max(1, width - nextLen)
    const text = truncate(line.value, valueRoom)
    const gap = Math.max(0, width - graphemes(text).length - nextLen)
    const value = line.next
      ? `${text}${dim} → ${reset}${yellow}${line.next}${reset}${' '.repeat(gap)}`
      : `${text}${' '.repeat(gap)}`
    const row = `  ${dim}${pad(line.label, COLUMN)}${reset}${value}  ${mark[line.level]}\n`
    if (!line.hint) return [row]
    return [
      row,
      `  ${pad('', COLUMN)}${dim}${truncate(line.hint, Math.max(8, ctx.runtime.columns - COLUMN - 2))}${reset}\n`
    ]
  })
  return [renderLogo(ctx), '\n\n', ...rendered, '\n', renderCommands(ctx), '\n'].join('')
}
