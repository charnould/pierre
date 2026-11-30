import { Database } from 'bun:sqlite'
import { join } from 'node:path'

import { type CsvRecord, CsvRecordParser } from '../../../shared/csv'
import { normalize_knowledge_name } from '../../../shared/knowledge'
import {
  type CommuneColumn,
  COMMUNES_COLUMNS,
  validateZipcodeRow,
  type ZipcodeColumn,
  ZIPCODES_COLUMNS
} from '../../../shared/zipcodes'
import { SERVER_ROOT } from '../paths'

/** Stable geographic reference table exposed in knowledge and datastore databases. */
export const COMMUNES_TABLE = 'communes'

export type ZipcodeRow = Record<ZipcodeColumn, string | null>
type CommuneRow = Record<CommuneColumn, string | null>

export const ZIPCODES_CSV_PATH = join(
  SERVER_ROOT,
  'knowledge',
  'Connaissances générales',
  'Géographie',
  'zipcodes.csv'
)

/**
 * Mother communes for Paris, Lyon and Marseille, synthesized from their first
 * arrondissement so Core Data HLM exports using either arrondissement or mother
 * INSEE codes resolve uniformly.
 */
const PLM_MOTHER_COMMUNES: ReadonlyArray<{
  code_insee: string
  nom_commune: string
  sample_arrondissement: string
}> = [
  { code_insee: '75056', nom_commune: 'Paris', sample_arrondissement: '75101' },
  { code_insee: '69123', nom_commune: 'Lyon', sample_arrondissement: '69381' },
  { code_insee: '13055', nom_commune: 'Marseille', sample_arrondissement: '13201' }
]

/** Exact identifier columns whose leading zeros or letters are significant. */
const KEEP_AS_TEXT_COLUMNS = new Set([
  'code_postal',
  'code_insee',
  'code_departement',
  'siren_prestataire',
  'numero_allocataire_caf',
  'numero_demande_sne'
])

export const is_keep_as_text_column = (column_key: string): boolean => {
  const normalized = normalize_knowledge_name(column_key)
  return (
    normalized.startsWith('id_') ||
    normalized.startsWith('ids_') ||
    KEEP_AS_TEXT_COLUMNS.has(normalized)
  )
}

export const is_code_postal_column = (column_key: string): boolean =>
  normalize_knowledge_name(column_key) === 'code_postal'

export const stringify_identifier = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  const identifier = String(value).trim()
  return identifier === '' ? null : identifier
}

/**
 * Converts an Excel postal-code cell to its canonical five-digit representation.
 * Only integers and digit-only strings are accepted.
 */
export const normalize_code_postal = (value: unknown): string | null => {
  if (value === null || value === undefined) return null

  const raw =
    typeof value === 'number'
      ? Number.isSafeInteger(value) && value >= 0
        ? String(value)
        : ''
      : typeof value === 'string'
        ? value.trim()
        : ''

  if (!/^\d{1,5}$/.test(raw)) return null
  return raw.padStart(5, '0')
}

const assert_header = ({ fields, line }: CsvRecord): void => {
  const header = [...fields]
  if (header[0]?.startsWith('\uFEFF')) header[0] = header[0].slice(1)
  if (
    header.length !== ZIPCODES_COLUMNS.length ||
    header.some((column, index) => column !== ZIPCODES_COLUMNS[index])
  ) {
    throw new Error(
      `zipcodes CSV line ${line}: header mismatch: got [${header.join(', ')}], expected [${ZIPCODES_COLUMNS.join(', ')}]`
    )
  }
}

const optional_cell = (value: string): string | null => (value === '' ? null : value)

const validate_record = (record: CsvRecord, seen: Set<string>): ZipcodeRow => {
  if (record.fields.length !== ZIPCODES_COLUMNS.length) {
    throw new Error(
      `zipcodes CSV line ${record.line}: expected ${ZIPCODES_COLUMNS.length} fields, got ${record.fields.length}`
    )
  }

  const [
    code_postal = '',
    code_insee = '',
    nom_commune = '',
    nom_epci = '',
    nom_departement = '',
    code_departement = '',
    nom_region = '',
    zonage_abc = '',
    zonage_123 = '',
    est_zone_tendue = '',
    est_frr_zrr = ''
  ] = record.fields

  const row = validateZipcodeRow(
    {
      code_postal,
      code_insee,
      nom_commune,
      nom_epci,
      nom_departement,
      code_departement,
      nom_region,
      zonage_abc,
      zonage_123,
      est_zone_tendue,
      est_frr_zrr
    },
    `zipcodes CSV line ${record.line}`
  )

  const key = `${row.code_postal}\0${row.code_insee}`
  if (seen.has(key)) {
    throw new Error(
      `zipcodes CSV line ${record.line}: duplicate code_postal/code_insee (${row.code_postal}, ${row.code_insee})`
    )
  }
  seen.add(key)

  return {
    ...row,
    nom_epci: optional_cell(row.nom_epci),
    zonage_abc: optional_cell(row.zonage_abc),
    zonage_123: optional_cell(row.zonage_123),
    est_zone_tendue: optional_cell(row.est_zone_tendue),
    est_frr_zrr: optional_cell(row.est_frr_zrr)
  }
}

const validated_rows = function* (records: Iterable<CsvRecord>): Generator<ZipcodeRow> {
  const iterator = records[Symbol.iterator]()
  const header = iterator.next()
  if (header.done) throw new Error('zipcodes CSV is empty')
  assert_header(header.value)
  const seen = new Set<string>()
  for (let item = iterator.next(); !item.done; item = iterator.next()) {
    yield validate_record(item.value, seen)
  }
}

/** Synchronous parser used by focused validation tests. Production imports stream the file. */
export const parse_zipcodes_csv = (text: string): ZipcodeRow[] => {
  const parser = new CsvRecordParser()
  const records = [...parser.push(text), ...parser.finish()]
  return [...validated_rows(records)]
}

const create_staging_table = (db: Database, table: string): void => {
  db.run(`DROP TABLE IF EXISTS "${table}"`)
  db.run(
    `CREATE TABLE "${table}" (
      code_insee TEXT PRIMARY KEY NOT NULL,
      nom_commune TEXT NOT NULL,
      nom_epci TEXT,
      code_departement TEXT NOT NULL,
      nom_departement TEXT NOT NULL,
      nom_region TEXT NOT NULL,
      zonage_abc TEXT,
      zonage_123 TEXT,
      est_zone_tendue TEXT,
      est_frr_zrr TEXT
    )`
  )
}

const import_queues = new WeakMap<Database, Promise<void>>()

/**
 * Atomically replaces the `communes` reference table (keyed by `code_insee`) from the
 * versioned CSV, deduplicating multi-postal-code communes and synthesizing PLM mother
 * communes (`75056`, `69123`, `13055`).
 */
const import_communes_table_unqueued = async (
  db: Database,
  source_path = ZIPCODES_CSV_PATH
): Promise<number> => {
  const staging = `${COMMUNES_TABLE}__import_${Bun.randomUUIDv7().replaceAll('-', '')}`
  create_staging_table(db, staging)
  const insert = db.prepare(
    `INSERT INTO "${staging}" (${COMMUNES_COLUMNS.map((column) => `"${column}"`).join(', ')})
     VALUES (${COMMUNES_COLUMNS.map(() => '?').join(', ')})`
  )
  const parser = new CsvRecordParser()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const seenPairs = new Set<string>()
  const seenInsee = new Set<string>()
  const plmSamples = new Map<string, CommuneRow>()
  const pending_rows: CommuneRow[] = []
  let header_seen = false
  let count = 0

  const flush = db.transaction(() => {
    for (const row of pending_rows) {
      insert.run(...COMMUNES_COLUMNS.map((column) => row[column]))
    }
    pending_rows.length = 0
  })

  const consume = (records: CsvRecord[]): void => {
    for (const record of records) {
      if (!header_seen) {
        assert_header(record)
        header_seen = true
        continue
      }
      const row = validate_record(record, seenPairs)
      const codeInsee = row.code_insee!
      if (seenInsee.has(codeInsee)) continue
      seenInsee.add(codeInsee)
      const commune: CommuneRow = {
        code_insee: codeInsee,
        nom_commune: row.nom_commune,
        nom_epci: row.nom_epci,
        code_departement: row.code_departement,
        nom_departement: row.nom_departement,
        nom_region: row.nom_region,
        zonage_abc: row.zonage_abc,
        zonage_123: row.zonage_123,
        est_zone_tendue: row.est_zone_tendue,
        est_frr_zrr: row.est_frr_zrr
      }
      if (PLM_MOTHER_COMMUNES.some((plm) => plm.sample_arrondissement === codeInsee)) {
        plmSamples.set(codeInsee, commune)
      }
      pending_rows.push(commune)
      count++
      if (pending_rows.length === 1000) flush.immediate()
    }
  }

  try {
    const reader = Bun.file(source_path).stream().getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      consume(parser.push(decoder.decode(value, { stream: true })))
    }
    consume(parser.push(decoder.decode()))
    consume(parser.finish())
    if (!header_seen) throw new Error('zipcodes CSV is empty')
    if (count === 0) throw new Error('zipcodes CSV has no data rows')

    for (const plm of PLM_MOTHER_COMMUNES) {
      if (seenInsee.has(plm.code_insee)) continue
      const sample = plmSamples.get(plm.sample_arrondissement)
      if (!sample) continue
      seenInsee.add(plm.code_insee)
      pending_rows.push({
        ...sample,
        code_insee: plm.code_insee,
        nom_commune: plm.nom_commune
      })
      count++
    }
    if (pending_rows.length > 0) flush.immediate()

    db.transaction(() => {
      db.run(`DROP TABLE IF EXISTS "${COMMUNES_TABLE}"`)
      db.run(`ALTER TABLE "${staging}" RENAME TO "${COMMUNES_TABLE}"`)
    }).immediate()
  } catch (error) {
    db.transaction(() => {
      db.run(`DROP TABLE IF EXISTS "${staging}"`)
    }).immediate()
    throw error
  }

  return count
}

export const import_communes_table = (
  db: Database,
  source_path = ZIPCODES_CSV_PATH
): Promise<number> => {
  const previous = import_queues.get(db) ?? Promise.resolve()
  const current = previous
    .catch(() => {})
    .then(() => import_communes_table_unqueued(db, source_path))
  const settled = current.then(
    () => {},
    () => {}
  )
  import_queues.set(db, settled)
  return current
}
