import type { TerminalSprite } from './terminal-sprites.ts'

type ColorDepth = 'none' | 'ansi16' | 'ansi256' | 'truecolor'

export type TerminalCapabilities = {
  colorDepth: ColorDepth
  tty: boolean
  columns: number
}

export type TerminalPalette = {
  bold: string
  dim: string
  green: string
  yellow: string
  red: string
  cyan: string
  reset: string
}

export type StatusLevel = 'ok' | 'warn' | 'bad'

const MIN_SPRITE_COLUMNS = 56
const TRUECOLOR_PROGRAMS = new Set(['Ghostty', 'iTerm.app', 'WezTerm', 'vscode'])
const GRAPHEME_SEGMENTER = new Intl.Segmenter('fr', {
  granularity: 'grapheme'
})

export function detectTerminal(
  env: Record<string, string | undefined>,
  tty: boolean,
  columns: number
): TerminalCapabilities {
  const normalizedColumns = Number.isFinite(columns) && columns > 0 ? Math.floor(columns) : 80
  const term = env['TERM'] ?? ''
  const noColor = Boolean(env['NO_COLOR'])
  const forceColor = Boolean(env['FORCE_COLOR']) && env['FORCE_COLOR'] !== '0'

  if (noColor || term === 'dumb' || (!tty && !forceColor)) {
    return { colorDepth: 'none', tty, columns: normalizedColumns }
  }

  const colorTerm = (env['COLORTERM'] ?? '').toLowerCase()
  const termProgram = env['TERM_PROGRAM'] ?? ''
  if (
    colorTerm === 'truecolor' ||
    colorTerm === '24bit' ||
    Boolean(env['WT_SESSION']) ||
    TRUECOLOR_PROGRAMS.has(termProgram)
  ) {
    return { colorDepth: 'truecolor', tty, columns: normalizedColumns }
  }
  if (/256color/i.test(term) || termProgram === 'Apple_Terminal') {
    return { colorDepth: 'ansi256', tty, columns: normalizedColumns }
  }
  return { colorDepth: 'ansi16', tty, columns: normalizedColumns }
}

export function createPalette(enabled: boolean): TerminalPalette {
  return enabled
    ? {
        bold: '\u001b[1m',
        dim: '\u001b[2m',
        green: '\u001b[32m',
        yellow: '\u001b[33m',
        red: '\u001b[31m',
        cyan: '\u001b[36m',
        reset: '\u001b[0m'
      }
    : {
        bold: '',
        dim: '',
        green: '',
        yellow: '',
        red: '',
        cyan: '',
        reset: ''
      }
}

export function statusMark(palette: TerminalPalette, level: StatusLevel): string {
  if (level === 'ok') return `${palette.green}■${palette.reset}`
  if (level === 'warn') return `${palette.yellow}□${palette.reset}`
  return `${palette.red}■${palette.reset}`
}

function pixelAt(
  sprite: TerminalSprite,
  code: string
): readonly [number, number, number, number] | null {
  if (code === '.') return null
  const charCode = code.charCodeAt(0)
  const index = charCode >= 48 && charCode <= 57 ? charCode - 48 : charCode - 87
  return sprite.palette[index] ?? null
}

function colorCode(
  entry: readonly [number, number, number, number],
  mode: 'truecolor' | 'ansi256',
  background: boolean
): string {
  const prefix = background ? '48' : '38'
  if (mode === 'truecolor') {
    return `\u001b[${prefix};2;${entry[0]};${entry[1]};${entry[2]}m`
  }
  return `\u001b[${prefix};5;${entry[3]}m`
}

function renderSprite(sprite: TerminalSprite, mode: 'truecolor' | 'ansi256'): string[] {
  const rows: string[] = []
  for (let y = 0; y < sprite.rows.length; y += 2) {
    const topRow = sprite.rows[y] ?? ''
    const bottomRow = sprite.rows[y + 1] ?? ''
    let line = ''
    for (let x = 0; x < topRow.length; x++) {
      const top = pixelAt(sprite, topRow[x] ?? '.')
      const bottom = pixelAt(sprite, bottomRow[x] ?? '.')
      if (!top && !bottom) {
        line += ' '
      } else if (top && bottom && top === bottom) {
        line += `${colorCode(top, mode, false)}█\u001b[0m`
      } else if (top && bottom) {
        line += `${colorCode(top, mode, false)}${colorCode(bottom, mode, true)}▀\u001b[0m`
      } else if (top) {
        line += `${colorCode(top, mode, false)}▀\u001b[0m`
      } else if (bottom) {
        line += `${colorCode(bottom, mode, false)}▄\u001b[0m`
      }
    }
    rows.push(line)
  }
  return rows
}

export function renderBanner(options: {
  sprite: TerminalSprite
  lines: readonly string[]
  terminal: TerminalCapabilities
}): string {
  const { sprite, lines, terminal } = options
  if (
    (terminal.colorDepth === 'truecolor' || terminal.colorDepth === 'ansi256') &&
    terminal.columns >= MIN_SPRITE_COLUMNS
  ) {
    const spriteRows = renderSprite(sprite, terminal.colorDepth)
    const padTop = Math.max(0, Math.floor((spriteRows.length - lines.length) / 2))
    return spriteRows
      .map((spriteRow, index) => {
        const text = lines[index - padTop] ?? ''
        return text ? `  ${spriteRow}   ${text}` : `  ${spriteRow}`
      })
      .join('\n')
  }
  return lines
    .filter((line) => line.trim().length > 0)
    .map((line) => `  ${line}`)
    .join('\n')
}

export function padDisplay(text: string, width: number): string {
  const measured = Bun.stringWidth(text)
  return `${text}${' '.repeat(Math.max(0, width - measured))}`
}

export function truncateDisplay(text: string, width: number): string {
  if (Bun.stringWidth(text) <= width) return text
  if (width <= 1) return '…'
  let out = ''
  let used = 0
  for (const { segment } of GRAPHEME_SEGMENTER.segment(text)) {
    const segWidth = Bun.stringWidth(segment)
    if (used + segWidth > width - 1) break
    out += segment
    used += segWidth
  }
  return `${out}…`
}
