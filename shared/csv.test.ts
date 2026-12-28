import { describe, expect, it } from 'bun:test'

import {
  csvField,
  CsvSyntaxError,
  parseCsvStream,
  parseCsvText,
  type ParsedCsvRecord,
  toCsv,
  toCsvTuples
} from './csv'

function chunkedStream(bytes: Uint8Array, chunkSize: number): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < bytes.byteLength; i += chunkSize) {
        yield bytes.subarray(i, Math.min(bytes.byteLength, i + chunkSize))
      }
    }
  }
}

async function collectRecords(
  source: AsyncIterable<Uint8Array> | Uint8Array | string,
  delimiter = ','
) {
  const records: Array<{ fields: string[]; line: number; blank: boolean }> = []
  const meta = await parseCsvStream(
    source,
    (record: ParsedCsvRecord) => {
      records.push({
        fields: [...record.fields],
        line: record.line,
        blank: record.blank
      })
    },
    delimiter
  )
  return { meta, records }
}

describe('csv : parseur RFC 4180 streaming strict', () => {
  it('parse guillemets, virgules, guillemets échappés, sauts de ligne CRLF imbriqués et champs vides', async () => {
    const raw =
      'id,nom,note\r\n' +
      '1,"DUPONT, Jean","Ligne 1\r\nLigne ""2"""\r\n' +
      '2,"",\r\n' +
      '3,simple,sans-eol'

    const { meta, records } = await collectRecords(raw)
    expect(meta).toEqual({ hasBom: false, recordCount: 4 })
    expect(records).toEqual([
      { fields: ['id', 'nom', 'note'], line: 1, blank: false },
      {
        fields: ['1', 'DUPONT, Jean', 'Ligne 1\nLigne "2"'],
        line: 2,
        blank: false
      },
      { fields: ['2', '', ''], line: 4, blank: false },
      { fields: ['3', 'simple', 'sans-eol'], line: 5, blank: false }
    ])
  })

  it('distingue une ligne blanche réelle d’un champ vide guillemeté ("")', async () => {
    const raw = 'a\n\n""\nval\n'
    const { records } = await collectRecords(raw)
    expect(records).toEqual([
      { fields: ['a'], line: 1, blank: false },
      { fields: [''], line: 2, blank: true },
      { fields: [''], line: 3, blank: false },
      { fields: ['val'], line: 4, blank: false }
    ])
  })

  it('reste identique sur découpage de flux arbitraire (1 octet, frontières UTF-8, BOM, CRLF, "")', async () => {
    const encoder = new TextEncoder()
    const payload = '\uFEFFa,b,c\r\n1,"Épinal — ""cœur""\r\nCôte-d’Or",450.50\r\n2,plain,end\n'
    const bytes = encoder.encode(payload)

    const ref = await collectRecords(bytes)
    expect(ref.meta.hasBom).toBe(true)
    expect(ref.records[0]?.fields).toEqual(['a', 'b', 'c'])
    expect(ref.records[1]?.fields).toEqual(['1', 'Épinal — "cœur"\nCôte-d’Or', '450.50'])

    for (const chunkSize of [1, 2, 3, 5, 7, 13]) {
      const streamed = await collectRecords(chunkedStream(bytes, chunkSize))
      expect(streamed).toEqual(ref)
    }
  })

  it('prend en charge le délimiteur point-virgule (;)', async () => {
    const { records } = await collectRecords('a;b;c\n1;"x;y";3\n', ';')
    expect(records.map((r) => r.fields)).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x;y', '3']
    ])
  })

  it('lève ERR_INVALID_UTF8 et ERR_CSV_SYNTAX avec le numéro de ligne exact', async () => {
    const badUtf8 = new Uint8Array([0x61, 0x2c, 0x62, 0x0a, 0xff, 0xfe])
    await expect(collectRecords(badUtf8)).rejects.toMatchObject({
      name: 'CsvSyntaxError',
      code: 'ERR_INVALID_UTF8',
      line: 1
    } satisfies Partial<CsvSyntaxError>)
    await expect(collectRecords(chunkedStream(badUtf8, 4))).rejects.toMatchObject({
      name: 'CsvSyntaxError',
      code: 'ERR_INVALID_UTF8',
      line: 2
    } satisfies Partial<CsvSyntaxError>)

    await expect(collectRecords('a,b\n1,"non ferme\n')).rejects.toMatchObject({
      code: 'ERR_CSV_SYNTAX',
      line: 2
    })

    await expect(collectRecords('a,b\n1,ab"cd\n')).rejects.toMatchObject({
      code: 'ERR_CSV_SYNTAX',
      line: 2
    })

    await expect(collectRecords('a,b\n1,"ok"x\n')).rejects.toMatchObject({
      code: 'ERR_CSV_SYNTAX',
      line: 2
    })
  })
})

describe('csv : sérialisation RFC 4180 et roundtrip', () => {
  it('protège virgules, guillemets, LF et CR et réalise un roundtrip exact via toCsv / toCsvTuples', async () => {
    expect(csvField('simple')).toBe('simple')
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('a"b')).toBe('"a""b"')
    expect(csvField('a\nb')).toBe('"a\nb"')
    expect(csvField('a\rb')).toBe('"a\rb"')

    const cols = ['id', 'label', 'note']
    const rows = [
      { id: '01', label: 'Simple', note: '' },
      { id: '02', label: 'Avec, virgule', note: 'Ligne 1\n"citation"' }
    ]
    const csv = toCsv(cols, rows)
    const csvFromTuples = toCsvTuples(
      cols,
      rows.map((r) => [r.id, r.label, r.note])
    )
    expect(csvFromTuples).toBe(csv)

    const parsed = await parseCsvText(csv)
    expect(parsed.hasBom).toBe(false)
    expect(parsed.header).toEqual(cols)
    expect(parsed.rows).toEqual(rows)
  })
})
