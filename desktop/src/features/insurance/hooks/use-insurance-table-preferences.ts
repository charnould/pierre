import { INSURANCE_STATUS_LABELS, type InsuranceCaseRow } from '@pierre/shared/insurance'

import {
  collectBoardFacetValues,
  defaultFilterValuesForRow,
  filterBoardRows,
  useBoardTablePreferences
} from '@/shared/hooks/use-board-table-preferences'
import type { ColumnFilters } from '@/shared/lib/ui-settings/tickets-table'

export const INSURANCE_DEFAULT_COLUMNS = [
  'id_bail',
  'noms_titulaires',
  'adresse_voie',
  'nom_commune',
  'echeance_assurance_habitation_le',
  'jours_expiration',
  'statut',
  'workflow',
  'assureur',
  'couverture_fin_le',
  'derniere_activite'
] as const

const OPTIONAL_COLUMNS = [
  'id_client',
  'id_lot_principal',
  'gestion_hierarchie',
  'referents',
  'etiquettes'
] as const

export const INSURANCE_DEFAULT_COLUMN_SIZING: Record<string, number> = {
  selection: 44,
  id_bail: 112,
  noms_titulaires: 164,
  adresse_voie: 196,
  nom_commune: 132,
  echeance_assurance_habitation_le: 124,
  jours_expiration: 92,
  statut: 176,
  workflow: 256,
  assureur: 136,
  couverture_fin_le: 120,
  derniere_activite: 124,
  id_client: 112,
  id_lot_principal: 112,
  gestion_hierarchie: 200,
  referents: 156,
  etiquettes: 180
}

const RETIRED = new Set(['jours_restants', 'etape_workflow', 'prochaine_etape'])

function valuesFor(r: InsuranceCaseRow, col: string): string[] {
  if (col === 'statut') return [INSURANCE_STATUS_LABELS[r.statut]]
  if (col !== 'workflow') return defaultFilterValuesForRow(r, col)
  const w = r.workflow
  const f = [
    w.derniere && `Effectuée : ${w.derniere.code}`,
    w.en_pause && r.statut === 'en_cours'
      ? 'En pause'
      : w.prochaine && `Prochaine : ${w.prochaine.code}`
  ].filter((x): x is string => Boolean(x))
  return f.length ? f : ['Aucune étape']
}

export function filterInsuranceRows(rows: readonly InsuranceCaseRow[], filters: ColumnFilters) {
  return filterBoardRows(rows, filters, valuesFor)
}

export function collectInsuranceFacetValues(rows: readonly InsuranceCaseRow[], col: string) {
  return collectBoardFacetValues(rows, col, valuesFor)
}

export function useInsuranceTablePreferences(extraCols: readonly string[]) {
  return useBoardTablePreferences({
    storageKey: 'pierre.insurance-table-prefs',
    defaultColumns: INSURANCE_DEFAULT_COLUMNS,
    optionalColumns: OPTIONAL_COLUMNS,
    dynamicColumns: extraCols,
    retiredColumns: RETIRED,
    defaultSizing: INSURANCE_DEFAULT_COLUMN_SIZING,
    defaultPinned: ['id_bail']
  })
}
