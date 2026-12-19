import type { LedgerRow } from '@/shared/types/ledger'

import type { TenantRepaymentRow } from './classify-tenants'

function str(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function optionalNum(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function mapLedgerRowToTenantRepaymentRow(row: LedgerRow): TenantRepaymentRow {
  return {
    ...row,
    id_bail: str(row.id_bail),
    id_client: str(row.id_client),
    solde_locataire: num(row.solde_locataire),
    ratio_dette_loyer: optionalNum(row.ratio_dette_loyer)
  }
}
