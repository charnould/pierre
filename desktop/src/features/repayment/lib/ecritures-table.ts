import type { DatastoreTableStatus } from '@/shared/types/datastore-tables'

export const ECRITURES_TABLE = 'ecritures_locataires'

/** True only when the tables report explicitly marks the ledger table as absent. */
export function isEcrituresMissing(tables: DatastoreTableStatus[] | null | undefined): boolean {
  return tables?.find((t) => t.name === ECRITURES_TABLE)?.exists === false
}
