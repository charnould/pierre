import type * as Bulk from '@pierre/shared/bulk-operations'
import { emptyBulkOperationDefinition } from '@pierre/shared/bulk-operations'
import type { LedgerColumnMeta } from '@pierre/shared/ledger'

import { defaultRepaymentPhase } from '@/features/repayment/lib/repayment-bucket'
import { serverApi } from '@/shared/api'

export type BulkDraft = {
  name: string
  description: string
  definition: Bulk.BulkOperationDefinition
  reportsToKeep: string
}

export function bulkOperationWriteBody(d: BulkDraft) {
  return {
    name: d.name.trim(),
    description: d.description,
    definition: d.definition,
    reportsToKeep: Number(d.reportsToKeep)
  }
}

export function reportsToKeepError(v: string) {
  return Number.isInteger(Number(v)) && Number(v) >= 1
    ? null
    : 'Saisissez un nombre entier supérieur ou égal à 1.'
}

export function nextBulkOperationCommandId(
  cur: string | null,
  create: () => string = () => crypto.randomUUID()
) {
  return cur ?? create()
}

export function draftFromRecord(r: Bulk.BulkOperationRecord | null): BulkDraft {
  return r
    ? {
        name: r.name,
        description: r.description,
        definition: r.definition,
        reportsToKeep: String(r.reportsToKeep)
      }
    : {
        name: '',
        description: '',
        definition: {
          ...emptyBulkOperationDefinition(),
          bucketId: defaultRepaymentPhase()
        },
        reportsToKeep: '10'
      }
}

export function reconcilePlaceholderBindings(
  placeholders: string[],
  bindings: Record<string, string>
): Record<string, string> {
  return Object.fromEntries(placeholders.map((p) => [p, bindings[p] ?? '']))
}

export async function loadPlaceholderColumnItems(
  url: string,
  getLedger:
    | ((p: {
        url: string
        limit: number
      }) => Promise<{ meta: { columns: LedgerColumnMeta[] } } | null>)
    | undefined = serverApi.getLedgerMeta
): Promise<Array<{ value: string; label: string }>> {
  const res = getLedger ? await getLedger({ url, limit: 1 }) : null
  if (!res?.meta?.columns) throw new Error('Impossible de charger les colonnes disponibles.')
  const seen = new Set(['date_du_jour'])
  return [
    { value: 'date_du_jour', label: 'Date du jour (date_du_jour)' },
    ...res.meta.columns.flatMap(({ name }) =>
      name && !seen.has(name) && seen.add(name) ? [{ value: name, label: name }] : []
    )
  ]
}

export function restrictBindingsToColumns(
  definition: Bulk.BulkOperationDefinition,
  columns: ReadonlySet<string>
): Bulk.BulkOperationDefinition {
  if (definition.delivery.kind !== 'fallback') return definition
  const steps = definition.delivery.steps.map((step) => ({
    ...step,
    placeholderBindings: Object.fromEntries(
      Object.entries(step.placeholderBindings).map(([p, c]) => [p, columns.has(c) ? c : ''])
    )
  })) as [Bulk.SimpleDeliveryStep, ...Bulk.SimpleDeliveryStep[]]
  return { ...definition, delivery: { ...definition.delivery, steps } }
}
