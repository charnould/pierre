import { Database } from 'bun:sqlite'

import { z } from 'zod'

import {
  BULK_SOURCES,
  type BulkOperationDefinition,
  type BulkOperationQueryDefinition
} from '../../../shared/bulk-operations'
import { richRcsGraphIssues } from '../../../shared/bulk-rich-rcs'
import type { LedgerColumnMeta } from '../../../shared/ledger'
import { caseStatesCte } from '../activities/rows'
import {
  BAUX_TABLE,
  COMMUNES_TABLE,
  CONTACTS_TABLE,
  CORE_ECRITURES_COLUMNS,
  ECRITURES_TABLE,
  PATRIMOINE_TABLE
} from '../ledger/schema'
import { buildLedgerViewSql } from '../ledger/view'
import { moduleActions, repaymentReady } from '../setup-store'

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

export class BulkQueryError extends Error {
  readonly code: 'invalid_query' | 'not_implemented'

  constructor(message: string, code: 'invalid_query' | 'not_implemented' = 'invalid_query') {
    super(message)
    this.code = code
    this.name = 'BulkQueryError'
  }
}

const AmountRangeSchema = z
  .object({
    from: z.string().optional(),
    to: z.string().optional()
  })
  .strict()

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry: unknown): entry is string => typeof entry === 'string')
    : []
}

function repaymentCatalog() {
  const repayment = repaymentReady()
  const actions = moduleActions('impayes')
  return {
    buckets: new Set(strings(repayment?.phases)),
    tags: new Set(strings(repayment?.tags)),
    actions: new Set([...actions.dossier, ...actions.lot])
  }
}

const QueryAudienceSchema = {
  source: z.enum(BULK_SOURCES),
  requiredBuckets: z.array(z.string().trim().min(1)),
  requiredActions: z.array(z.string().trim().min(1)),
  requiredTags: z.array(z.string().trim().min(1)),
  excludedTags: z.array(z.string().trim().min(1)),
  amountRange: AmountRangeSchema.optional(),
  unpaidMonthsRange: AmountRangeSchema.optional()
}

const PlaceholderBindingsSchema = z.record(
  z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  z.string().trim().min(1)
)

const TextStepSchema = z
  .object({
    medium: z.enum(['rcs', 'sms']),
    action: z.string().trim().min(1),
    body: z.string(),
    placeholderBindings: PlaceholderBindingsSchema
  })
  .strict()

const SubjectStepSchema = z
  .object({
    medium: z.enum(['email', 'lre']),
    action: z.string().trim().min(1),
    subject: z.string(),
    body: z.string(),
    placeholderBindings: PlaceholderBindingsSchema
  })
  .strict()

const DocxStepSchema = z
  .object({
    medium: z.enum(['courrier', 'lrar']),
    action: z.string().trim().min(1),
    filename: z.string(),
    fileBase64: z.string(),
    placeholders: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/)),
    placeholderBindings: PlaceholderBindingsSchema,
    summary: z.string().trim().max(500)
  })
  .strict()
  .superRefine((step, ctx) => {
    if (new Set(step.placeholders).size !== step.placeholders.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['placeholders'],
        message: 'Placeholders dupliqués'
      })
    }
    if (
      [...step.placeholders].toSorted().some((value, index) => value !== step.placeholders[index])
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['placeholders'],
        message: 'Placeholders non triés'
      })
    }
    const filename = step.filename.trim()
    const fileBase64 = step.fileBase64.trim()
    if (!filename && !fileBase64) return
    if (!filename || !/\.docx$/i.test(filename)) {
      ctx.addIssue({
        code: 'custom',
        path: ['filename'],
        message: 'Nom de fichier Word invalide'
      })
    }
    if (!fileBase64) {
      ctx.addIssue({
        code: 'custom',
        path: ['fileBase64'],
        message: 'Fichier Word manquant'
      })
      return
    }
    let bytes: Uint8Array
    try {
      bytes = Uint8Array.fromBase64(fileBase64)
    } catch {
      bytes = new Uint8Array()
    }
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(fileBase64) || bytes.toBase64() !== fileBase64) {
      ctx.addIssue({
        code: 'custom',
        path: ['fileBase64'],
        message: 'Base64 invalide'
      })
    } else {
      if (bytes.byteLength > 1_000_000) {
        ctx.addIssue({
          code: 'custom',
          path: ['fileBase64'],
          message: 'DOCX trop volumineux'
        })
      }
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        ctx.addIssue({
          code: 'custom',
          path: ['fileBase64'],
          message: 'Signature DOCX invalide'
        })
      }
    }
  })

const SimpleDeliveryStepSchema = z.discriminatedUnion('medium', [
  TextStepSchema,
  SubjectStepSchema,
  DocxStepSchema
])

const RichRcsNodeSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    body: z.string().trim().min(1),
    richContent: z.record(z.string(), z.unknown()),
    transitions: z.record(
      z.string(),
      z
        .string()
        .regex(/^[a-z][a-z0-9_]*$/)
        .nullable()
    )
  })
  .strict()

const DeliverySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('fallback'),
      steps: z.array(SimpleDeliveryStepSchema).min(1).max(6)
    })
    .strict()
    .superRefine((delivery, ctx) => {
      const media = delivery.steps.map((step) => step.medium)
      if (new Set(media).size !== media.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps'],
          message: 'Delivery media must be unique'
        })
      }
    }),
  z
    .object({
      kind: z.literal('rich_rcs'),
      action: z.string().trim().min(1),
      nodes: z.array(RichRcsNodeSchema).min(1),
      placeholderBindings: PlaceholderBindingsSchema,
      replyTimeoutHours: z.number().int().min(1).max(720).default(72)
    })
    .strict()
    .superRefine((delivery, ctx) => {
      for (const message of richRcsGraphIssues(delivery.nodes)) {
        ctx.addIssue({ code: 'custom', path: ['nodes'], message })
      }
    })
])

function parseBound(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') return null
  const value = Number(raw.trim().replace(',', '.'))
  return Number.isFinite(value) ? value : Number.NaN
}

function validateAudience(
  definition: z.infer<z.ZodObject<typeof QueryAudienceSchema>>,
  ctx: z.RefinementCtx
): void {
  for (const key of [
    'requiredBuckets',
    'requiredActions',
    'requiredTags',
    'excludedTags'
  ] as const) {
    const seen = new Set<string>()
    definition[key].forEach((tag, index) => {
      const catalog = repaymentCatalog()
      const values =
        key === 'requiredBuckets'
          ? catalog.buckets
          : key === 'requiredActions'
            ? catalog.actions
            : catalog.tags
      const label =
        key === 'requiredBuckets' ? 'Phase' : key === 'requiredActions' ? 'Action' : 'Tag'
      if (!values.has(tag)) {
        ctx.addIssue({
          code: 'custom',
          path: [key, index],
          message: `${label} ${label === 'Tag' ? 'inconnu' : 'inconnue'} : ${tag}`
        })
      }
      if (seen.has(tag)) {
        ctx.addIssue({
          code: 'custom',
          path: [key, index],
          message: `${label} ${label === 'Tag' ? 'dupliqué' : 'dupliquée'} : ${tag}`
        })
      }
      seen.add(tag)
    })
  }
  definition.requiredTags.forEach((tag, index) => {
    if (definition.excludedTags.includes(tag)) {
      ctx.addIssue({
        code: 'custom',
        path: ['requiredTags', index],
        message: `Tag à la fois requis et exclu : ${tag}`
      })
    }
  })
  for (const key of ['amountRange', 'unpaidMonthsRange'] as const) {
    const range = definition[key]
    if (!range) continue
    const from = parseBound(range.from)
    const to = parseBound(range.to)
    if (Number.isNaN(from)) {
      ctx.addIssue({
        code: 'custom',
        path: [key, 'from'],
        message: 'Borne non finie'
      })
    }
    if (Number.isNaN(to)) {
      ctx.addIssue({
        code: 'custom',
        path: [key, 'to'],
        message: 'Borne non finie'
      })
    }
    if (from != null && to != null && !Number.isNaN(from) && !Number.isNaN(to) && from > to) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: 'La borne minimale doit être inférieure ou égale à la borne maximale'
      })
    }
  }
}

export const BulkOperationQueryDefinitionSchema = z
  .object(QueryAudienceSchema)
  .strict()
  .superRefine(validateAudience)

export const BulkOperationDefinitionSchema = z
  .object({
    ...QueryAudienceSchema,
    bucketId: z.string().trim().min(1),
    delivery: DeliverySchema,
    notifyManager: z.boolean()
  })
  .strict()
  .superRefine((definition, ctx) => {
    validateAudience(definition, ctx)
    if (!repaymentCatalog().buckets.has(definition.bucketId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['bucketId'],
        message: `Phase inconnue : ${definition.bucketId}`
      })
    }
    const actions =
      definition.delivery.kind === 'rich_rcs'
        ? [definition.delivery.action]
        : definition.delivery.steps.map((step) => step.action)
    for (const action of actions) {
      if (!repaymentCatalog().actions.has(action)) {
        ctx.addIssue({
          code: 'custom',
          path: ['delivery'],
          message: `Action inconnue : ${action}`
        })
      }
    }
  }) as unknown as z.ZodType<BulkOperationDefinition>

function quoteIdent(name: string): string {
  if (!IDENTIFIER.test(name)) throw new BulkQueryError(`Identifiant invalide : ${name}`)
  return `"${name}"`
}

function tableExists(db: Database, table: string): boolean {
  const row = db
    .query<{ n: number }, [string]>(
      `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?`
    )
    .get(table)
  return (row?.n ?? 0) > 0
}

function tableColumns(db: Database, table: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quoteIdent(table)})`)
      .all()
      .map((row) => row.name)
  )
}

export type CompiledQuery = {
  sql: string
  params: Array<string | number>
}

export function compileQuery(
  definition: BulkOperationQueryDefinition,
  existingColumns: Set<string>,
  hasContacts = false,
  bauxColumns = new Set<string>(),
  patrimoineColumns = new Set<string>(),
  hasCases = true,
  hasCommunes = false
): CompiledQuery {
  const parsed = BulkOperationQueryDefinitionSchema.parse({
    source: definition.source,
    requiredBuckets: definition.requiredBuckets,
    requiredActions: definition.requiredActions,
    requiredTags: definition.requiredTags,
    excludedTags: definition.excludedTags,
    amountRange: definition.amountRange,
    unpaidMonthsRange: definition.unpaidMonthsRange
  })
  for (const required of CORE_ECRITURES_COLUMNS) {
    if (!existingColumns.has(required)) {
      throw new BulkQueryError(`La table ${ECRITURES_TABLE} n’a pas de colonne ${required}`)
    }
  }

  function toMeta(columns: Set<string>): LedgerColumnMeta[] {
    return [...columns].map((name) => ({ name, type: 'TEXT' }))
  }
  const ledgerSql = buildLedgerViewSql(
    toMeta(bauxColumns),
    toMeta(patrimoineColumns),
    hasContacts,
    hasCommunes
  )
  const params: Array<string | number> = []
  const where: string[] = []
  const from = parseBound(parsed.amountRange?.from)
  const to = parseBound(parsed.amountRange?.to)
  if (from != null) {
    where.push('ledger.solde_locataire >= ?')
    params.push(from)
  }
  if (to != null) {
    where.push('ledger.solde_locataire <= ?')
    params.push(to)
  }

  const monthsFrom = parseBound(parsed.unpaidMonthsRange?.from)
  const monthsTo = parseBound(parsed.unpaidMonthsRange?.to)
  if (monthsFrom != null) {
    where.push('ledger.ratio_dette_loyer >= ?')
    params.push(monthsFrom)
  }
  if (monthsTo != null) {
    where.push('ledger.ratio_dette_loyer <= ?')
    params.push(monthsTo)
  }

  const usesTags = parsed.requiredTags.length > 0 || parsed.excludedTags.length > 0
  let casesCte = ''
  let casesJoin = ''
  if (usesTags) {
    if (hasCases) {
      casesCte = `WITH ${caseStatesCte('impayes')}\n`
      casesJoin = `\nLEFT JOIN case_states c ON c.id_dossier = ledger.id_bail`
      for (const tag of parsed.requiredTags) {
        where.push(
          `EXISTS (SELECT 1 FROM json_each(COALESCE(c.etiquettes, '[]')) tag WHERE tag.value = ?)`
        )
        params.push(tag)
      }
      for (const tag of parsed.excludedTags) {
        where.push(
          `NOT EXISTS (SELECT 1 FROM json_each(COALESCE(c.etiquettes, '[]')) tag WHERE tag.value = ?)`
        )
        params.push(tag)
      }
    } else if (parsed.requiredTags.length > 0) {
      where.push('0 = 1')
    }
  }

  const sql = `${casesCte}SELECT ledger.*
FROM (${ledgerSql}) ledger${casesJoin}${where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''}`
  return { sql, params }
}

export function executeQuery(db: Database, compiled: CompiledQuery): Record<string, unknown>[] {
  const rows = db
    .query<Record<string, unknown>, Array<string | number>>(compiled.sql)
    .all(...compiled.params)
  const seen = new Set<string>()
  for (const row of rows) {
    const id = row['id_bail']
    if (typeof id !== 'string' || id.trim() === '') {
      throw new BulkQueryError('Chaque ligne doit porter un id_bail')
    }
    if (seen.has(id)) {
      throw new BulkQueryError('La requête doit retourner un id_bail unique par ligne')
    }
    seen.add(id)
  }
  return rows
}

export function compileForDb(
  db: Database,
  definition: BulkOperationQueryDefinition | BulkOperationDefinition
): CompiledQuery {
  if (definition.source !== 'ecritures_locataires') {
    throw new BulkQueryError(`Source non implémentée : ${definition.source}`, 'not_implemented')
  }
  if (!tableExists(db, ECRITURES_TABLE)) {
    throw new BulkQueryError(`Table absente du datastore : ${ECRITURES_TABLE}`)
  }
  return compileQuery(
    definition,
    tableColumns(db, ECRITURES_TABLE),
    tableExists(db, CONTACTS_TABLE),
    tableExists(db, BAUX_TABLE) ? tableColumns(db, BAUX_TABLE) : new Set<string>(),
    tableExists(db, PATRIMOINE_TABLE) ? tableColumns(db, PATRIMOINE_TABLE) : new Set<string>(),
    tableExists(db, 'activites'),
    tableExists(db, COMMUNES_TABLE)
  )
}
