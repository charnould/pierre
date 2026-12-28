// Contrat Core Data HLM dérivé de la source unique `docs/public/core-data-hlm/core-data-hlm.json`.

import rawSchema from '../docs/public/core-data-hlm/core-data-hlm.json' with { type: 'json' }

type CoreColumnType = 'TEXT' | 'INTEGER' | 'REAL' | 'DATE' | 'DATETIME' | 'BOOL'
type CoreColumnCleanliness = 'structured' | 'short_label' | 'free_text'
type CoreDateClass = 'observed' | 'scheduled'
type CoreListKind = 'structured' | 'text'
type CoreColumnFormat =
  'euros' | 'code_commune_insee' | 'mois_concerne' | 'email' | 'e164' | 'hierarchy'

export type DatastoreTable =
  | 'patrimoine'
  | 'baux'
  | 'communes'
  | 'ecritures_locataires'
  | 'reclamations'
  | 'candidatures'
  | 'prestations_travaux'

type EnumName = keyof typeof rawSchema.enums

type ForeignKeySpec = {
  readonly table: DatastoreTable
  readonly column: string
  readonly severity: 'ERROR' | 'WARNING'
}

export type CoreColumnContract = {
  readonly name: string
  readonly type: CoreColumnType
  readonly required: boolean
  readonly cleanliness: CoreColumnCleanliness
  readonly description: string
  readonly enumName?: EnumName
  readonly enum?: readonly string[]
  readonly enumSet?: ReadonlySet<string>
  readonly enumExtensible?: boolean
  readonly dateClass?: CoreDateClass
  readonly format?: CoreColumnFormat
  readonly listKind?: CoreListKind
  readonly min?: number
  readonly exclusiveMin?: number
  readonly unique?: boolean
  readonly openReference?: boolean
  readonly pii?: boolean
  readonly foreignKey?: ForeignKeySpec
}

export type CoreDataContract = {
  readonly table: DatastoreTable
  readonly filename: string
  readonly required: boolean
  readonly primaryKey: string
  readonly label: string
  readonly columns: readonly CoreColumnContract[]
  readonly columnByName: ReadonlyMap<string, CoreColumnContract>
  readonly columnByLower: ReadonlyMap<string, string>
}

export type CoreMeta = {
  readonly version_standard: string
  readonly fuseau_horaire_iana: string
  readonly extractions: Readonly<Record<string, string>>
}

type RawColumn = {
  readonly name: string
  readonly type: CoreColumnType
  readonly required: boolean
  readonly cleanliness: CoreColumnCleanliness
  readonly description: string
  readonly enum?: EnumName
  readonly date_class?: CoreDateClass
  readonly format?: CoreColumnFormat
  readonly list_kind?: CoreListKind
  readonly min?: number
  readonly exclusive_min?: number
  readonly unique?: boolean
  readonly open_reference?: boolean
  readonly pii?: boolean
  readonly foreign_key?: ForeignKeySpec
}

type RawTable = {
  readonly name: DatastoreTable
  readonly filename: string
  readonly required: boolean
  readonly primary_key: string
  readonly entity: string
  readonly columns: readonly RawColumn[]
}

export const CORE_DATA_RAW = rawSchema
export const CORE_DATA_SPEC_VERSION = rawSchema.spec_version
export const CORE_DATA_SPEC_RELEASE = rawSchema.release
export const CORE_META_FILENAME = rawSchema.manifest.filename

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

export const CORE_DATA_CONTRACT: readonly CoreDataContract[] = (
  rawSchema.tables as readonly RawTable[]
).map((table) => {
  const columns: CoreColumnContract[] = table.columns.map((col) => {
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
      ...(col.open_reference ? { openReference: true } : {}),
      ...(col.pii ? { pii: true } : {}),
      ...(col.foreign_key ? { foreignKey: col.foreign_key } : {})
    }
  })
  return {
    table: table.name,
    filename: table.filename,
    required: table.required,
    primaryKey: table.primary_key,
    label: table.entity,
    columns,
    columnByName: new Map(columns.map((col) => [col.name, col])),
    columnByLower: new Map(columns.map((col) => [col.name.toLowerCase(), col.name]))
  }
})

export const DATASTORE_TABLES: readonly DatastoreTable[] = CORE_DATA_CONTRACT.map(
  ({ table }) => table
)

export const REQUIRED_CORE_FILENAMES: readonly string[] = CORE_DATA_CONTRACT.filter(
  ({ required }) => required
).map(({ filename }) => filename)

export const CONTRACT_BY_FILENAME: ReadonlyMap<string, CoreDataContract> = new Map(
  CORE_DATA_CONTRACT.map((contract) => [contract.filename, contract])
)

export const CONTRACT_BY_TABLE: ReadonlyMap<DatastoreTable, CoreDataContract> = new Map(
  CORE_DATA_CONTRACT.map((contract) => [contract.table, contract])
)

export function coreDataContractForFilename(filename: string): CoreDataContract | null {
  return CONTRACT_BY_FILENAME.get(filename) ?? null
}

export function coreDataContractForTable(table: string): CoreDataContract | null {
  return CONTRACT_BY_TABLE.get(table as DatastoreTable) ?? null
}

export function resemblesCoreDataFilename(filename: string): boolean {
  return filename.toLocaleLowerCase('en').startsWith('core.')
}

export function sqlTypeForCoreColumn(col: Pick<CoreColumnContract, 'type'> | undefined): string {
  if (!col) return 'TEXT'
  if (col.type === 'INTEGER' || col.type === 'BOOL') return 'INTEGER'
  if (col.type === 'REAL') return 'REAL'
  return 'TEXT'
}

const SPEC_VERSION_RE = /^(\d+)\.(\d+)$/u
const LOCAL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2})?$/u

function isValidIanaTimeZone(value: string): boolean {
  if (!value || (!value.includes('/') && value !== 'UTC')) return false
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function isCompatibleCoreSpecVersion(version: string): boolean {
  const match = SPEC_VERSION_RE.exec(version.trim())
  const expectedMajor = SPEC_VERSION_RE.exec(CORE_DATA_SPEC_VERSION)?.[1]
  return Boolean(match && expectedMajor && match[1] === expectedMajor)
}

export type CoreMetaParseResult = { ok: true; meta: CoreMeta } | { ok: false; message: string }

/** Valide strictement `core.meta.json` (schéma v1.0, fuseau IANA, correspondance 1:1 et socle). */
export function parseCoreMeta(
  input: Uint8Array | string,
  expectedCoreFilenames?: ReadonlySet<string>
): CoreMetaParseResult {
  let raw: unknown
  try {
    const text =
      typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input)
    raw = JSON.parse(text) as unknown
  } catch {
    return {
      ok: false,
      message: 'core.meta.json illisible (JSON UTF-8 attendu).'
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      message: 'core.meta.json doit contenir un objet JSON.'
    }
  }
  const obj = raw as Record<string, unknown>
  const version = typeof obj['version_standard'] === 'string' ? obj['version_standard'].trim() : ''
  if (!isCompatibleCoreSpecVersion(version)) {
    return {
      ok: false,
      message: `version_standard incompatible dans core.meta.json : « ${version} ».`
    }
  }
  const tz = typeof obj['fuseau_horaire_iana'] === 'string' ? obj['fuseau_horaire_iana'].trim() : ''
  if (!isValidIanaTimeZone(tz)) {
    return {
      ok: false,
      message: `fuseau_horaire_iana invalide dans core.meta.json : « ${tz} ».`
    }
  }
  const rawExtractions = obj['extractions']
  if (!rawExtractions || typeof rawExtractions !== 'object' || Array.isArray(rawExtractions)) {
    return {
      ok: false,
      message: 'Champ extractions manquant dans core.meta.json.'
    }
  }
  const extractions: Record<string, string> = {}
  for (const [filename, stamp] of Object.entries(rawExtractions as Record<string, unknown>)) {
    if (!coreDataContractForFilename(filename)) {
      return {
        ok: false,
        message: `Fichier inconnu dans core.meta.json : ${filename}.`
      }
    }
    if (typeof stamp !== 'string' || !LOCAL_DATETIME_RE.test(stamp.trim())) {
      return {
        ok: false,
        message: `Horodatage d’extraction invalide pour ${filename}.`
      }
    }
    extractions[filename] = stamp.trim()
  }

  for (const required of REQUIRED_CORE_FILENAMES) {
    if (!(required in extractions)) {
      return {
        ok: false,
        message: `Table socle manquante dans core.meta.json : ${required}.`
      }
    }
  }
  const socleDays = new Set(
    REQUIRED_CORE_FILENAMES.map((name) => extractions[name]?.slice(0, 10) ?? '')
  )
  if (socleDays.size > 1) {
    return {
      ok: false,
      message:
        'Les tables socles (patrimoine, baux, communes) doivent partager la même date d’extraction.'
    }
  }

  if (expectedCoreFilenames) {
    const keys = Object.keys(extractions)
    if (
      keys.length !== expectedCoreFilenames.size ||
      keys.some((key) => !expectedCoreFilenames.has(key))
    ) {
      return {
        ok: false,
        message: 'core.meta.json ne correspond pas exactement aux fichiers core.*.csv livrés.'
      }
    }
  }

  return {
    ok: true,
    meta: {
      version_standard: version,
      fuseau_horaire_iana: tz,
      extractions
    }
  }
}

/** Retourne la ligne 1 (titulaire principal) d’une liste multi-lignes Core Data (`\n`). */
export function firstListLine(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const text = String(value)
  if (!text) return null
  const nl = text.indexOf('\n')
  const first = (nl === -1 ? text : text.slice(0, nl)).trim()
  return first || null
}

/** Expression SQLite extrayant la ligne 1 (titulaire principal) d’une colonne liste `\n`. */
export function sqlFirstLine(expr: string): string {
  return `CASE WHEN instr(${expr}, char(10)) > 0 THEN substr(${expr}, 1, instr(${expr}, char(10)) - 1) ELSE ${expr} END`
}
