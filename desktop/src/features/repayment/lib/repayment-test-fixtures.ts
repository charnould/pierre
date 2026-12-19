import type { TenantRepaymentRow } from './classify-tenants'

export function sampleRepaymentRow(
  overrides: Partial<TenantRepaymentRow> = {}
): TenantRepaymentRow {
  return {
    id_bail: 'BAIL-1',
    id_client: 'CLI-1',
    id_lot_principal: 'LOT-1',
    batiment: 'BAT-1',
    residence: 'RES-1',
    statut: 'client',
    solde_locataire: 400,
    ratio_dette_loyer: 0.5,
    ...overrides
  }
}
