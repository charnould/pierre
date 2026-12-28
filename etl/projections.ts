// Projections dérivées de `core-data-hlm.json` : DDL SQL (7 dialectes)
// et Frictionless Data Package v2 (`datapackage.json`, compatible schema.data.gouv.fr / Validata).

import {
  CONTRACT_BY_TABLE,
  CORE_DATA_CONTRACT,
  CORE_DATA_RAW,
  CORE_DATA_SPEC_RELEASE,
  CORE_DATA_SPEC_VERSION,
  type CoreColumnContract,
  type CoreDataContract,
  type DatastoreTable,
  RECOMMENDED_ECRITURE_SIGNS
} from '../shared/core-data'

const SQL_DIALECTS = [
  'sqlite',
  'postgres',
  'duckdb',
  'sqlserver',
  'oracle',
  'db2',
  'mysql'
] as const
type SqlDialect = (typeof SQL_DIALECTS)[number]

export const SCHEMA_TARGETS = ['core', 'datapackage', ...SQL_DIALECTS] as const
export type SchemaTarget = (typeof SCHEMA_TARGETS)[number]

// Ordre respectant les FK critiques (ERROR) : `communes` et `baux` avant `patrimoine` et `ecritures_locataires`.
// `core.meta.json` est un manifeste JSON consommé hors SQL (jamais créé en table DDL).
export const DDL_TABLE_ORDER: readonly DatastoreTable[] = [
  'communes',
  'baux',
  'patrimoine',
  'candidatures',
  'reclamations',
  'prestations_travaux',
  'ecritures_locataires'
]

const DDL_INDEXES: ReadonlyArray<readonly [name: string, table: DatastoreTable, columns: string]> =
  [
    ['idx_patrimoine_id_bail_occupant', 'patrimoine', 'id_bail_occupant'],
    ['idx_patrimoine_batiment', 'patrimoine', 'batiment'],
    ['idx_patrimoine_code_commune_insee', 'patrimoine', 'code_commune_insee'],
    ['idx_baux_id_lot_principal', 'baux', 'id_lot_principal'],
    ['idx_baux_id_client', 'baux', 'id_client'],
    ['idx_ecritures_locataires_id_bail_exigible', 'ecritures_locataires', 'id_bail, exigible_le'],
    ['idx_reclamations_id_lot', 'reclamations', 'id_lot'],
    ['idx_reclamations_id_bail', 'reclamations', 'id_bail'],
    ['idx_candidatures_id_lot', 'candidatures', 'id_lot'],
    ['idx_prestations_travaux_id_commande', 'prestations_travaux', 'id_commande'],
    ['idx_prestations_travaux_id_lot', 'prestations_travaux', 'id_lot'],
    ['idx_prestations_travaux_id_bail', 'prestations_travaux', 'id_bail'],
    ['idx_prestations_travaux_id_reclamation', 'prestations_travaux', 'id_reclamation']
  ]

type DialectProfile = {
  prologue?: string
  integer: string
  euros: string
  real: string
  date: string
  datetime: string
  bool: string
  boolCheck?: boolean
  text: (col: CoreColumnContract) => string
  createTable: (table: string) => string
  tableFooter: string
  inlineUnique: boolean
  uniqueIndexSql?: (indexName: string, table: string, column: string) => string
  tableLevelFk?: boolean
  createIndex: (indexName: string, table: string, columns: string) => string
}

const DIALECT_PROFILES: Record<SqlDialect, DialectProfile> = {
  sqlite: {
    prologue: 'PRAGMA foreign_keys = ON;',
    integer: 'INTEGER',
    euros: 'REAL',
    real: 'REAL',
    date: 'TEXT',
    datetime: 'TEXT',
    bool: 'INTEGER',
    boolCheck: true,
    text: () => 'TEXT',
    createTable: (table) => `CREATE TABLE IF NOT EXISTS ${table} (`,
    tableFooter: ');',
    inlineUnique: true,
    createIndex: (name, table, columns) =>
      `CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns});`
  },
  postgres: {
    integer: 'INTEGER',
    euros: 'NUMERIC(12, 2)',
    real: 'DOUBLE PRECISION',
    date: 'DATE',
    datetime: 'TIMESTAMP',
    bool: 'BOOLEAN',
    text: () => 'TEXT',
    createTable: (table) => `CREATE TABLE IF NOT EXISTS ${table} (`,
    tableFooter: ');',
    inlineUnique: true,
    createIndex: (name, table, columns) =>
      `CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns});`
  },
  duckdb: {
    integer: 'INTEGER',
    euros: 'DECIMAL(12, 2)',
    real: 'DOUBLE',
    date: 'DATE',
    datetime: 'TIMESTAMP',
    bool: 'BOOLEAN',
    text: () => 'VARCHAR',
    createTable: (table) => `CREATE TABLE IF NOT EXISTS ${table} (`,
    tableFooter: ');',
    inlineUnique: true,
    createIndex: (name, table, columns) =>
      `CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns});`
  },
  sqlserver: {
    integer: 'INT',
    euros: 'DECIMAL(12, 2)',
    real: 'FLOAT',
    date: 'DATE',
    datetime: 'DATETIME2(0)',
    bool: 'BIT',
    text: (col) =>
      col.cleanliness === 'free_text' || col.listKind ? 'NVARCHAR(MAX)' : 'NVARCHAR(255)',
    createTable: (table) => `IF OBJECT_ID(N'dbo.${table}', N'U') IS NULL\nCREATE TABLE ${table} (`,
    tableFooter: ');',
    inlineUnique: false,
    uniqueIndexSql: (name, table, column) =>
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${name}' AND object_id = OBJECT_ID(N'dbo.${table}'))\nCREATE UNIQUE INDEX ${name} ON ${table} (${column}) WHERE ${column} IS NOT NULL;`,
    createIndex: (name, table, columns) =>
      `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${name}' AND object_id = OBJECT_ID(N'dbo.${table}'))\nCREATE INDEX ${name} ON ${table} (${columns});`
  },
  oracle: {
    integer: 'NUMBER(10)',
    euros: 'NUMBER(12, 2)',
    real: 'BINARY_DOUBLE',
    date: 'DATE',
    datetime: 'TIMESTAMP(0)',
    bool: 'NUMBER(1)',
    boolCheck: true,
    text: (col) =>
      col.cleanliness === 'free_text' ? 'CLOB' : col.listKind ? 'VARCHAR2(4000)' : 'VARCHAR2(255)',
    createTable: (table) => `CREATE TABLE ${table} (`,
    tableFooter: ');',
    inlineUnique: true,
    createIndex: (name, table, columns) => `CREATE INDEX ${name} ON ${table} (${columns});`
  },
  db2: {
    integer: 'INTEGER',
    euros: 'DECIMAL(12, 2)',
    real: 'DOUBLE',
    date: 'DATE',
    datetime: 'TIMESTAMP(0)',
    bool: 'SMALLINT',
    boolCheck: true,
    text: (col) =>
      col.cleanliness === 'free_text' ? 'CLOB' : col.listKind ? 'VARCHAR(4000)' : 'VARCHAR(255)',
    createTable: (table) => `CREATE TABLE ${table} (`,
    tableFooter: ');',
    inlineUnique: false,
    uniqueIndexSql: (name, table, column) =>
      `CREATE UNIQUE INDEX ${name} ON ${table} (${column}) EXCLUDE NULL KEYS;`,
    createIndex: (name, table, columns) => `CREATE INDEX ${name} ON ${table} (${columns});`
  },
  mysql: {
    integer: 'INT',
    euros: 'DECIMAL(12, 2)',
    real: 'DOUBLE',
    date: 'DATE',
    datetime: 'DATETIME',
    bool: 'BOOLEAN',
    text: (col) => (col.cleanliness === 'free_text' || col.listKind ? 'TEXT' : 'VARCHAR(255)'),
    createTable: (table) => `CREATE TABLE IF NOT EXISTS ${table} (`,
    tableFooter: ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;',
    inlineUnique: true,
    tableLevelFk: true,
    createIndex: (name, table, columns) => `CREATE INDEX ${name} ON ${table} (${columns});`
  }
}

function sqlType(col: CoreColumnContract, profile: DialectProfile): string {
  if (col.type === 'INTEGER') return profile.integer
  if (col.type === 'REAL') return col.format === 'euros' ? profile.euros : profile.real
  if (col.type === 'DATE') return profile.date
  if (col.type === 'DATETIME') return profile.datetime
  if (col.type === 'BOOL') return profile.bool
  return profile.text(col)
}

function sqlColumnDef(
  col: CoreColumnContract,
  table: CoreDataContract,
  profile: DialectProfile
): string {
  const parts = [col.name, sqlType(col, profile)]
  if (col.required) parts.push('NOT NULL')
  if (col.name === table.primaryKey) parts.push('PRIMARY KEY')
  if (col.unique && profile.inlineUnique) parts.push('UNIQUE')
  if (col.type === 'BOOL' && profile.boolCheck) {
    parts.push(`CHECK (${col.name} IN (0, 1))`)
  }
  // Seules les 3 énumérations closes sur v1.x sont contraintes en SQL ; `nature_du_lot`
  // est extensible en v1.x et doit tolérer les ajouts sans migration de schéma.
  if (col.enum && !col.enumExtensible) {
    const quoted = col.enum.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ')
    parts.push(`CHECK (${col.name} IN (${quoted}))`)
  }
  if (!profile.tableLevelFk && col.foreignKey && col.foreignKey.severity === 'ERROR') {
    parts.push(`REFERENCES ${col.foreignKey.table}(${col.foreignKey.column})`)
  }
  return `  ${parts.join(' ')}`
}

/** DDL SQLite des tables uniquement (sans index, pour chargement massif rapide suivi de `generateSqliteIndexDdl`). */
export function generateSqliteTableDdl(presentTables: ReadonlySet<DatastoreTable>): string {
  const profile = DIALECT_PROFILES.sqlite
  const lines: string[] = []
  for (const name of DDL_TABLE_ORDER) {
    if (!presentTables.has(name)) continue
    const table = CONTRACT_BY_TABLE.get(name)!
    lines.push(profile.createTable(table.table))
    lines.push(table.columns.map((col) => sqlColumnDef(col, table, profile)).join(',\n'))
    lines.push(profile.tableFooter)
  }
  return lines.join('\n')
}

/** DDL SQLite des index secondaires pour les tables présentes (exécuté après INSERT massif). */
export function generateSqliteIndexDdl(presentTables: ReadonlySet<DatastoreTable>): string {
  const profile = DIALECT_PROFILES.sqlite
  const lines: string[] = []
  for (const [indexName, table, columns] of DDL_INDEXES) {
    if (!presentTables.has(table)) continue
    lines.push(profile.createIndex(indexName, table, columns))
  }
  return lines.join('\n')
}

/** Génère un script DDL SQL exécutable pour les 7 dialectes pris en charge. */
function generateDdl(dialect: SqlDialect): string {
  const profile = DIALECT_PROFILES[dialect]
  const lines: string[] = [
    `-- Core Data HLM v${CORE_DATA_SPEC_VERSION} (${CORE_DATA_SPEC_RELEASE}) — DDL ${dialect}`,
    '-- Source unique : core-data-hlm.json (Apache-2.0)',
    `-- Ordre de chargement recommandé : ${DDL_TABLE_ORDER.join(', ')}`,
    ''
  ]

  if (profile.prologue) {
    lines.push(profile.prologue, '')
  }

  const uniqueIndexes: Array<{ name: string; table: string; column: string }> = []

  for (const name of DDL_TABLE_ORDER) {
    const table = CONTRACT_BY_TABLE.get(name)!
    const badge = table.required ? 'Requis' : 'Optionnel'
    lines.push(`-- ${table.filename} (${badge} — ${table.label})`)
    lines.push(profile.createTable(table.table))
    const defs = table.columns.map((col) => sqlColumnDef(col, table, profile))
    if (profile.tableLevelFk) {
      for (const col of table.columns) {
        if (col.foreignKey && col.foreignKey.severity === 'ERROR') {
          defs.push(
            `  FOREIGN KEY (${col.name}) REFERENCES ${col.foreignKey.table}(${col.foreignKey.column})`
          )
        }
      }
    }
    if (!profile.inlineUnique) {
      for (const col of table.columns) {
        if (col.unique) {
          uniqueIndexes.push({
            name: `uq_${table.table}_${col.name}`,
            table: table.table,
            column: col.name
          })
        }
      }
    }
    lines.push(defs.join(',\n'))
    lines.push(profile.tableFooter, '')
  }

  if (uniqueIndexes.length > 0 && profile.uniqueIndexSql) {
    lines.push('-- Index uniques filtrés hors NULL')
    for (const uq of uniqueIndexes) {
      lines.push(profile.uniqueIndexSql(uq.name, uq.table, uq.column))
    }
    lines.push('')
  }

  lines.push('-- Index recommandés sur les clés de jointure (03-modele.mdx)')
  for (const [indexName, table, columns] of DDL_INDEXES) {
    lines.push(profile.createIndex(indexName, table, columns))
  }
  lines.push('')

  return lines.join('\n')
}

const FRICTIONLESS_PATTERNS: Partial<Record<NonNullable<CoreColumnContract['format']>, string>> = {
  code_commune_insee: '^(\\d{5}|2[AB]\\d{3})$',
  mois_concerne: '^\\d{4}-(0[1-9]|1[0-2])$'
}

function toFrictionlessField(col: CoreColumnContract): Record<string, unknown> {
  let type: string
  let format: string | undefined
  let trueValues: string[] | undefined
  let falseValues: string[] | undefined

  if (col.type === 'INTEGER') {
    type = 'integer'
  } else if (col.type === 'REAL') {
    type = 'number'
  } else if (col.type === 'DATE') {
    type = 'date'
    format = '%Y-%m-%d'
  } else if (col.type === 'DATETIME') {
    type = 'datetime'
    format = 'any'
  } else if (col.type === 'BOOL') {
    type = 'boolean'
    trueValues = ['true', '1']
    falseValues = ['false', '0']
  } else {
    type = 'string'
  }

  const constraints: Record<string, unknown> = {}
  if (col.required) constraints['required'] = true
  if (col.unique) constraints['unique'] = true
  if (col.enum) constraints['enum'] = [...col.enum]
  if (col.min !== undefined) constraints['minimum'] = col.min
  if (col.exclusiveMin !== undefined) constraints['exclusiveMinimum'] = col.exclusiveMin
  const pattern = col.format ? FRICTIONLESS_PATTERNS[col.format] : undefined
  if (pattern) constraints['pattern'] = pattern

  const coreDataHlm: Record<string, unknown> = {
    cleanliness: col.cleanliness
  }
  if (col.dateClass) coreDataHlm['date_class'] = col.dateClass
  if (col.format) coreDataHlm['format'] = col.format
  if (col.listKind) coreDataHlm['list_kind'] = col.listKind
  if (col.enumExtensible) coreDataHlm['enum_extensible'] = true
  if (col.pii) coreDataHlm['pii'] = true
  if (col.openReference) coreDataHlm['open_reference'] = true

  return {
    name: col.name,
    type,
    ...(format ? { format } : {}),
    ...(trueValues ? { trueValues, falseValues } : {}),
    description: col.description,
    ...(Object.keys(constraints).length > 0 ? { constraints } : {}),
    core_data_hlm: coreDataHlm
  }
}

/** Projette `core-data-hlm.json` en Frictionless Data Package v2 (`datapackage.json`). */
function toFrictionlessDataPackage(): Record<string, unknown> {
  return {
    $schema: 'https://datapackage.org/profiles/2.0/datapackage.json',
    name: 'core-data-hlm',
    title: 'Core Data HLM',
    version: CORE_DATA_SPEC_RELEASE,
    licenses: [
      {
        name: CORE_DATA_RAW.license,
        path: 'https://www.apache.org/licenses/LICENSE-2.0'
      }
    ],
    recommended_ecriture_signs: RECOMMENDED_ECRITURE_SIGNS,
    resources: CORE_DATA_CONTRACT.map((table) => {
      const foreignKeys = table.columns
        .filter((col) => col.foreignKey && !col.listKind)
        .map((col) => ({
          fields: [col.name],
          reference: {
            resource: col.foreignKey!.table,
            fields: [col.foreignKey!.column]
          },
          severity: col.foreignKey!.severity
        }))

      return {
        name: table.table,
        path: table.filename,
        title: table.label,
        scheme: 'file',
        format: 'csv',
        mediatype: 'text/csv',
        encoding: CORE_DATA_RAW.wire_format.encoding,
        required: table.required,
        dialect: {
          delimiter: CORE_DATA_RAW.wire_format.delimiter,
          quoteChar: '"',
          doubleQuote: true,
          lineTerminator: '\n',
          header: true
        },
        schema: {
          missingValues: [CORE_DATA_RAW.wire_format.null_value],
          primaryKey: [table.primaryKey],
          ...(foreignKeys.length > 0 ? { foreignKeys } : {}),
          fields: table.columns.map(toFrictionlessField)
        }
      }
    })
  }
}

export function formatSchemaTarget(target: SchemaTarget): string {
  if (target === 'core') return `${JSON.stringify(CORE_DATA_RAW, null, 2)}\n`
  if (target === 'datapackage') return `${JSON.stringify(toFrictionlessDataPackage(), null, 2)}\n`
  return generateDdl(target)
}
