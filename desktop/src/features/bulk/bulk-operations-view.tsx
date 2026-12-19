import { useMemo, useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { BulkEditor } from '@/features/bulk/components/bulk-editor'
import { BulkOperationsList } from '@/features/bulk/components/bulk-operations-list'
import { BulkReports } from '@/features/bulk/components/bulk-reports'
import {
  type BulkOperationSortKey,
  DEFAULT_BULK_OPERATION_SORT,
  matchesBulkOperationSearch,
  sortBulkOperations
} from '@/features/bulk/lib/sort-bulk-operations'
import { serverApi } from '@/shared/api'
import { ModuleGate } from '@/shared/components/module-gate'
import { Spinner } from '@/shared/components/ui/spinner'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import { cn } from '@/shared/lib/utils'
import type { BulkOperationRecord, BulkOperationSummary } from '@/shared/types/bulk-operations'
import type { Settings } from '@/shared/types/settings'

type BulkOperationsViewProps = {
  hidden: boolean
  settings: Settings
  userLogin: string
  notifications: NotificationsApi
}

export function BulkOperationsView({
  hidden,
  settings,
  userLogin,
  notifications
}: BulkOperationsViewProps) {
  const [selectedBulkOperationId, setSelectedBulkOperationId] = useState<string | null>(null)
  const [selectedBulkOperation, setSelectedBulkOperation] = useState<BulkOperationRecord | null>(
    null
  )
  const [loadingBulkOperation, setLoadingBulkOperation] = useState(false)
  const [isCreatingBulkOperation, setIsCreatingBulkOperation] = useState(false)
  const [reportsBulkOperationId, setReportsBulkOperationId] = useState<string | null>(null)
  const [bulkOperationQuery, setBulkOperationQuery] = useState('')
  const [bulkOperationSortKey, setBulkOperationSortKey] = useState<BulkOperationSortKey>(
    DEFAULT_BULK_OPERATION_SORT
  )
  const detailRequest = useRef(0)

  const editingBulkOperation = isCreatingBulkOperation || selectedBulkOperationId !== null
  const showingBulkReports = reportsBulkOperationId !== null

  const {
    items: bulkOperations,
    loading,
    setItems: setBulkOperations
  } = usePolledDirectory<BulkOperationSummary>({
    scopeKey: authenticatedScopeKey(settings.url, userLogin),
    enabled: !hidden && !editingBulkOperation && !showingBulkReports,
    fetcher: async () => {
      if (!settings.url || !serverApi.getBulkOperations) return null
      const res = await serverApi.getBulkOperations({ url: settings.url })
      return res ? [...new Map(res.data.map((row) => [row.id, row])).values()] : null
    }
  })

  const normalizedBulkOperationQuery = bulkOperationQuery.trim().toLowerCase()
  const filteredBulkOperations = useMemo(() => {
    const rows = normalizedBulkOperationQuery
      ? bulkOperations.filter((row) =>
          matchesBulkOperationSearch(row, normalizedBulkOperationQuery)
        )
      : bulkOperations
    return sortBulkOperations(rows, bulkOperationSortKey)
  }, [bulkOperationSortKey, bulkOperations, normalizedBulkOperationQuery])

  const reportsBulkOperation =
    bulkOperations.find((row) => row.id === reportsBulkOperationId) ?? null

  function closeBulkEditor() {
    detailRequest.current += 1
    setSelectedBulkOperationId(null)
    setSelectedBulkOperation(null)
    setLoadingBulkOperation(false)
    setIsCreatingBulkOperation(false)
  }

  function closeBulkReports() {
    setReportsBulkOperationId(null)
  }

  async function handleSelectBulkOperation(row: BulkOperationSummary) {
    setReportsBulkOperationId(null)
    setIsCreatingBulkOperation(false)
    setSelectedBulkOperationId(row.id)
    if ('definition' in row) {
      setSelectedBulkOperation(row as BulkOperationRecord)
      setLoadingBulkOperation(false)
      return
    }
    setSelectedBulkOperation(null)
    setLoadingBulkOperation(true)
    const request = ++detailRequest.current
    const response = await serverApi.getBulkOperation({
      url: settings.url ?? '',
      id: row.id
    })
    if (request !== detailRequest.current) return
    setLoadingBulkOperation(false)
    if (!response) {
      setSelectedBulkOperationId(null)
      return
    }
    setSelectedBulkOperation(response.data)
  }

  function handleNewBulkOperation() {
    setReportsBulkOperationId(null)
    setSelectedBulkOperationId(null)
    setSelectedBulkOperation(null)
    setIsCreatingBulkOperation(true)
  }

  function handleOpenBulkReports(row: BulkOperationSummary) {
    detailRequest.current += 1
    setSelectedBulkOperationId(null)
    setSelectedBulkOperation(null)
    setIsCreatingBulkOperation(false)
    setReportsBulkOperationId(row.id)
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {reportsBulkOperation && settings.url ? (
        <BulkReports
          url={settings.url}
          operation={reportsBulkOperation}
          userLogin={userLogin}
          notifications={notifications}
          onBack={closeBulkReports}
        />
      ) : loadingBulkOperation ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Spinner aria-label="Chargement du traitement" />
        </div>
      ) : editingBulkOperation &&
        settings.url &&
        (isCreatingBulkOperation || selectedBulkOperation) ? (
        <ModuleGate entry="repayment">
          <BulkEditor
            url={settings.url}
            record={isCreatingBulkOperation ? null : selectedBulkOperation}
            onBack={closeBulkEditor}
            onSaved={(row) => {
              setIsCreatingBulkOperation(false)
              setSelectedBulkOperationId(row.id)
              setSelectedBulkOperation(row)
              setBulkOperations((current) => {
                const without = current.filter((item) => item.id !== row.id)
                return [row, ...without]
              })
            }}
            onArchived={closeBulkEditor}
          />
        </ModuleGate>
      ) : hidden ? null : (
        <div className="flex min-h-0 w-full min-w-0 flex-1 scroll-pb-4 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-6">
          <BulkOperationsList
            url={settings.url ?? ''}
            bulkOperations={filteredBulkOperations}
            loading={loading}
            query={bulkOperationQuery}
            normalizedQuery={normalizedBulkOperationQuery}
            onQueryChange={setBulkOperationQuery}
            sortKey={bulkOperationSortKey}
            onSortKeyChange={setBulkOperationSortKey}
            selectedId={selectedBulkOperationId}
            onSelect={handleSelectBulkOperation}
            onOpenReports={handleOpenBulkReports}
            onNew={handleNewBulkOperation}
          />
        </div>
      )}
    </div>
  )
}
