export const UNIT_FACETS = {
  nom: { label: 'Nom', columns: ['noms_titulaires'] },
  telephone: { label: 'Téléphone', columns: ['telephones_titulaires'] },
  courriel: { label: 'Courriel', columns: ['emails_titulaires'] },
  adresse: {
    label: 'Adresse',
    columns: ['adresse_voie', 'numero_etage', 'entree', 'batiment', 'residence', 'nom_commune']
  },
  identifiant: {
    label: 'Identifiant',
    columns: ['id_lot', 'id_bail', 'id_client', 'ids_lots_annexes']
  }
} as const

export type UnitFacet = keyof typeof UNIT_FACETS
export type UnitColumn = (typeof UNIT_FACETS)[UnitFacet]['columns'][number]
export type UnitOccupation = 'client' | 'futur-client' | 'vacant' | 'ex-client'

/** Un bail, ou un lot vacant. */
export type UnitRow = Partial<Record<Exclude<UnitColumn, 'numero_etage'>, string | null>> & {
  id_lot: string
  numero_etage?: number | null
  occupation?: UnitOccupation
}

export type UnitSearchResult = { units: UnitRow[]; total: number }

export const UNIT_FACET_IDS = Object.keys(UNIT_FACETS) as UnitFacet[]
/** Colonnes d’un résultat de recherche. La première est son titre. */
export const UNIT_SUMMARY_COLUMNS: readonly UnitColumn[] = [
  'noms_titulaires',
  'adresse_voie',
  'numero_etage',
  'nom_commune',
  'id_bail',
  'id_lot'
]
export const UNIT_SEARCH_LIMIT = 8
export const UNIT_SEARCH_MIN_CHARS = 3

const UNIT_VALUE_LABELS: Partial<Record<UnitColumn, (value: string) => string>> = {
  numero_etage: (value) => (value === '0' ? 'RDC' : `étage ${value}`),
  entree: (value) => `entrée ${value}`,
  batiment: (value) => `bâtiment ${value}`
}

/** Valeurs présentes de `columns`, prêtes à afficher. Une liste multi-lignes tient sur une ligne. */
export function unitValues(unit: UnitRow, columns: readonly UnitColumn[]): string[] {
  return columns.flatMap((column) => {
    const value = String(unit[column] ?? '')
      .trim()
      .replaceAll('\n', ', ')
    return value ? [UNIT_VALUE_LABELS[column]?.(value) ?? value] : []
  })
}
