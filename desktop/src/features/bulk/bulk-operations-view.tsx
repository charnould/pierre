import type * as Bulk from '@pierre/shared/bulk-operations'
import { lastBulkOperationEdit } from '@pierre/shared/bulk-operations'
import { useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { BulkEditor } from '@/features/bulk/components/bulk-editor'
import {
  BulkOperationsList,
  type BulkOperationSortKey
} from '@/features/bulk/components/bulk-operations-list'
import { BulkReports } from '@/features/bulk/components/bulk-reports'
import { serverApi } from '@/shared/api'
import { ModuleGate } from '@/shared/components/module-gate'
import { Spinner } from '@/shared/components/ui/spinner'
import { useDirectoryFilterSort } from '@/shared/hooks/use-directory-filter-sort'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import { compareLocale, timeOrFallback } from '@/shared/lib/sort-directory'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'

type BulkView =
  | { kind: 'list' }
  | {
      kind: 'edit'
      key: string
      record: Bulk.BulkOperationRecord | null
      loading?: boolean
    }
  | { kind: 'reports'; id: string }

function compareOps(
  a: Bulk.BulkOperationSummary,
  b: Bulk.BulkOperationSummary,
  key: BulkOperationSortKey
) {
  if (key === 'name_asc') return compareLocale(a.name, b.name)
  const desc = key.endsWith('_desc')
  const fb = desc ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY
  function ts(r: Bulk.BulkOperationSummary) {
    return timeOrFallback(
      key.startsWith('modified_') ? lastBulkOperationEdit(r.edits)?.at : r.lastRunAt,
      fb
    )
  }
  return (desc ? ts(b) - ts(a) : ts(a) - ts(b)) || compareLocale(a.name, b.name)
}

export function BulkOperationsView(p: {
  hidden: boolean
  settings: Settings
  userLogin: string
  notifications: NotificationsApi
}) {
  const [view, setView] = useState<BulkView>({ kind: 'list' })
  const detailReq = useRef(0)
  const url = p.settings.url ?? ''

  const dir = usePolledDirectory<Bulk.BulkOperationSummary>({
    scopeKey: authenticatedScopeKey(p.settings.url, p.userLogin),
    enabled: !p.hidden && view.kind === 'list',
    fetcher: async () => {
      if (!url || !serverApi.getBulkOperations) return null
      const res = await serverApi.getBulkOperations({ url })
      return res ? [...new Map(res.data.map((r) => [r.id, r])).values()] : null
    }
  })

  const list = useDirectoryFilterSort<Bulk.BulkOperationSummary, BulkOperationSortKey>({
    items: dir.items,
    defaultSort: 'modified_desc',
    matchesQuery: (r, q) =>
      [r.name, r.description, lastBulkOperationEdit(r.edits)?.by ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    compare: compareOps
  })

  const reportsOp =
    view.kind === 'reports' ? (dir.items.find((r) => r.id === view.id) ?? null) : null
  function closeToList() {
    detailReq.current += 1
    setView({ kind: 'list' })
  }

  async function handleSelect(row: Bulk.BulkOperationSummary) {
    if ('definition' in row) {
      setView({
        kind: 'edit',
        key: row.id,
        record: row as Bulk.BulkOperationRecord
      })
      return
    }
    setView({ kind: 'edit', key: row.id, record: null, loading: true })
    const req = ++detailReq.current
    const res = await serverApi.getBulkOperation({ url, id: row.id })
    if (req === detailReq.current) {
      setView(res ? { kind: 'edit', key: row.id, record: res.data } : { kind: 'list' })
    }
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        p.hidden ? 'hidden' : 'flex'
      )}
    >
      {reportsOp && url ? (
        <BulkReports
          url={url}
          operation={reportsOp}
          userLogin={p.userLogin}
          notifications={p.notifications}
          onBack={closeToList}
        />
      ) : view.kind === 'edit' && view.loading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Spinner aria-label="Chargement de la campagne" />
        </div>
      ) : view.kind === 'edit' && url ? (
        <ModuleGate entry="repayment">
          <BulkEditor
            key={view.key}
            url={url}
            record={view.record}
            onBack={closeToList}
            onSaved={(row) => {
              setView((prev) => (prev.kind === 'edit' ? { ...prev, record: row } : prev))
              dir.setItems((cur) => [row, ...cur.filter((i) => i.id !== row.id)])
            }}
            onArchived={closeToList}
          />
        </ModuleGate>
      ) : p.hidden ? null : (
        <BulkOperationsList
          url={url}
          bulkOperations={list.items}
          totalCount={dir.items.length}
          loading={dir.loading}
          query={list.query}
          onQueryChange={list.setQuery}
          sortKey={list.sortKey}
          onSortKeyChange={list.setSortKey}
          selectedId={view.kind === 'edit' ? (view.record?.id ?? null) : null}
          onSelect={(row) => void handleSelect(row)}
          onOpenReports={(row) => {
            detailReq.current += 1
            setView({ kind: 'reports', id: row.id })
          }}
          onNew={() => setView({ kind: 'edit', key: 'new', record: null })}
        />
      )}
    </div>
  )
}
