import type { PixelSprite } from './sprites.ts'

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
const XTERM_CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const
const GRAPHEME_SEGMENTER = new Intl.Segmenter('fr', {
  granularity: 'grapheme'
})

const XTERM_256_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = (() => {
  const entries: Array<readonly [number, number, number, number]> = []
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        entries.push([
          16 + 36 * r + 6 * g + b,
          XTERM_CUBE_LEVELS[r]!,
          XTERM_CUBE_LEVELS[g]!,
          XTERM_CUBE_LEVELS[b]!
        ])
      }
    }
  }
  for (let i = 0; i < 24; i++) {
    const gray = 8 + i * 10
    entries.push([232 + i, gray, gray, gray])
  }
  return entries
})()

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

function nearestAnsi256(r: number, g: number, b: number): number {
  let bestIndex = 16
  let bestDistance = Number.POSITIVE_INFINITY
  for (const [index, cr, cg, cb] of XTERM_256_PALETTE) {
    const dr = r - cr
    const dg = g - cg
    const db = b - cb
    const rMean = (r + cr) / 2
    const distance = (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = index
    }
  }
  return bestIndex
}

function hexToAnsi(hex: string, mode: 'truecolor' | 'ansi256', background: boolean): string {
  const prefix = background ? '48' : '38'
  const r = Number.parseInt(hex.slice(1, 3), 16)
  const g = Number.parseInt(hex.slice(3, 5), 16)
  const b = Number.parseInt(hex.slice(5, 7), 16)
  if (mode === 'truecolor') {
    return `\u001b[${prefix};2;${r};${g};${b}m`
  }
  return `\u001b[${prefix};5;${nearestAnsi256(r, g, b)}m`
}

function renderSprite(sprite: PixelSprite, mode: 'truecolor' | 'ansi256'): string[] {
  const fgByCode = new Map<string, string>()
  const bgByCode = new Map<string, string>()
  for (const [code, hex] of Object.entries(sprite.palette)) {
    fgByCode.set(code, hexToAnsi(hex, mode, false))
    bgByCode.set(code, hexToAnsi(hex, mode, true))
  }

  const rows: string[] = []
  for (let y = 0; y < sprite.rows.length; y += 2) {
    const topRow = sprite.rows[y] ?? ''
    const bottomRow = sprite.rows[y + 1] ?? ''
    let line = ''
    for (let x = 0; x < topRow.length; x++) {
      const topCode = topRow[x] ?? '.'
      const bottomCode = bottomRow[x] ?? '.'
      const top = topCode === '.' ? undefined : fgByCode.get(topCode)
      const bottomFg = bottomCode === '.' ? undefined : fgByCode.get(bottomCode)
      const bottomBg = bottomCode === '.' ? undefined : bgByCode.get(bottomCode)
      if (!top && !bottomFg) {
        line += ' '
      } else if (top && bottomFg && topCode === bottomCode) {
        line += `${top}█\u001b[0m`
      } else if (top && bottomBg) {
        line += `${top}${bottomBg}▀\u001b[0m`
      } else if (top) {
        line += `${top}▀\u001b[0m`
      } else if (bottomFg) {
        line += `${bottomFg}▄\u001b[0m`
      }
    }
    rows.push(line)
  }
  return rows
}

export function renderBanner(options: {
  sprite: PixelSprite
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
