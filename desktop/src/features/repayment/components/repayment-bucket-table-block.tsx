import { Plus } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'

import {
  BoardCanvas,
  BoardStatusLine,
  type BoardTabItem,
  BoardToolbarActions
} from '@/shared/components/board/board-surface'
import { BoardTable } from '@/shared/components/table/board-table'
import { Button } from '@/shared/components/ui/button'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import {
  type ColumnValuesUpdater,
  useRepaymentTableFilters,
  useRepaymentTablePreferences
} from '../hooks/use-repayment-table-preferences'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { formatEuro } from '../lib/format-repayment'
import type { RepaymentBucketId } from '../lib/repayment-bucket'
import { filterRepaymentRows } from '../lib/repayment-column-filters'
import type { TenantLastAction } from '../lib/repayment-last-action'
import type { RepaymentRowSignal } from '../lib/repayment-row-signal'
import {
  pinLockedRepaymentColumns,
  togglableRepaymentColumnIds
} from '../lib/repayment-table-columns'
import { buildRepaymentColumns } from './repayment-columns'

const getRepaymentRowId = (row: TenantRepaymentRow) => row.id_bail

type RepaymentBucketTableBlockProps = {
  tabs: readonly BoardTabItem[]
  bucket: RepaymentBucketId
  onBucketChange: (bucket: RepaymentBucketId) => void
  bucketRows: TenantRepaymentRow[]
  ledgerColumnIds: readonly string[]
  selectedId: string | null
  loading: boolean
  onRefresh: () => void
  onCreateCaseFile: () => void
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (updater: ColumnValuesUpdater) => void
  onRowClick: (row: TenantRepaymentRow) => void
  onRowHover?: (row: TenantRepaymentRow) => void
  getBucket: (row: TenantRepaymentRow) => RepaymentBucketId
  getLastAction: (row: TenantRepaymentRow) => TenantLastAction | null
  getRowSignal: (row: TenantRepaymentRow) => RepaymentRowSignal | null
  selectionDock?: ReactNode
}

export function RepaymentBucketTableBlock({
  tabs,
  bucket,
  onBucketChange,
  bucketRows,
  ledgerColumnIds,
  selectedId,
  loading,
  onRefresh,
  onCreateCaseFile,
  columnValues,
  onColumnValuesChange,
  onRowClick,
  onRowHover,
  getBucket,
  getLastAction,
  getRowSignal,
  selectionDock
}: RepaymentBucketTableBlockProps) {
  const orgUsersVersion = useOrgUsersVersion()
  const {
    columnFilters,
    setColumnFilters,
    columnSorting,
    setColumnSorting,
    hasActiveColumnFilters,
    hasActiveColumnSorting,
    clearColumnFilters,
    clearColumnSorting
  } = useRepaymentTableFilters(bucket)

  const {
    activeColumnIds,
    columnOrder,
    setColumnOrder,
    columnSizing,
    setColumnSizing,
    columnVisibility,
    setColumnVisibility,
    pinnedColumns,
    setPinnedColumns,
    toggleColumnVisibility
  } = useRepaymentTablePreferences(ledgerColumnIds, bucket)

  const filterGetters = useMemo(() => ({ getBucket, getLastAction }), [getBucket, getLastAction])

  const filteredRows = useMemo(
    () => filterRepaymentRows(bucketRows, columnFilters, filterGetters),
    [bucketRows, columnFilters, filterGetters]
  )
  const visibleRowIds = useMemo(() => filteredRows.map(getRepaymentRowId), [filteredRows])
  const tableColumnOrder = useMemo(
    () => pinLockedRepaymentColumns(columnOrder, activeColumnIds),
    [columnOrder, activeColumnIds]
  )

  const columns = useMemo(() => {
    if (orgUsersVersion < 0) return []
    return buildRepaymentColumns({
      allRows: bucketRows,
      activeColumnIds,
      visibleRowIds,
      columnFilters,
      onColumnFiltersChange: setColumnFilters,
      columnValues,
      onColumnValuesChange,
      getBucket,
      getLastAction,
      getRowSignal
    })
  }, [
    bucketRows,
    activeColumnIds,
    visibleRowIds,
    columnFilters,
    setColumnFilters,
    columnValues,
    onColumnValuesChange,
    getBucket,
    getLastAction,
    getRowSignal,
    orgUsersVersion
  ])

  const countLabel = `${bucketRows.length} dossier${bucketRows.length === 1 ? '' : 's'}`
  const totalBalance = useMemo(
    () => bucketRows.reduce((sum, row) => sum + row.solde_locataire, 0),
    [bucketRows]
  )
  const phaseEmpty = bucketRows.length === 0
  const filteredEmpty = !phaseEmpty && filteredRows.length === 0
  const togglableIds = useMemo(
    () => togglableRepaymentColumnIds(activeColumnIds),
    [activeColumnIds]
  )

  const actions = (
    <BoardToolbarActions
      summary={
        !phaseEmpty ? (
          <span className="text-muted-foreground pe-1 text-xs tabular-nums">
            {filteredRows.length !== bucketRows.length
              ? `${filteredRows.length} / ${countLabel} · ${formatEuro(totalBalance)}`
              : `${countLabel} · ${formatEuro(totalBalance)}`}
          </span>
        ) : null
      }
      hasActiveFilters={hasActiveColumnFilters}
      onClearFilters={clearColumnFilters}
      hasActiveSorting={hasActiveColumnSorting}
      onClearSorting={clearColumnSorting}
      columnIds={togglableIds}
      isColumnVisible={(columnId) => columnVisibility[columnId] !== false}
      onToggleColumn={toggleColumnVisibility}
      loading={loading}
      onRefresh={onRefresh}
    >
      <Button type="button" size="sm" onClick={onCreateCaseFile}>
        <Plus data-icon="inline-start" />
        Créer un dossier
      </Button>
    </BoardToolbarActions>
  )

  return (
    <BoardCanvas
      tabs={tabs}
      activeTab={bucket}
      onTabChange={onBucketChange}
      actions={actions}
      selectionDock={selectionDock}
    >
      {(scrollRef) =>
        phaseEmpty ? (
          <BoardStatusLine>Aucun dossier dans cette phase.</BoardStatusLine>
        ) : filteredEmpty ? (
          <BoardStatusLine>Aucun dossier ne correspond aux filtres.</BoardStatusLine>
        ) : (
          <BoardTable
            rows={filteredRows}
            columns={columns}
            getRowId={getRepaymentRowId}
            columnOrder={tableColumnOrder}
            onColumnOrderChange={setColumnOrder}
            columnSizing={columnSizing}
            onColumnSizingChange={setColumnSizing}
            columnVisibility={columnVisibility}
            onColumnVisibilityChange={setColumnVisibility}
            pinnedColumns={pinnedColumns}
            onPinnedColumnsChange={setPinnedColumns}
            columnSorting={columnSorting}
            onColumnSortingChange={setColumnSorting}
            selectedId={selectedId}
            onRowClick={onRowClick}
            onRowHover={onRowHover}
            emptyMessage="Aucun dossier dans cette phase."
            scrollRef={scrollRef}
          />
        )
      }
    </BoardCanvas>
  )
}
