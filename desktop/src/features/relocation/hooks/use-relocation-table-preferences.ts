import type { RelocationRotation } from '@pierre/shared/relocation'

import {
  collectBoardFacetValues,
  defaultFilterValuesForRow,
  filterBoardRows,
  useBoardTablePreferences
} from '@/shared/hooks/use-board-table-preferences'
import type { ColumnFilters } from '@/shared/lib/ui-settings/tickets-table'

import { RELOCATION_STATUS_LABELS } from '../lib/relocation-format'

export const RELOCATION_DEFAULT_COLUMNS = [
  'nom_commune',
  'batiment',
  'nombre_de_pieces',
  'locataire_sortant',
  'statut',
  'jours_de_vacance',
  'perte_vacance_en_euros',
  'travaux',
  'commercialisation'
] as const

export const RELOCATION_OPTIONAL_COLUMNS = [
  'disponibilite_du_logement_le',
  'mode_financement',
  'montant_travaux_ht_en_euros',
  'montant_travaux_ht_par_m2',
  'duree_travaux_en_jours',
  'derniere_activite',
  'nature_du_lot',
  'statut_patrimonial',
  'id_lot',
  'id_bail',
  'id_bail_occupant',
  'id_rpls',
  'code_commune_insee',
  'residence',
  'entree',
  'numero_etage',
  'adresse_voie',
  'gestion_hierarchie',
  'surface_en_m2',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'classe_dpe',
  'dpe_realise_le',
  'annee_construction',
  'est_en_qpv',
  'est_avec_ascenseur',
  'accessibilite',
  'debut_bail_le',
  'locataire_entrant',
  'etiquettes',
  'referents'
] as const

export const RELOCATION_DEFAULT_COLUMN_SIZING: Record<string, number> = {
  selection: 44,
  nom_commune: 136,
  batiment: 136,
  nombre_de_pieces: 84,
  locataire_sortant: 156,
  statut: 132,
  jours_de_vacance: 88,
  perte_vacance_en_euros: 98,
  travaux: 320,
  disponibilite_du_logement_le: 112,
  commercialisation: 156,
  referents: 160,
  etiquettes: 160
}

const FACET_COLS = new Set(['commercialisation', 'travaux', 'disponibilite_du_logement_le'])
const RETIRED = new Set(['jalons', 'candidatures'])

function valuesFor(row: RelocationRotation, col: string): string[] {
  return FACET_COLS.has(col)
    ? (row.facettes[col as keyof RelocationRotation['facettes']] ?? [])
    : col === 'statut'
      ? [RELOCATION_STATUS_LABELS[row.statut]]
      : defaultFilterValuesForRow(row, col)
}

export function filterRelocationRows(rows: readonly RelocationRotation[], filters: ColumnFilters) {
  return filterBoardRows(rows, filters, valuesFor)
}

export function collectRelocationFacetValues(rows: readonly RelocationRotation[], col: string) {
  return collectBoardFacetValues(rows, col, valuesFor)
}

export function useRelocationTablePreferences(extraCols: readonly string[]) {
  return useBoardTablePreferences({
    storageKey: 'pierre.relocation-table-prefs',
    defaultColumns: RELOCATION_DEFAULT_COLUMNS,
    optionalColumns: RELOCATION_OPTIONAL_COLUMNS,
    dynamicColumns: extraCols,
    retiredColumns: RETIRED,
    defaultSizing: RELOCATION_DEFAULT_COLUMN_SIZING,
    defaultPinned: ['nom_commune']
  })
}
