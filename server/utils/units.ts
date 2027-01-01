import type { Database } from 'bun:sqlite'

import { toCanonicalToken } from '../../shared/core-data'
import {
  UNIT_FACET_IDS,
  UNIT_FACETS,
  UNIT_SEARCH_LIMIT,
  type UnitFacet,
  type UnitOccupation,
  type UnitRow,
  type UnitSearchResult
} from '../../shared/units'
import { readDatastore } from './datastore-db'
import { findKnowledgeSourceByOriginalNameInDb } from './knowledge/knowledge-sources'
import { datastorePaths } from './paths'
import { currentCivilDate } from './relocation/change-policy'
import { timezone } from './setup-store'

type SqlRow = Record<string, string | number | null>
type UnitEntry = { row: UnitRow; text: Record<UnitFacet, string> }

const SOURCES = ['core.patrimoine.csv', 'core.baux.csv', 'core.communes.csv']

const READY_SQL = `
  SELECT (SELECT count(*) FROM sqlite_schema WHERE name IN ('patrimoine', 'baux', 'communes')) = 3
     AND EXISTS (SELECT 1 FROM pragma_table_info('patrimoine') WHERE name = 'id_bail_occupant')
      AS ready`

// p.* et b.* : une colonne Core Data optionnelle non livrée est simplement absente de la ligne.
const INDEX_SQL = `
  SELECT p.*, b.*, c.nom_commune
  FROM baux b
  LEFT JOIN patrimoine p ON p.id_lot = b.id_lot_principal
  LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee
  UNION ALL
  SELECT p.*, b.*, c.nom_commune
  FROM patrimoine p
  LEFT JOIN baux b ON FALSE
  LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee
  WHERE p.id_bail_occupant IS NULL`

const OCCUPATION_ORDER: UnitOccupation[] = ['client', 'futur-client', 'vacant', 'ex-client']

// Numéro complet ou en cours de frappe : « 06 12 3 », « +33 6 12 »
const PHONE = /(?<!\S)(?:(?:\+|00)33[\s.-]?|0)[1-9](?:[\s.-]?\d){0,8}(?!\S)/g

const index: { key: string; entries: UnitEntry[] } = { key: '', entries: [] }

function occupationOf(row: SqlRow, today: string): UnitOccupation {
  if (!row['id_bail']) return 'vacant'
  if (row['id_bail'] === row['id_bail_occupant']) return 'client'
  return String(row['debut_bail_le']) > today ? 'futur-client' : 'ex-client'
}

function facetText(facet: UnitFacet, row: SqlRow): string {
  const raw = UNIT_FACETS[facet].columns.map((column) => row[column] ?? '').join(' ')
  const text =
    facet === 'telephone' ? raw.replace(/\+(?:33|262|590|594|596)(\d{9})\b/g, '$& 0$1') : raw
  return `_${toCanonicalToken(text)}_`
}

function buildEntries(db: Database, today: string): UnitEntry[] {
  if (!db.query<{ ready: number }, []>(READY_SQL).get()?.ready) return []
  const columns = UNIT_FACET_IDS.flatMap((facet) => [...UNIT_FACETS[facet].columns])
  return db
    .query<SqlRow, []>(INDEX_SQL)
    .all()
    .filter((raw) => raw['id_bail'] || raw['statut_patrimonial'] !== 'sorti_du_patrimoine')
    .map((raw) => {
      const source = { ...raw, id_lot: raw['id_lot'] ?? raw['id_lot_principal'] } as SqlRow
      const row = Object.fromEntries(columns.map((column) => [column, source[column] ?? null]))
      const text = Object.fromEntries(
        UNIT_FACET_IDS.map((facet) => [facet, facetText(facet, source)])
      )
      return {
        row: { ...row, occupation: occupationOf(raw, today) } as UnitRow,
        text: text as UnitEntry['text'],
        start: String(raw['debut_bail_le'] ?? '')
      }
    })
    .toSorted(
      (a, b) =>
        OCCUPATION_ORDER.indexOf(a.row.occupation!) - OCCUPATION_ORDER.indexOf(b.row.occupation!) ||
        (a.start < b.start ? 1 : a.start > b.start ? -1 : 0)
    )
}

function loadEntries(): UnitEntry[] {
  const { db } = readDatastore()
  const today = currentCivilDate(timezone())
  const hashes = SOURCES.map((name) => findKnowledgeSourceByOriginalNameInDb(db, name)?.contentHash)
  const key = [datastorePaths().database, today, ...hashes].join('|')
  if (index.key !== key) {
    index.entries = buildEntries(db, today)
    index.key = key
  }
  return index.entries
}

function toWords(text: string): string[] {
  return text.split(/\s+/).map(toCanonicalToken).filter(Boolean)
}

export function searchUnits(input: {
  query: string
  search: readonly UnitFacet[]
  display: readonly UnitFacet[]
  currentOnly: boolean
}): UnitSearchResult {
  const { query, search, display, currentOnly } = input
  const phones = query.replace(
    PHONE,
    (phone) => ` ${phone.replace(/^(?:\+|00)33/, '0').replace(/\D/g, '')} `
  )
  // Deux lectures : « 0123.01 » peut être un identifiant ou un téléphone.
  const readings = [...new Set([query, phones])].map(toWords).filter((words) => words.length > 0)
  if (readings.length === 0) return { units: [], total: 0 }

  function match(entries: UnitEntry[], lastSuffix: '_' | ''): UnitEntry[] {
    const needles = readings.map((words) =>
      words.map((word, i) => `_${word}${i < words.length - 1 ? '_' : lastSuffix}`)
    )
    return entries.filter(({ text }) =>
      needles.some((words) =>
        words.every((word) => search.some((facet) => text[facet].includes(word)))
      )
    )
  }
  const entries = loadEntries().filter(
    ({ row }) => !currentOnly || row.occupation === 'client' || row.occupation === 'vacant'
  )
  // Un mot entier est aussi un début de mot : une seule lecture complète de l’index suffit.
  const started = match(entries, '')
  const exact = match(started, '_')
  const found = exact.length > 0 ? exact : started
  if (found.length > UNIT_SEARCH_LIMIT) return { units: [], total: found.length }

  const columns = display.flatMap((facet) => [...UNIT_FACETS[facet].columns])
  const units = found.map(({ row }) => ({
    id_lot: row.id_lot,
    ...Object.fromEntries(columns.map((column) => [column, row[column] ?? null])),
    ...(display.includes('nom') ? { occupation: row.occupation } : {})
  }))
  return { units, total: units.length }
}
