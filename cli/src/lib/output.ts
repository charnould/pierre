import { PIERRE_SPRITE } from '../../../shared/terminal-sprites.ts'
import {
  padDisplay,
  renderBanner,
  type StatusLevel,
  statusMark,
  truncateDisplay
} from '../../../shared/terminal-ui.ts'
import type { Context } from './system.ts'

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

export type StatusLine = {
  level: StatusLevel
  label: string
  value: string
  next?: string
  hint?: string
}

const COLUMN = 12

function renderLogo(ctx: Context): string {
  const { bold, dim, reset } = ctx.runtime.palette
  const banner = renderBanner({
    sprite: PIERRE_SPRITE,
    lines: [
      `${bold}PIERRE${reset}`,
      'Administration du serveur',
      '',
      `${dim}pierre-ia.org${reset}`
    ],
    terminal: { ...ctx.runtime.terminal, columns: ctx.runtime.columns }
  })
  return `\n${banner}\n`
}

function renderCommands(ctx: Context): string {
  const { bold, dim, reset } = ctx.runtime.palette
  return HELP.map(
    ([verb, text]) => `  ${bold}${padDisplay(verb, COLUMN)}${reset}${dim}${text}${reset}\n`
  ).join('')
}

export function renderStatus(ctx: Context, lines: StatusLine[]): string {
  const { dim, reset, yellow } = ctx.runtime.palette
  function plain(line: StatusLine) {
    return line.next ? `${line.value} → ${line.next}` : line.value
  }
  const room = Math.max(8, ctx.runtime.columns - (2 + COLUMN + 3))
  const width = Math.min(room, Math.max(8, ...lines.map((line) => Bun.stringWidth(plain(line)))))
  const rendered = lines.flatMap((line) => {
    const next = line.next ? ` → ${line.next}` : ''
    const nextLen = Bun.stringWidth(next)
    const valueRoom = Math.max(1, width - nextLen)
    const text = truncateDisplay(line.value, valueRoom)
    const gap = Math.max(0, width - Bun.stringWidth(text) - nextLen)
    const value = line.next
      ? `${text}${dim} → ${reset}${yellow}${line.next}${reset}${' '.repeat(gap)}`
      : `${text}${' '.repeat(gap)}`
    const mark = statusMark(ctx.runtime.palette, line.level)
    const row = `  ${dim}${padDisplay(line.label, COLUMN)}${reset}${value}  ${mark}\n`
    if (!line.hint) return [row]
    return [
      row,
      `  ${padDisplay('', COLUMN)}${dim}${truncateDisplay(line.hint, Math.max(8, ctx.runtime.columns - COLUMN - 2))}${reset}\n`
    ]
  })
  if (rendered.length === 0) {
    return [renderLogo(ctx), '\n', renderCommands(ctx), '\n'].join('')
  }
  return [renderLogo(ctx), '\n', ...rendered, '\n', renderCommands(ctx), '\n'].join('')
}
