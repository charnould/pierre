import { beforeEach, describe, expect, test } from 'bun:test'

import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type { TenantRepaymentRow } from './classify-tenants'
import { getRepaymentBucketMeta } from './repayment-bucket'
import {
  cellValueForColumn,
  collectDistinctColumnValues,
  isRepaymentColorizableColumn
} from './repayment-table-columns'

function sampleRepaymentRow(overrides: Partial<TenantRepaymentRow> = {}): TenantRepaymentRow {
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

describe('repayment-column-values', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  const rows = [
    sampleRepaymentRow({
      id_bail: 'LOC-1',
      id_site: 'SITE-A',
      statut: 'client'
    }),
    sampleRepaymentRow({
      id_bail: 'LOC-2',
      id_site: 'SITE-B',
      statut: 'ex-client'
    })
  ]

  test('isRepaymentColorizableColumn identifie les colonnes discrètes', () => {
    expect(isRepaymentColorizableColumn('id_site')).toBe(true)
    expect(isRepaymentColorizableColumn('gestionnaire')).toBe(true)
    expect(isRepaymentColorizableColumn('ratio_dette_loyer')).toBe(true)
    expect(isRepaymentColorizableColumn('solde_locataire')).toBe(false)
    expect(isRepaymentColorizableColumn('date_derniere_action_realisee')).toBe(false)
  })

  test('cellValueForColumn formate le ratio dette/loyer', () => {
    const row = sampleRepaymentRow({ ratio_dette_loyer: 2.5 })
    expect(cellValueForColumn('ratio_dette_loyer', row)).toBe('∼ 2,5 mois')
  })

  test('cellValueForColumn résout le libellé gestionnaire', () => {
    const row = sampleRepaymentRow({ gestionnaire: 'ghost@exemple.fr' })
    expect(cellValueForColumn('gestionnaire', row)).toBe('ghost@exemple.fr')
  })

  test('collectDistinctColumnValues agrège les ids uniques', () => {
    const values = collectDistinctColumnValues('id_site', rows)
    expect(values.toSorted()).toEqual(['SITE-A', 'SITE-B'])
  })

  test('statut affiche la valeur brute', () => {
    expect(cellValueForColumn('statut', rows[0]!)).toBe('client')
  })

  test('collectDistinctColumnValues résout les libellés de phase', () => {
    const row = rows[0]!
    const values = collectDistinctColumnValues('bucket', [row], {
      getBucket: () => 'Recouvrement amiable'
    })
    expect(values).toEqual([getRepaymentBucketMeta('Recouvrement amiable').label])
  })
})
