import type { DatastoreTableStatus } from '@/shared/types/datastore-tables'

export const COMPTES_TABLE = 'comptes'

/** True only when the tables report explicitly marks the ledger table as absent. */
export function isComptesMissing(tables: DatastoreTableStatus[] | null | undefined): boolean {
  return tables?.find((t) => t.name === COMPTES_TABLE)?.exists === false
}
