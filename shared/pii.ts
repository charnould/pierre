import { CORE_DATA_CONTRACT, toCanonicalToken } from './core-data'

export type CorePiiColumn = {
  readonly table: string
  readonly filename: string
  readonly column: string
  readonly description: string
}

/** Colonnes directement identifiantes (`pii: true`) issues de la source unique `core-data-hlm.json`. */
export const CORE_PII_COLUMNS: readonly CorePiiColumn[] = CORE_DATA_CONTRACT.flatMap((contract) =>
  contract.columns
    .filter((col) => col.pii === true)
    .map((col) => ({
      table: contract.table,
      filename: contract.filename,
      column: col.name,
      description: col.description
    }))
)

/** Colonnes de texte libre (`cleanliness: "free_text"`) exposées à un risque de PII incidente. */
export const CORE_FREE_TEXT_COLUMNS: readonly CorePiiColumn[] = CORE_DATA_CONTRACT.flatMap(
  (contract) =>
    contract.columns
      .filter((col) => col.cleanliness === 'free_text')
      .map((col) => ({
        table: contract.table,
        filename: contract.filename,
        column: col.name,
        description: col.description
      }))
)

export const CORE_PII_COLUMN_NAMES: ReadonlySet<string> = new Set(
  CORE_PII_COLUMNS.map((entry) => entry.column)
)

/** Colonnes métier d’`activites` (0 PII par construction, exposées dans `smolVM` et `/timeline`). */
export const ACTIVITES_PUBLIC_COLUMNS = [
  'id_activite',
  'id_fil',
  'module',
  'type',
  'id_dossier',
  'id_bail',
  'id_lot',
  'id_reclamation',
  'id_client',
  'date_heure',
  'modifie_le',
  'echeance_le',
  'auteur',
  'canal',
  'statut',
  'objet',
  'contenu',
  'details'
] as const

/** Colonnes internes / PII d’`activites` (`datastore.sqlite` uniquement, jamais exposées au LLM). */
export const ACTIVITES_INTERNAL_COLUMNS = [
  'cle_idempotence',
  'reference_fournisseur',
  'technique'
] as const

const ACTIVITES_INTERNAL_COLUMN_SET: ReadonlySet<string> = new Set(ACTIVITES_INTERNAL_COLUMNS)

export function isPiiColumn(column: string): boolean {
  return CORE_PII_COLUMN_NAMES.has(toCanonicalToken(column))
}

export function isActivitesInternalColumn(column: string): boolean {
  return ACTIVITES_INTERNAL_COLUMN_SET.has(toCanonicalToken(column))
}
