import { z } from 'zod'

import { CONTACTS_TABLE } from '../contacts'

export const CORE_ECRITURES_COLUMNS = [
  'id_bail',
  'variation_dette_ttc_en_euros',
  'exigible_le'
] as const

export const ECRITURES_TABLE = 'ecritures_locataires'
export const LEASE_BALANCES_TABLE = 'lease_balances'
export const BAUX_TABLE = 'baux'
export const PATRIMOINE_TABLE = 'patrimoine'
export const COMMUNES_TABLE = 'communes'
export { CONTACTS_TABLE }

export const DEFAULT_LEDGER_SORT = '-solde_locataire'

export const RESERVED_LEDGER_QUERY_PARAMS = ['limit', 'offset', 'sort', 'column', 'q'] as const

export type LedgerColumnMeta = { name: string; type: string }

export const LedgerPaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(10_000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sort: z.string().trim().min(1).optional()
})

type LedgerPaginationQuery = z.infer<typeof LedgerPaginationQuerySchema>

export type LedgerListInput = LedgerPaginationQuery & {
  filters: Record<string, string[]>
}

export type LedgerListResult = {
  data: Record<string, unknown>[]
  meta: {
    total: number
    limit: number
    offset: number
    columns: LedgerColumnMeta[]
    defaultSort: string
    /** True when CSV `gestionnaire` is unused (missing column or 100% null/empty). */
    gestionnaireAssignable: boolean
  }
}

export type LedgerMovementsResult = {
  data: Record<string, unknown>[]
  meta: {
    total: number
  }
}

export class LedgerQueryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LedgerQueryError'
  }
}

export class LedgerSchemaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LedgerSchemaError'
  }
}

export const COMPUTED_LEDGER_COLUMNS = new Set([
  'solde_locataire',
  'statut',
  'ratio_dette_loyer',
  'email_status',
  'telephone_status',
  'debut_bail_le',
  'fin_juridique_bail_le',
  'liberation_physique_le',
  'nom_commune'
])

/**
 * API column manifest: computed fields + non-overlapping columns from `baux` and `patrimoine`.
 */
export function buildLedgerOutputColumnMeta(
  bauxColumnList: LedgerColumnMeta[] = [],
  patrimoineColumnList: LedgerColumnMeta[] = []
): LedgerColumnMeta[] {
  const leaseIdColumn: LedgerColumnMeta = { name: 'id_bail', type: 'TEXT' }

  const seen = new Set<string>(['id_bail', ...COMPUTED_LEDGER_COLUMNS])
  const extra: LedgerColumnMeta[] = []
  for (const list of [bauxColumnList, patrimoineColumnList]) {
    for (const column of list) {
      if (seen.has(column.name)) continue
      seen.add(column.name)
      extra.push(column)
    }
  }

  return [
    leaseIdColumn,
    { name: 'solde_locataire', type: 'REAL' },
    { name: 'statut', type: 'TEXT' },
    { name: 'ratio_dette_loyer', type: 'REAL' },
    { name: 'email_status', type: 'TEXT' },
    { name: 'telephone_status', type: 'TEXT' },
    { name: 'debut_bail_le', type: 'TEXT' },
    { name: 'fin_juridique_bail_le', type: 'TEXT' },
    { name: 'liberation_physique_le', type: 'TEXT' },
    { name: 'nom_commune', type: 'TEXT' },
    ...extra
  ]
}
