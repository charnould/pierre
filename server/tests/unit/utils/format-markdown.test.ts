import { describe, expect, it } from 'bun:test'

import { formatMarkdown } from '../../../utils/format-markdown'

describe('formatMarkdown', () => {
  it('returns empty for blank or BOM-only input', async () => {
    expect(await formatMarkdown('')).toBe('')
    expect(await formatMarkdown('  \n\t\r\n  ')).toBe('')
    expect(await formatMarkdown('\uFEFF   \n')).toBe('')
  })

  it('formats markdown while preserving inline code, fences, and list continuations', async () => {
    const input = [
      '\uFEFF#   Titre',
      '',
      '',
      '-  item 1',
      '-   item 2',
      '',
      'Utiliser `a   b` ou `  `.',
      '',
      '- Pour un logement :  ',
      '  Suite indentée.',
      '',
      '```sql',
      'SELECT   1',
      '```',
      '',
      '```json',
      '{"a":1,"b":2}',
      '```'
    ].join('\r\n')

    expect(await formatMarkdown(input)).toBe(
      [
        '# Titre',
        '',
        '- item 1',
        '- item 2',
        '',
        'Utiliser `a   b` ou `  `.',
        '',
        '- Pour un logement :  ',
        '  Suite indentée.',
        '',
        '```sql',
        'SELECT   1',
        '```',
        '',
        '```json',
        '{"a":1,"b":2}',
        '```'
      ].join('\n') + '\n'
    )
  })

  it('preserves tilde fences and horizontal rules untouched', async () => {
    const input = [
      '~~~md',
      '#   Inside fence',
      '-   untouched',
      '~~~',
      '',
      '- - -',
      '',
      '---'
    ].join('\n')
    expect(await formatMarkdown(input)).toBe(`${input}\n`)
  })
})
