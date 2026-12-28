// Adaptateur typé autour de la source unique de vérité `docs/public/core-data-hlm/core-data-hlm.json`.

import rawSchema from '../docs/public/core-data-hlm/core-data-hlm.json' with { type: 'json' }

type ColumnType = 'TEXT' | 'INTEGER' | 'REAL' | 'DATE' | 'DATETIME' | 'BOOL'
type Cleanliness = 'structured' | 'short_label' | 'free_text'
type DateClass = 'observed' | 'scheduled'
type ListKind = 'structured' | 'text'
type ColumnFormat =
  'euros' | 'code_commune_insee' | 'mois_concerne' | 'email' | 'e164' | 'hierarchy'

export type CoreTableName =
  | 'patrimoine'
  | 'baux'
  | 'communes'
  | 'ecritures_locataires'
  | 'reclamations'
  | 'candidatures'
  | 'bons_travaux'

export type CoreMeta = {
  version_standard: string
  fuseau_horaire_iana: string
  extractions: Record<string, string>
}

type EnumName = keyof typeof rawSchema.enums

type ForeignKeySpec = {
  readonly table: CoreTableName
  readonly column: string
  readonly severity: 'ERROR' | 'WARNING'
}

type RawColumn = {
  readonly name: string
  readonly type: ColumnType
  readonly required: boolean
  readonly cleanliness: Cleanliness
  readonly description: string
  readonly enum?: EnumName
  readonly date_class?: DateClass
  readonly format?: ColumnFormat
  readonly list_kind?: ListKind
  readonly min?: number
  readonly exclusive_min?: number
  readonly unique?: boolean
  readonly pii?: boolean
  readonly open_reference?: boolean
  readonly foreign_key?: ForeignKeySpec
}

type RawTable = {
  readonly name: CoreTableName
  readonly filename: string
  readonly required: boolean
  readonly primary_key: string
  readonly entity: string
  readonly columns: readonly RawColumn[]
}

export type ColumnSchema = {
  readonly name: string
  readonly type: ColumnType
  readonly required: boolean
  readonly cleanliness: Cleanliness
  readonly description: string
  readonly enumName?: EnumName
  readonly enum?: readonly string[]
  readonly enumSet?: ReadonlySet<string>
  readonly enumExtensible?: boolean
  readonly dateClass?: DateClass
  readonly format?: ColumnFormat
  readonly listKind?: ListKind
  readonly min?: number
  readonly exclusiveMin?: number
  readonly unique?: boolean
  readonly pii?: boolean
  readonly openReference?: boolean
  readonly foreignKey?: ForeignKeySpec
}

export type TableSchema = {
  readonly table: CoreTableName
  readonly filename: string
  readonly required: boolean
  readonly primaryKey: string
  readonly entity: string
  readonly columns: readonly ColumnSchema[]
  readonly columnByName: ReadonlyMap<string, ColumnSchema>
  readonly columnByLower: ReadonlyMap<string, string>
}

export const CORE_DATA_RAW = rawSchema
export const SPEC_VERSION = rawSchema.spec_version
export const SPEC_RELEASE = rawSchema.release
export const MANIFEST_FILENAME = rawSchema.manifest.filename

export const NATURE_DU_LOT = rawSchema.enums.nature_du_lot.values as readonly (
  | 'logement'
  | 'logement_fonction'
  | 'logement_foyer'
  | 'garage'
  | 'parking'
  | 'box'
  | 'cave'
  | 'commerce'
  | 'autre'
)[]

export const STATUT_PATRIMONIAL = rawSchema.enums.statut_patrimonial.values as readonly (
  | 'en_exploitation'
  | 'a_vendre'
  | 'a_demolir'
  | 'a_livrer'
  | 'en_rehabilitation'
  | 'hors_exploitation'
  | 'sorti_du_patrimoine'
)[]

export const CLASSE_DPE = rawSchema.enums.classe_dpe.values as readonly (
  'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g'
)[]

export const DECISION_CALEOL = rawSchema.enums.decision_caleol.values as readonly (
  'attribue' | 'attribue_sous_reserve' | 'ajourne' | 'non_attribue' | 'rejete_irrecevable'
)[]

export const CONTEXTE_INTERVENTION = rawSchema.enums.contexte_intervention.values as readonly (
  | 'relocation'
  | 'entretien_courant'
  | 'gros_entretien'
  | 'rehabilitation'
  | 'sinistre'
  | 'diagnostic'
  | 'autre'
)[]

export const RECOMMENDED_ECRITURE_SIGNS = rawSchema.recommended_ecriture_signs as Readonly<
  Record<string, 1 | -1>
>

export const EXTRA_COLUMN_RE = new RegExp(rawSchema.wire_format.extra_column_pattern, 'u')
export const FORBIDDEN_EXTRA_ALIASES: Readonly<Record<string, string>> =
  rawSchema.wire_format.forbidden_extra_aliases
const SENTINEL_VALUES: ReadonlySet<string> = new Set(rawSchema.wire_format.sentinels)
const SENTINEL_MAX_LEN = rawSchema.wire_format.sentinels.reduce(
  (max, value) => (value.length > max ? value.length : max),
  0
)

export function isSentinel(value: string): boolean {
  return value.length <= SENTINEL_MAX_LEN && SENTINEL_VALUES.has(value.toLowerCase())
}

export const CANONICAL_TOKEN_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u

export function toCanonicalToken(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/gu, '')
    .replaceAll(/[^a-z0-9]+/gu, '_')
    .replaceAll(/^_+|_+$/gu, '')
}

export function normalizeHierarchy(raw: string): string {
  return raw
    .split('>')
    .map(toCanonicalToken)
    .filter((segment) => segment.length > 0)
    .join(' > ')
}

export const CORE_DATA_SCHEMA: readonly TableSchema[] = (
  rawSchema.tables as readonly RawTable[]
).map((table) => {
  const columns = table.columns.map((col): ColumnSchema => {
    const enumDef = col.enum ? rawSchema.enums[col.enum] : undefined
    return {
      name: col.name,
      type: col.type,
      required: col.required,
      cleanliness: col.cleanliness,
      description: col.description,
      ...(col.enum && enumDef
        ? {
            enumName: col.enum,
            enum: enumDef.values,
            enumSet: new Set(enumDef.values),
            enumExtensible: enumDef.extensible
          }
        : {}),
      ...(col.date_class ? { dateClass: col.date_class } : {}),
      ...(col.format ? { format: col.format } : {}),
      ...(col.list_kind ? { listKind: col.list_kind } : {}),
      ...(col.min !== undefined ? { min: col.min } : {}),
      ...(col.exclusive_min !== undefined ? { exclusiveMin: col.exclusive_min } : {}),
      ...(col.unique ? { unique: true } : {}),
      ...(col.pii ? { pii: true } : {}),
      ...(col.open_reference ? { openReference: true } : {}),
      ...(col.foreign_key ? { foreignKey: col.foreign_key } : {})
    }
  })

  return {
    table: table.name,
    filename: table.filename,
    required: table.required,
    primaryKey: table.primary_key,
    entity: table.entity,
    columns,
    columnByName: new Map(columns.map((col) => [col.name, col])),
    columnByLower: new Map(columns.map((col) => [col.name.toLowerCase(), col.name]))
  }
})

export const SCHEMA_BY_FILENAME: ReadonlyMap<string, TableSchema> = new Map(
  CORE_DATA_SCHEMA.map((table) => [table.filename, table])
)

export const SCHEMA_BY_TABLE: ReadonlyMap<CoreTableName, TableSchema> = new Map(
  CORE_DATA_SCHEMA.map((table) => [table.table, table])
)
