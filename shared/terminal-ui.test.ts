import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import {
  BRAND_SPRITES,
  OTTO_SPRITE,
  PIERRE_SPRITE,
  renderSpriteSvg,
  validateSprite
} from './sprites.ts'
import {
  createPalette,
  detectTerminal,
  padDisplay,
  renderBanner,
  statusMark,
  truncateDisplay
} from './terminal-ui.ts'

describe('terminal capabilities detection', () => {
  it('detects none, ansi16, ansi256, and truecolor accurately', () => {
    expect(detectTerminal({}, false, 80)).toEqual({ colorDepth: 'none', tty: false, columns: 80 })
    expect(detectTerminal({ NO_COLOR: '1', COLORTERM: 'truecolor' }, true, 120)).toEqual({
      colorDepth: 'none',
      tty: true,
      columns: 120
    })
    expect(detectTerminal({ TERM: 'dumb', COLORTERM: 'truecolor' }, true, 80).colorDepth).toBe(
      'none'
    )
    expect(detectTerminal({ FORCE_COLOR: '1', COLORTERM: 'truecolor' }, false, 80).colorDepth).toBe(
      'truecolor'
    )
    expect(detectTerminal({ FORCE_COLOR: '0', COLORTERM: 'truecolor' }, false, 80).colorDepth).toBe(
      'none'
    )
    expect(detectTerminal({ COLORTERM: '24bit' }, true, 80).colorDepth).toBe('truecolor')
    expect(detectTerminal({ WT_SESSION: '1' }, true, 80).colorDepth).toBe('truecolor')
    expect(detectTerminal({ TERM_PROGRAM: 'Ghostty' }, true, 80).colorDepth).toBe('truecolor')
    expect(detectTerminal({ TERM: 'xterm-256color' }, true, 80).colorDepth).toBe('ansi256')
    expect(detectTerminal({ TERM_PROGRAM: 'Apple_Terminal' }, true, 80).colorDepth).toBe('ansi256')
    expect(detectTerminal({}, true, 80).colorDepth).toBe('ansi16')
    expect(detectTerminal({}, true, Number.NaN).columns).toBe(80)
  })
})

describe('brand sprites and terminal banner rendering', () => {
  it('validates all brand sprites and keeps emitted SVGs synchronized', async () => {
    const repoRoot = join(import.meta.dir, '..')
    for (const [name, sprite] of Object.entries(BRAND_SPRITES)) {
      expect(() => validateSprite(name, sprite)).not.toThrow()
      const expectedSvg = renderSpriteSvg(sprite)
      const docsSvg = await Bun.file(
        join(repoRoot, 'docs', 'public', 'brand', `${name}.svg`)
      ).text()
      expect(docsSvg).toBe(expectedSvg)
    }

    const pierreSvg = renderSpriteSvg(PIERRE_SPRITE)
    for (const relPath of [
      join('desktop', 'src', 'assets', 'icons', 'icon.svg'),
      join('server', 'assets', 'icons', 'icon.svg'),
      join('docs', 'public', 'favicon.svg')
    ]) {
      expect(await Bun.file(join(repoRoot, relPath)).text()).toBe(pierreSvg)
    }
  })

  it('renders 8 half-block lines in truecolor and ansi256', () => {
    const trueBanner = renderBanner({
      sprite: PIERRE_SPRITE,
      lines: ['PIERRE', 'Administration du serveur', '', 'pierre-ia.org'],
      terminal: { colorDepth: 'truecolor', tty: true, columns: 80 }
    })
    const trueLines = trueBanner.split('\n')
    expect(trueLines).toHaveLength(8)
    expect(trueBanner).toContain('\u001b[38;2;')
    expect(trueBanner).toContain('▀')
    expect(trueLines[2]).toContain('PIERRE')
    expect(trueLines[5]).toContain('pierre-ia.org')

    const ansi256Banner = renderBanner({
      sprite: OTTO_SPRITE,
      lines: ['PIERRE', 'OTTO', 'ETL', 'Core Data HLM'],
      terminal: { colorDepth: 'ansi256', tty: true, columns: 80 }
    })
    expect(ansi256Banner.split('\n')).toHaveLength(8)
    expect(ansi256Banner).toContain('\u001b[38;5;')
    expect(ansi256Banner).not.toContain('\u001b[38;2;')
  })

  it('drops the sprite and blank spacer lines when colorless, ansi16, or narrow', () => {
    const plain = renderBanner({
      sprite: PIERRE_SPRITE,
      lines: ['PIERRE', 'Administration du serveur', '', 'pierre-ia.org'],
      terminal: { colorDepth: 'none', tty: false, columns: 80 }
    })
    expect(plain).toBe('  PIERRE\n  Administration du serveur\n  pierre-ia.org')
    expect(plain).not.toContain('\u001b[')

    const narrow = renderBanner({
      sprite: OTTO_SPRITE,
      lines: ['PIERRE', 'OTTO', 'ETL', 'Core Data HLM'],
      terminal: { colorDepth: 'truecolor', tty: true, columns: 48 }
    })
    expect(narrow).toBe('  PIERRE\n  OTTO\n  ETL\n  Core Data HLM')
  })
})

describe('palette, marks, and display width helpers', () => {
  it('renders semantic cubic marks and respects disabled color', () => {
    const colored = createPalette(true)
    expect(statusMark(colored, 'ok')).toBe('\u001b[32m■\u001b[0m')
    expect(statusMark(colored, 'warn')).toBe('\u001b[33m□\u001b[0m')
    expect(statusMark(colored, 'bad')).toBe('\u001b[31m■\u001b[0m')

    const plain = createPalette(false)
    expect(statusMark(plain, 'ok')).toBe('■')
    expect(statusMark(plain, 'warn')).toBe('□')
    expect(statusMark(plain, 'bad')).toBe('■')
  })

  it('pads and truncates by terminal display width', () => {
    expect(padDisplay('audit', 8)).toBe('audit   ')
    expect(padDisplay('rotate-key', 6)).toBe('rotate-key')
    expect(truncateDisplay('https://exemple.org', 10)).toBe('https://e…')
    expect(truncateDisplay('court', 10)).toBe('court')
    expect(truncateDisplay('abc', 1)).toBe('…')
  })
})
