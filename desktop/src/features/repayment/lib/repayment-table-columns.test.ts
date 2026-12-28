import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_REPAYMENT_COLUMN_SIZING,
  DEFAULT_REPAYMENT_PINNED_COLUMNS,
  defaultRepaymentColumnSizing,
  isRepaymentColumnId,
  isRepaymentNumericColumn,
  isRepaymentUiColumnId,
  ledgerColumnIdsFromMeta,
  LOCKED_REPAYMENT_COLUMN_IDS,
  pinLockedRepaymentColumns,
  resolveRepaymentTableColumnIds
} from './repayment-table-columns'

describe('repayment-table-columns', () => {
  test('isRepaymentUiColumnId valide les colonnes UI', () => {
    expect(isRepaymentUiColumnId('bucket')).toBe(true)
    expect(isRepaymentUiColumnId('categorie')).toBe(false)
  })

  test('isRepaymentNumericColumn cible les montants et ratios', () => {
    expect(isRepaymentNumericColumn('solde_locataire')).toBe(true)
    expect(isRepaymentNumericColumn('ratio_dette_loyer')).toBe(true)
    expect(isRepaymentNumericColumn('id_client')).toBe(false)
  })

  test('isRepaymentColumnId accepte les champs ledger dynamiques', () => {
    const ledger = ['id_client', 'categorie', 'ratio_dette_loyer']
    expect(isRepaymentColumnId('categorie', ledger)).toBe(true)
    expect(isRepaymentColumnId('inconnu', ledger)).toBe(false)
  })

  test('ledgerColumnIdsFromMeta reprend meta.columns tel quel', () => {
    expect(
      ledgerColumnIdsFromMeta([
        { name: 'id_client', type: 'TEXT' },
        { name: 'categorie', type: 'TEXT' }
      ])
    ).toEqual(['id_client', 'categorie'])
  })

  test('pinLockedRepaymentColumns place la colonne verrouillée en tête', () => {
    expect(pinLockedRepaymentColumns(['id_site', 'bucket', 'id_bail'])).toEqual([
      'selection',
      'id_site',
      'bucket',
      'id_bail'
    ])
  })

  test('resolveRepaymentTableColumnIds place les colonnes métier avant le reste du ledger', () => {
    expect(
      resolveRepaymentTableColumnIds([
        'categorie',
        'telephone_status',
        'id_client',
        'statut',
        'solde_locataire',
        'id_bail',
        'gestionnaire',
        'email_status',
        'ratio_dette_loyer',
        'evolution_solde'
      ])
    ).toEqual([
      'selection',
      'id_bail',
      'id_client',
      'solde_locataire',
      'ratio_dette_loyer',
      'email_status',
      'telephone_status',
      'gestionnaire',
      'derniere_action_realisee',
      'date_derniere_action_realisee',
      'categorie'
    ])
  })

  test('seule la colonne selection reste verrouillée et id_bail est épinglée par défaut', () => {
    expect([...LOCKED_REPAYMENT_COLUMN_IDS]).toEqual(['selection'])
    expect([...DEFAULT_REPAYMENT_PINNED_COLUMNS]).toEqual(['id_bail'])
  })

  test('defaultRepaymentColumnSizing donne 160 px à gestionnaire et 44 px à selection', () => {
    expect(DEFAULT_REPAYMENT_COLUMN_SIZING['selection']).toBe(44)
    expect(DEFAULT_REPAYMENT_COLUMN_SIZING['gestionnaire']).toBe(160)
    expect(defaultRepaymentColumnSizing(['gestionnaire'])['gestionnaire']).toBe(160)
  })
})
