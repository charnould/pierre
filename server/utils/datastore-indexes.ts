import { Database } from 'bun:sqlite'

import { DATASTORE_TABLES, type DatastoreTable } from '../../shared/core-data'

type IndexSpec = readonly [name: string, columns: readonly string[], expr: string]

// Primary keys are already indexed via inline PRIMARY KEY on Core Data tables.
const SECONDARY_INDEXES: Readonly<Record<DatastoreTable, readonly IndexSpec[]>> = {
  communes: [],
  patrimoine: [
    ['idx_patrimoine_id_bail_occupant', ['id_bail_occupant'], '"id_bail_occupant"'],
    ['idx_patrimoine_batiment', ['batiment'], '"batiment"'],
    ['idx_patrimoine_code_commune_insee', ['code_commune_insee'], '"code_commune_insee"']
  ],
  baux: [
    ['idx_baux_id_client', ['id_client'], '"id_client"'],
    ['idx_baux_id_lot_principal', ['id_lot_principal'], '"id_lot_principal"']
  ],
  ecritures_locataires: [
    [
      'idx_ecritures_locataires_bail_date',
      ['id_bail', 'exigible_le'],
      '"id_bail", "exigible_le" DESC'
    ]
  ],
  reclamations: [
    ['idx_reclamations_id_bail', ['id_bail'], '"id_bail"'],
    ['idx_reclamations_id_lot', ['id_lot'], '"id_lot"'],
    ['idx_reclamations_id_client_declarant', ['id_client_declarant'], '"id_client_declarant"']
  ],
  candidatures: [['idx_candidatures_id_lot', ['id_lot'], '"id_lot"']],
  prestations_travaux: [
    ['idx_prestations_travaux_id_commande', ['id_commande'], '"id_commande"'],
    ['idx_prestations_travaux_bail_lot', ['id_bail', 'id_lot'], '"id_bail", "id_lot"'],
    ['idx_prestations_travaux_id_lot', ['id_lot'], '"id_lot"'],
    ['idx_prestations_travaux_id_reclamation', ['id_reclamation'], '"id_reclamation"']
  ]
}

const CORE_TABLE_SET = new Set<string>(DATASTORE_TABLES)

function ensureTableIndexes(db: Database, table: DatastoreTable): void {
  const columns = new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
      .all()
      .map((row) => row.name)
  )
  if (columns.size === 0) return

  for (const [name, requiredCols, expr] of SECONDARY_INDEXES[table]) {
    if (requiredCols.every((col) => columns.has(col))) {
      db.run(`CREATE INDEX IF NOT EXISTS ${name} ON "${table}"(${expr})`)
    }
  }
}

/** Operational secondary indexes on Core Data HLM tables in `datastore.sqlite`. */
export function ensureDatastoreIndexes(db: Database, table?: string): void {
  if (table !== undefined) {
    if (!CORE_TABLE_SET.has(table)) return
    ensureTableIndexes(db, table as DatastoreTable)
    return
  }
  for (const name of DATASTORE_TABLES) {
    ensureTableIndexes(db, name)
  }
}
