import { describe, expect, it } from 'bun:test'

import {
  ACTIVITES_INTERNAL_COLUMNS,
  ACTIVITES_PUBLIC_COLUMNS,
  CORE_FREE_TEXT_COLUMNS,
  CORE_PII_COLUMN_NAMES,
  CORE_PII_COLUMNS,
  isActivitesInternalColumn,
  isPiiColumn
} from './pii'

describe('shared/pii', () => {
  it('derives the 8 normative PII columns and 3 free-text columns from core-data-hlm.json', () => {
    expect(CORE_PII_COLUMNS.map((c) => `${c.table}.${c.column}`)).toEqual([
      'patrimoine.adresse_voie',
      'baux.noms_titulaires',
      'baux.emails_titulaires',
      'baux.telephones_titulaires',
      'candidatures.numero_demande_sne',
      'candidatures.noms_candidats',
      'candidatures.emails_candidats',
      'candidatures.telephones_candidats'
    ])
    expect(CORE_PII_COLUMN_NAMES.size).toBe(8)
    expect(CORE_FREE_TEXT_COLUMNS.map((c) => `${c.table}.${c.column}`)).toEqual([
      'reclamations.message_initial',
      'candidatures.motifs_refus_candidat',
      'prestations_travaux.libelle_prestation'
    ])
  })

  it('matches PII column names case-insensitively, trimmed and accent-folded', () => {
    for (const col of CORE_PII_COLUMN_NAMES) {
      expect(isPiiColumn(col)).toBe(true)
    }
    expect(isPiiColumn(' Emails_Titulaires ')).toBe(true)
    expect(isPiiColumn('Téléphones candidats')).toBe(true)
    expect(isPiiColumn('ADRESSE VOIE')).toBe(true)
    expect(isPiiColumn('Numéro demande SNE')).toBe(true)
  })

  it('does not flag non-PII normative or extra_* columns', () => {
    expect(isPiiColumn('id_lot')).toBe(false)
    expect(isPiiColumn('id_bail')).toBe(false)
    expect(isPiiColumn('surface_en_m2')).toBe(false)
    expect(isPiiColumn('extra_type_chauffage')).toBe(false)
    expect(isPiiColumn('nom_locataire')).toBe(false)
  })

  it('centralizes the 18 public and 3 internal columns of activites with zero overlap', () => {
    expect(ACTIVITES_PUBLIC_COLUMNS).toHaveLength(18)
    expect(ACTIVITES_INTERNAL_COLUMNS).toEqual([
      'cle_idempotence',
      'reference_fournisseur',
      'technique'
    ])
    for (const col of ACTIVITES_PUBLIC_COLUMNS) {
      expect(isActivitesInternalColumn(col)).toBe(false)
    }
    for (const col of ACTIVITES_INTERNAL_COLUMNS) {
      expect(isActivitesInternalColumn(col)).toBe(true)
    }
  })
})
