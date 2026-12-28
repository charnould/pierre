// Parseur RFC 4180 streaming strict à tranches (virgule `,`, UTF-8 sans BOM) et sérialiseur Core Data HLM.

export type Row = Record<string, string>

export class CsvSyntaxError extends Error {
  readonly code: 'ERR_INVALID_UTF8' | 'ERR_CSV_SYNTAX'
  readonly line: number

  constructor(code: 'ERR_INVALID_UTF8' | 'ERR_CSV_SYNTAX', line: number, message: string) {
    super(message)
    this.code = code
    this.line = line
    this.name = 'CsvSyntaxError'
  }
}

export type ParsedCsvRecord = {
  fields: string[]
  line: number
  blank: boolean
}

export type CsvStreamMeta = {
  hasBom: boolean
  recordCount: number
}

const STATE_START = 0
const STATE_UNQUOTED = 1
const STATE_QUOTED = 2
const STATE_AFTER_QUOTE = 3

function isAsyncIterable(value: unknown): value is AsyncIterable<Uint8Array> {
  return typeof value === 'object' && value !== null && Symbol.asyncIterator in value
}

/** Parse un flux d’octets UTF-8 RFC 4180 ligne par ligne par tranches contiguës (sans concaténation char par char). */
export async function parseCsvStream(
  source: AsyncIterable<Uint8Array> | Uint8Array | string,
  onRecord: (record: ParsedCsvRecord) => void,
  delimiter = ','
): Promise<CsvStreamMeta> {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const delimCode = delimiter.charCodeAt(0)
  let firstChunk = true
  let hasBom = false
  let recordCount = 0

  let fields: string[] = []
  let field = ''
  let fieldQuoted = false
  let line = 1
  let recordLine = 1
  let lastWasCr = false
  let quotedLastWasCr = false
  let state = STATE_START

  const record: ParsedCsvRecord = { fields: [], line: 1, blank: false }

  function emitRecord() {
    fields.push(field)
    record.fields = fields
    record.line = recordLine
    record.blank = fields.length === 1 && fields[0] === '' && !fieldQuoted
    onRecord(record)
    recordCount++
    fields = []
    field = ''
    fieldQuoted = false
    state = STATE_START
  }

  function pushText(chunk: string) {
    const len = chunk.length
    if (len === 0) return
    let i = 0
    if (firstChunk) {
      firstChunk = false
      if (chunk.charCodeAt(0) === 0xfeff) {
        hasBom = true
        i = 1
      }
    }

    // Chemin rapide SIMD (indexOf + split natifs JSC) pour les blocs LF sans guillemets.
    if (
      state === STATE_START &&
      fields.length === 0 &&
      field.length === 0 &&
      !lastWasCr &&
      !chunk.includes('"') &&
      !chunk.includes('\r')
    ) {
      let pos = i
      while (pos < len) {
        const nl = chunk.indexOf('\n', pos)
        if (nl === -1) {
          i = pos
          break
        }
        if (nl === pos) {
          record.fields = ['']
          record.line = line
          record.blank = true
        } else {
          record.fields = chunk.slice(pos, nl).split(delimiter)
          record.line = line
          record.blank = false
        }
        onRecord(record)
        recordCount++
        line++
        recordLine = line
        pos = nl + 1
        if (pos >= len) return
      }
    }

    while (i < len) {
      if (state === STATE_QUOTED) {
        if (quotedLastWasCr) {
          quotedLastWasCr = false
          if (chunk.charCodeAt(i) === 10) {
            i++
            continue
          }
        }
        const segStart = i
        while (i < len) {
          const ch = chunk.charCodeAt(i)
          if (ch === 34 || ch === 10 || ch === 13) break
          i++
        }
        if (i > segStart) {
          const seg = chunk.slice(segStart, i)
          field = field.length === 0 ? seg : field + seg
        }
        if (i >= len) break
        const ch = chunk.charCodeAt(i)
        if (ch === 34) {
          state = STATE_AFTER_QUOTE
          i++
        } else if (ch === 13) {
          field += '\n'
          line++
          quotedLastWasCr = true
          i++
        } else {
          field += '\n'
          line++
          i++
        }
        continue
      }

      if (lastWasCr) {
        lastWasCr = false
        if (chunk.charCodeAt(i) === 10) {
          i++
          continue
        }
      }

      if (state === STATE_AFTER_QUOTE) {
        const ch = chunk.charCodeAt(i)
        if (ch === 34) {
          field += '"'
          state = STATE_QUOTED
          i++
          continue
        }
        if (ch === delimCode) {
          fields.push(field)
          field = ''
          fieldQuoted = false
          state = STATE_START
          i++
          continue
        }
        if (ch === 10 || ch === 13) {
          emitRecord()
          line++
          recordLine = line
          if (ch === 13) lastWasCr = true
          i++
          continue
        }
        throw new CsvSyntaxError(
          'ERR_CSV_SYNTAX',
          line,
          `Caractère inattendu après guillemet fermant (« ${chunk[i]} »).`
        )
      }

      // STATE_START ou STATE_UNQUOTED
      if (state === STATE_START) {
        const ch = chunk.charCodeAt(i)
        if (ch === 34) {
          state = STATE_QUOTED
          fieldQuoted = true
          i++
          continue
        }
        if (ch === delimCode) {
          fields.push('')
          i++
          continue
        }
        if (ch === 10 || ch === 13) {
          emitRecord()
          line++
          recordLine = line
          if (ch === 13) lastWasCr = true
          i++
          continue
        }
      }

      const segStart = i
      while (i < len) {
        const ch = chunk.charCodeAt(i)
        if (ch === delimCode || ch === 10 || ch === 13 || ch === 34) break
        i++
      }
      if (i > segStart) {
        const seg = chunk.slice(segStart, i)
        field = field.length === 0 ? seg : field + seg
        state = STATE_UNQUOTED
      }
      if (i >= len) break

      const ch = chunk.charCodeAt(i)
      if (ch === delimCode) {
        fields.push(field)
        field = ''
        fieldQuoted = false
        state = STATE_START
        i++
      } else if (ch === 10 || ch === 13) {
        emitRecord()
        line++
        recordLine = line
        if (ch === 13) lastWasCr = true
        i++
      } else {
        throw new CsvSyntaxError(
          'ERR_CSV_SYNTAX',
          line,
          'Guillemet non échappé à l’intérieur d’un champ non guillemeté.'
        )
      }
    }
  }

  function decodeBytes(bytes: Uint8Array, stream: boolean): string {
    try {
      return decoder.decode(bytes, { stream })
    } catch {
      throw new CsvSyntaxError('ERR_INVALID_UTF8', line, 'Encodage UTF-8 invalide.')
    }
  }

  if (typeof source === 'string') {
    pushText(source)
  } else if (source instanceof Uint8Array) {
    pushText(decodeBytes(source, false))
  } else if (isAsyncIterable(source)) {
    for await (const chunk of source) {
      pushText(decodeBytes(chunk, true))
    }
    pushText(decodeBytes(new Uint8Array(), false))
  }

  if (state === STATE_QUOTED) {
    throw new CsvSyntaxError('ERR_CSV_SYNTAX', recordLine, 'Champ guillemeté non refermé.')
  }
  if (fields.length > 0 || field !== '' || fieldQuoted) {
    emitRecord()
  }

  return { hasBom, recordCount }
}

export function csvField(value: string): string {
  return value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')
    ? `"${value.replaceAll('"', '""')}"`
    : value
}

/** Sérialise des lignes positionnelles en CSV RFC 4180 (virgule `,`, UTF-8 sans BOM, LF). */
export function toCsvTuples(
  columns: readonly string[],
  rows: readonly (readonly string[])[]
): string {
  const colCount = columns.length
  const lines: string[] = [columns.join(',')]
  for (const row of rows) {
    if (colCount === 0) {
      lines.push('')
      continue
    }
    let line = csvField(row[0] ?? '')
    for (let c = 1; c < colCount; c++) {
      line += `,${csvField(row[c] ?? '')}`
    }
    lines.push(line)
  }
  return `${lines.join('\n')}\n`
}

/** Sérialise des objets ligne en CSV RFC 4180 (virgule `,`, UTF-8 sans BOM, LF). */
export function toCsv(columns: readonly string[], rows: readonly Row[]): string {
  const [firstColumn, ...restColumns] = columns
  const lines: string[] = [columns.join(',')]
  for (const row of rows) {
    if (firstColumn === undefined) {
      lines.push('')
      continue
    }
    let line = csvField(row[firstColumn] ?? '')
    for (const column of restColumns) {
      line += `,${csvField(row[column] ?? '')}`
    }
    lines.push(line)
  }
  return `${lines.join('\n')}\n`
}

export async function parseCsvText(
  text: string
): Promise<{ header: string[]; rows: Row[]; hasBom: boolean }> {
  let header: string[] | null = null
  const rows: Row[] = []
  const meta = await parseCsvStream(text, (record) => {
    if (header === null) {
      header = record.fields
      return
    }
    if (record.blank) return
    const row: Row = {}
    for (const [i, column] of header.entries()) {
      row[column] = record.fields[i] ?? ''
    }
    rows.push(row)
  })
  return { header: header ?? [], rows, hasBom: meta.hasBom }
}
