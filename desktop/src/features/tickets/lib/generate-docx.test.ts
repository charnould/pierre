import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { generateDocxFilename, generateDocxFromTemplate } from './generate-docx'

const TEMPLATE_PATH = join(
  import.meta.dir,
  '../../../../..',
  'docs',
  'public',
  'core-intelligence-hlm',
  'templates',
  'Global - docx - Courrier postal type.docx'
)

describe('generateDocxFilename', () => {
  it('retourne le format YYYY-MM-DD - Courrier sortant', () => {
    expect(generateDocxFilename()).toMatch(/^\d{4}-\d{2}-\d{2} - Courrier sortant$/)
  })
})

describe('generateDocxFromTemplate', () => {
  it('génère un fichier docx valide à partir du template', async () => {
    const buffer = readFileSync(TEMPLATE_PATH).buffer
    const result = await generateDocxFromTemplate(buffer, {
      SUBJECT: 'Objet test',
      BODY: 'Bonjour, voici le courrier.',
      ADRESSE: '20, rue des Pyramides',
      CODE_POSTAL: '21000',
      VILLE: 'Dijon'
    })
    expect(result).toBeInstanceOf(Uint8Array)
    expect(result.length).toBeGreaterThan(0)
    expect(result[0]).toBe(0x50)
    expect(result[1]).toBe(0x4b)

    const { default: pizZipCtor } = await import('pizzip')
    const xml = new pizZipCtor(result).file('word/document.xml')?.asText() ?? ''
    expect(xml).toContain('Objet test')
    expect(xml).toContain('Bonjour, voici le courrier.')
    expect(xml).toContain('20, rue des Pyramides')
    expect(xml).toContain('21000')
    expect(xml).toContain('Dijon')
    expect(xml.replace(/<[^>]*>/g, '')).not.toMatch(/\{\{[^{}]+}}/)
  })
})
