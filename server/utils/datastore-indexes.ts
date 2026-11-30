import { Database } from 'bun:sqlite'

const table_exists = (db: Database, name: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      "SELECT COUNT(*) as n FROM sqlite_master WHERE type='table' AND name=?"
    )
    .get(name)!.n > 0

const column_exists = (db: Database, table: string, column: string): boolean =>
  db
    .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
    .all()
    .some((row) => row.name === column)

/** Indexes for ledger and ticket queries on mirrored Core Data HLM tables in `datastore.sqlite`. */
export const ensure_datastore_ledger_indexes = (db: Database): void => {
  if (table_exists(db, 'comptes')) {
    if (column_exists(db, 'comptes', 'id_client')) {
      db.run('CREATE INDEX IF NOT EXISTS idx_comptes_id_client ON "comptes"("id_client")')
    }
    if (column_exists(db, 'comptes', 'id_locataire')) {
      if (column_exists(db, 'comptes', 'date_exigibilite')) {
        db.run(
          'CREATE INDEX IF NOT EXISTS idx_comptes_locataire_date ON "comptes"("id_locataire", "date_exigibilite" DESC)'
        )
      } else {
        db.run('CREATE INDEX IF NOT EXISTS idx_comptes_id_locataire ON "comptes"("id_locataire")')
      }
    }
  }

  if (table_exists(db, 'baux')) {
    if (column_exists(db, 'baux', 'id_locataire')) {
      db.run('CREATE INDEX IF NOT EXISTS idx_baux_id_locataire ON "baux"("id_locataire")')
    }
    if (column_exists(db, 'baux', 'id_client')) {
      db.run('CREATE INDEX IF NOT EXISTS idx_baux_id_client ON "baux"("id_client")')
    }
    if (column_exists(db, 'baux', 'id_lot')) {
      db.run('CREATE INDEX IF NOT EXISTS idx_baux_id_lot ON "baux"("id_lot")')
    }
  }

  if (table_exists(db, 'patrimoine')) {
    if (column_exists(db, 'patrimoine', 'id_lot')) {
      db.run('CREATE INDEX IF NOT EXISTS idx_patrimoine_id_lot ON "patrimoine"("id_lot")')
    }
    if (column_exists(db, 'patrimoine', 'id_locataire')) {
      db.run(
        'CREATE INDEX IF NOT EXISTS idx_patrimoine_id_locataire ON "patrimoine"("id_locataire")'
      )
    }
    if (
      column_exists(db, 'patrimoine', 'id_lot') &&
      column_exists(db, 'patrimoine', 'adresse') &&
      column_exists(db, 'patrimoine', 'code_postal')
    ) {
      if (column_exists(db, 'patrimoine', 'code_insee')) {
        db.run(
          'CREATE INDEX IF NOT EXISTS idx_patrimoine_id_lot_text_addr ON "patrimoine"(CAST("id_lot" AS TEXT), "adresse", "code_postal", "code_insee")'
        )
      } else {
        db.run(
          'CREATE INDEX IF NOT EXISTS idx_patrimoine_id_lot_text_addr ON "patrimoine"(CAST("id_lot" AS TEXT), "adresse", "code_postal")'
        )
      }
    }
  }
}
