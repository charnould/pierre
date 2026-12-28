import { describe, expect, it } from 'bun:test'

import * as XLSX from 'xlsx'

import {
  detectHeaderRowFromGrid,
  extractZipEntries,
  parseKnowledgeUpload,
  parseStoredSheetGrid,
  previewStoredSheetGrid,
  unmergeWorkbook
} from '../../../utils/knowledge/parse-upload'

function toBytes(book: XLSX.WorkBook): Uint8Array {
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))
}

function workbook(sheets: Array<[string, unknown[][]]>) {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return toBytes(book)
}

describe('parseKnowledgeUpload', () => {
  it('accepts a header-only sheet and ignores an empty one', () => {
    const sheets = unmergeWorkbook(
      workbook([
        ['Vide', []],
        ['Données', [['nom', 'valeur']]]
      ])
    )
    expect(sheets).toHaveLength(1)
    expect(parseStoredSheetGrid(sheets[0]!.serializedGrid, 1)).toMatchObject({
      name: 'Données',
      headerRow: 1,
      columns: ['nom', 'valeur'],
      rows: []
    })
  })

  it('automatically unmerges vertical and horizontal merges and drops pure spacer columns', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Titre global', null, null, null],
      ['Catégorie', 'Désignation', null, 'Qté'],
      ['Eau', 'Rouleau téflon', null, 2],
      [null, 'Rubalise', null, 5]
    ])
    sheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
      { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
      { s: { r: 2, c: 1 }, e: { r: 2, c: 2 } },
      { s: { r: 3, c: 1 }, e: { r: 3, c: 2 } }
    ]
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Garage')
    const unmerged = unmergeWorkbook(toBytes(book))[0]!
    expect(detectHeaderRowFromGrid(unmerged.grid)).toBe(2)

    expect(parseStoredSheetGrid(unmerged.serializedGrid, 2)).toMatchObject({
      name: 'Garage',
      headerRow: 2,
      columns: ['categorie', 'designation', 'qte'],
      rows: [
        { categorie: 'Eau', designation: 'Rouleau téflon', qte: 2 },
        { categorie: 'Eau', designation: 'Rubalise', qte: 5 }
      ]
    })
  })

  it('handles vertical header merges with exact spacer filtering', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Suivi des marchés'],
      ['Nom', 'Référent', null],
      [null, 'Secteur A', 'Secteur B'],
      ['Couverture', 'Alice', null]
    ])
    sheet['!merges'] = [
      { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
      { s: { r: 3, c: 1 }, e: { r: 3, c: 2 } }
    ]
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Marchés')
    const unmerged = unmergeWorkbook(toBytes(book))[0]!
    expect(parseStoredSheetGrid(unmerged.serializedGrid, 3)).toMatchObject({
      columns: ['nom', 'secteur_a', 'secteur_b'],
      rows: [{ nom: 'Couverture', secteur_a: 'Alice', secteur_b: 'Alice' }]
    })
  })

  it('preserves real 1-based Excel row numbers even when !ref starts below row 1', () => {
    const sheet: XLSX.WorkSheet = {
      '!ref': 'A3:B4',
      A3: { t: 's', v: 'Code' },
      B3: { t: 's', v: 'Taux' },
      A4: { t: 's', v: 'RES-1' },
      B4: { t: 'n', v: 0.25 }
    }
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Vacance')
    const unmerged = unmergeWorkbook(toBytes(book))[0]!

    const preview = previewStoredSheetGrid(unmerged.serializedGrid)
    expect(preview.totalRows).toBe(4)
    expect(preview.rows[2]?.rowNumber).toBe(3)
    expect(preview.rows[2]?.cells.map((cell) => cell.value)).toEqual(['Code', 'Taux'])

    const parsed = parseStoredSheetGrid(unmerged.serializedGrid, 3)
    expect(parsed.rows).toEqual([{ code: 'RES-1', taux: 0.25 }])
  })

  it('keeps headerHash stable when a banner above headerRow changes and changes when headers rename', () => {
    const v1 = unmergeWorkbook(
      workbook([
        ['Patrimoine', [['Extraction janvier 2026'], ['Code', 'Nom'], ['A1', 'Résidence A']]]
      ])
    )[0]!
    const v2 = unmergeWorkbook(
      workbook([
        [
          'Patrimoine',
          [
            ['Extraction février 2026'],
            ['Code', 'Nom'],
            ['A1', 'Résidence A'],
            ['A2', 'Résidence B']
          ]
        ]
      ])
    )[0]!
    const v3 = unmergeWorkbook(
      workbook([
        ['Patrimoine', [['Extraction mars 2026'], ['Code', 'Libellé'], ['A1', 'Résidence A']]]
      ])
    )[0]!

    const first = parseStoredSheetGrid(v1.grid, 2)
    const second = parseStoredSheetGrid(v2.grid, 2)
    const third = parseStoredSheetGrid(v3.grid, 2)
    expect(second.headerHash).toBe(first.headerHash)
    expect(second.contentHash).not.toBe(first.contentHash)
    expect(third.headerHash).not.toBe(first.headerHash)
  })

  it('rejects untitled columns with data, duplicate headers with column letters, and empty workbooks', () => {
    const holes = unmergeWorkbook(
      workbook([
        [
          'Trous',
          [
            ['nom', null],
            ['alpha', 'sans-titre']
          ]
        ]
      ])
    )[0]!
    expect(() => parseStoredSheetGrid(holes.grid, 1)).toThrow(
      expect.objectContaining({ code: 'invalid_spreadsheet_header' })
    )

    const dupes = unmergeWorkbook(workbook([['Doublons', [['Nom', 'nom']]]]))[0]!
    expect(() => parseStoredSheetGrid(dupes.grid, 1)).toThrow(
      expect.objectContaining({ code: 'duplicate_spreadsheet_header' })
    )

    expect(() => unmergeWorkbook(workbook([['Vide', [[]]]]))).toThrow(
      expect.objectContaining({ code: 'empty_workbook' })
    )
  })

  it('extracts a single-wrapper ZIP while ignoring __MACOSX entries', async () => {
    const zipBytes = await new Bun.Archive(
      {
        'export-2026/core.patrimoine.csv': 'id_lot\nL1\n',
        '__MACOSX/export-2026/._core.patrimoine.csv': 'junk'
      },
      { format: 'zip' }
    ).bytes()
    const entries = await extractZipEntries(zipBytes, 'export.zip')
    expect(entries.map((entry) => entry.name)).toEqual(['core.patrimoine.csv'])
  })

  it('rejects a corrupt docx file with invalid_file', async () => {
    await expect(
      parseKnowledgeUpload('docx', new TextEncoder().encode('not a zip'))
    ).rejects.toMatchObject({ code: 'invalid_file' })
  })
})
