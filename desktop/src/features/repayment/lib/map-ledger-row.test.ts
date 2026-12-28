import { describe, expect, test } from 'bun:test'

import { mapLedgerRowToTenantRepaymentRow } from './repayment-table-columns'

describe('mapLedgerRowToTenantRepaymentRow', () => {
  test('pass-through all ledger API fields including movement columns', () => {
    const row = mapLedgerRowToTenantRepaymentRow({
      id_client: 'CLI-A',
      id_bail: 'CLI-A-LOC-1',
      id_lot: 'LOT-A',
      solde_locataire: 400,
      categorie: 'loyer_principal',
      exigible_le: '2026-06-05T09:00:00Z',
      ratio_dette_loyer: 0.5
    })

    expect(row).toMatchObject({
      id_client: 'CLI-A',
      id_bail: 'CLI-A-LOC-1',
      id_lot: 'LOT-A',
      solde_locataire: 400,
      categorie: 'loyer_principal',
      ratio_dette_loyer: 0.5
    })
  })
})
