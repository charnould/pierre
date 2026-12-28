import type { TicketRow } from '@pierre/shared/tickets'
import type { SortingState, Updater } from '@tanstack/react-table'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useReducer, useRef, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { useActivityRailContextTarget } from '@/features/activity/lib/activity-rail-context'
import { TicketReclamationDrawer } from '@/features/tickets/components/ticket-reclamation-drawer'
import { buildTicketsColumns } from '@/features/tickets/components/tickets-columns'
import { useTickets } from '@/features/tickets/hooks/use-tickets'
import { resolveTicketBucket, ticketBucketOptions } from '@/features/tickets/lib/ticket-bucket'
import {
  canonicalizeTicketTags,
  ticketRowTags,
  ticketTagOptions
} from '@/features/tickets/lib/ticket-tags'
import { BoardSelectionProvider } from '@/shared/components/board/board-selection'
import * as surface from '@/shared/components/board/board-surface'
import * as bulkDlg from '@/shared/components/board/case-bulk-action-dialog'
import { ModuleGate } from '@/shared/components/module-gate'
import { BoardTable } from '@/shared/components/table/board-table'
import { BoardTableSkeleton } from '@/shared/components/table/board-table-skeleton'
import { Button } from '@/shared/components/ui/button'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useDebouncedPatch } from '@/shared/hooks/use-debounced-patch'
import { useUnreadCaseIds } from '@/shared/hooks/use-unread-case-ids'
import * as caseAct from '@/shared/lib/activities/case-activities'
import * as bulkLib from '@/shared/lib/board-bulk'
import { moduleReady, useCustomizationStatus } from '@/shared/lib/instance-customization'
import type { Tab } from '@/shared/lib/tab-registry'
import { getTicketCellText, getTicketId } from '@/shared/lib/ticket-row'
import type { TicketsTableSettings } from '@/shared/lib/ui-settings/schema'
import * as ticketTable from '@/shared/lib/ui-settings/tickets-table'
import * as tablePrefs from '@/shared/lib/ui-settings/tickets-table-preferences'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'

const SKELETON_COLS = ['id_reclamation', 'id_bail', 'id_lot', 'motif', 'domaine']
const MISSION_PROMPTS = {
  reponse: 'Rédige une réponse possible au locataire. Ne l’envoie pas.',
  synthese: 'Rédige une synthèse interne de la réclamation.'
} as const
function getRowId(row: TicketRow) {
  return getTicketId(row) ?? String(row.id_reclamation ?? '')
}
function apply<T>(u: Updater<T>, prev: T): T {
  return typeof u === 'function' ? (u as (o: T) => T)(prev) : u
}
function initPrefs(settings: TicketsTableSettings | undefined) {
  return tablePrefs.ticketsTablePreferencesReducer(
    {
      columnOrder: [],
      columnFilters: {},
      hiddenColumns: [],
      pinnedColumns: undefined,
      columnWidths: {}
    },
    { type: 'sync_from_settings', settings }
  )
}
function mergePatch(a: TicketsTableSettings, b: TicketsTableSettings): TicketsTableSettings {
  const out: TicketsTableSettings = { ...a, ...b }
  if (a.columnWidths || b.columnWidths) out.columnWidths = { ...a.columnWidths, ...b.columnWidths }
  if (a.columnFilters || b.columnFilters)
    out.columnFilters = { ...a.columnFilters, ...b.columnFilters }
  if (a.columnValues || b.columnValues) out.columnValues = { ...a.columnValues, ...b.columnValues }
  return out
}

export function TicketsView(p: {
  hidden: boolean
  settings: Settings
  onNavigate: (tab: Tab) => void
  agentName: string
  userLogin: string
  notifications: NotificationsApi
}) {
  const { hidden, settings, userLogin, notifications } = p
  const customizationStatus = useCustomizationStatus()
  const { contextTarget } = useActivityRailContextTarget()
  const { settings: uiSettings, settingsEpoch, patchTicketsTable } = useUiSettings()
  const tableSettings = uiSettings.tickets?.table
  const [selectedRows, setSelectedRows] = useState<Map<string, TicketRow>>(() => new Map())
  const [seenUrl, setSeenUrl] = useState(settings.url)
  const [bulkKind, setBulkKind] = useState<bulkDlg.CaseBulkAction['kind'] | null>(null)
  const [requestedBucket, setRequestedBucket] = useState<string | null>(null)
  const [drawer, setDrawer] = useState({
    ticket: null as TicketRow | null,
    open: false,
    token: 0
  })
  const [sorting, setSorting] = useState<SortingState>([])
  const [prefs, dispatch] = useReducer(
    tablePrefs.ticketsTablePreferencesReducer,
    tableSettings,
    initPrefs
  )
  const isDirtyRef = useRef(false)
  const lastEpochRef = useRef(settingsEpoch)
  const lastClickedRef = useRef<string | null>(null)
  function setDirty(v: boolean) {
    isDirtyRef.current = v
  }
  if (settings.url !== seenUrl) {
    setSeenUrl(settings.url)
    setSelectedRows(new Map())
    setBulkKind(null)
    setRequestedBucket(null)
  }

  const { patch: debouncedPatch } = useDebouncedPatch({
    delayMs: 400,
    commit: patchTicketsTable,
    merge: mergePatch,
    onDirty: () => setDirty(true),
    onPersisted: () => setDirty(false)
  })
  useEffect(() => {
    if (settingsEpoch !== lastEpochRef.current) {
      lastEpochRef.current = settingsEpoch
      setDirty(false)
    }
    if (!isDirtyRef.current) dispatch({ type: 'sync_from_settings', settings: tableSettings })
  }, [tableSettings, settingsEpoch])

  const unreadIds = useUnreadCaseIds(notifications.rows, 'reclamations')
  const ticketsReady = customizationStatus === 'ready' && moduleReady('tickets')
  const buckets = ticketsReady ? ticketBucketOptions() : []
  const activeBucket =
    requestedBucket && buckets.some((e) => e.id === requestedBucket)
      ? requestedBucket
      : (buckets[0]?.id ?? 'non_traitees')
  const { columnOrder, columnFilters, hiddenColumns, pinnedColumns, columnWidths } = prefs
  const serverSort = ticketTable.ticketServerSort(sorting[0])
  const tickets = useTickets(settings.url, hidden, {
    bucket: activeBucket,
    columnFilters,
    sort: serverSort
  })
  const showSkeleton =
    (tickets.loading && !tickets.data.length) || !!tickets.error || !tickets.columns.length
  const schemaNames = tickets.columns.map((c) => c.name)

  useEffect(() => {
    if (showSkeleton || !schemaNames.length) return
    const s = ticketTable.sanitizeColumnFilters(columnFilters, schemaNames)
    if (ticketTable.areColumnFiltersEqual(s, columnFilters)) return
    dispatch({ type: 'set_filters', columnFilters: s })
    debouncedPatch({
      columnFilters: ticketTable.hasActiveColumnFilters(s) ? s : {}
    })
  }, [columnFilters, schemaNames, debouncedPatch, showSkeleton])

  const bulk = useCaseBulkActions<TicketRow>({
    url: settings.url,
    module: 'reclamations',
    skill: 'replies',
    missionPrompts: MISSION_PROMPTS,
    getId: (row) => String(row.id_reclamation ?? '').trim(),
    pierrePayload: (_row, id, context) => ({ id_reclamation: id, context }),
    applyPhase: async (row, ref, bucket, write) => {
      const prev = resolveTicketBucket(
        typeof row.pierre_bucket === 'string' ? row.pierre_bucket : null
      )
      const a = caseAct.buildCaseBucketChangeActivity({
        module: 'reclamations',
        ref,
        bucket,
        previousBucket: prev,
        comment: ''
      })
      return a ? write(a) : true
    },
    applyTag: async (row, ref, op, tag, write) => {
      const prev = ticketRowTags(row)
      const tags = bulkLib.applyTagOperation(prev, op, tag, canonicalizeTicketTags)
      const a = caseAct.buildCaseTagChangeActivity({
        module: 'reclamations',
        ref,
        tags,
        previousTags: prev,
        tagOptions: ticketTagOptions(),
        comment: ''
      })
      return a ? write(a) : true
    },
    onSucceeded: async () => {
      await notifications.refresh()
      tickets.reload()
    }
  })

  const orderOpt = columnOrder.length ? columnOrder : undefined
  const columnVisibility = ticketTable.hiddenColumnsToColumnVisibility(schemaNames, hiddenColumns)
  const tableColumnOrder = [
    ticketTable.TICKET_TABLE_SELECTION_COLUMN_ID,
    ...ticketTable.resolveColumnOrder(schemaNames, orderOpt)
  ]
  const effectivePinned = ticketTable.resolvePinnedColumns(
    ticketTable.resolveVisibleColumnNames(schemaNames, {
      columnOrder: orderOpt,
      hiddenColumns
    }),
    pinnedColumns
  )
  const persistedSizing = {
    ...ticketTable.ticketTableSystemColumnSizing(),
    ...columnWidths
  }
  const visibleRowIds = tickets.data.map(getTicketId).filter((id): id is string => Boolean(id))
  const total = tickets.meta?.total ?? 0
  const hasFilters = ticketTable.hasActiveColumnFilters(columnFilters)
  const checkedIds = new Set(selectedRows.keys())
  const selectedId = drawer.ticket ? getTicketCellText(drawer.ticket, 'id_reclamation') : ''
  function syncPref(action: Parameters<typeof dispatch>[0], patch: TicketsTableSettings) {
    dispatch(action)
    debouncedPatch(patch)
  }
  function handleFilters(next: ticketTable.ColumnFilters) {
    const active = ticketTable.hasActiveColumnFilters(next)
    syncPref(
      {
        type: 'set_filters',
        columnFilters: active ? next : ticketTable.clearAllColumnFilters()
      },
      { columnFilters: active ? next : {} }
    )
  }
  function toggleIds(ids: readonly string[], checked: boolean) {
    return setSelectedRows((cur) => {
      const next = new Map(cur)
      for (const id of ids) {
        const row = checked ? tickets.data.find((r) => getTicketId(r) === id) : undefined
        row ? next.set(id, row) : next.delete(id)
      }
      return next
    })
  }
  function onCheckedChange(id: string, checked: boolean, opts?: { shiftKey?: boolean }) {
    const from =
      opts?.shiftKey && lastClickedRef.current ? visibleRowIds.indexOf(lastClickedRef.current) : -1
    const to = from !== -1 ? visibleRowIds.indexOf(id) : -1
    lastClickedRef.current = id
    toggleIds(
      from !== -1 && to !== -1
        ? visibleRowIds.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [id],
      checked
    )
  }
  function onToggleColumn(name: string, visible: boolean) {
    const next = new Set(hiddenColumns)
    visible ? next.delete(name) : next.add(name)
    const list = [...next]
    syncPref(
      { type: 'set_hidden', hiddenColumns: list },
      tablePrefs.buildHiddenColumnsPatch(list, pinnedColumns)
    )
  }
  function onRowClick(row: TicketRow) {
    const id = getTicketCellText(row, 'id_reclamation')
    if (!id) return
    void notifications.markAllReadForRef('reclamations', id)
    setDrawer((cur) => ({ ticket: row, open: true, token: cur.token + 1 }))
  }
  function postNote(content: string) {
    return selectedId
      ? notifications
          .createActivity({
            module: 'reclamations',
            targetRef: selectedId,
            type: 'note',
            content
          })
          .then((r) => r?.data?.id ?? null)
      : Promise.resolve(null)
  }
  async function submitBulk(action: bulkDlg.CaseBulkAction) {
    const res = await bulk.run([...selectedRows.values()], action)
    setSelectedRows(
      (c) => new Map(res.failed.flatMap((id) => (c.has(id) ? [[id, c.get(id)!]] : [])))
    )
    setBulkKind(null)
    bulkLib.toastBulkResult(res, {
      singular: 'réclamation',
      plural: 'réclamations',
      feminine: true
    })
  }
  function onOrder(u: Updater<string[]>) {
    const nextOrder = ticketTable.stripTicketTableSystemColumns(apply(u, tableColumnOrder))
    syncPref({ type: 'set_column_order', columnOrder: nextOrder }, { columnOrder: nextOrder })
  }
  function onSizing(u: Updater<Record<string, number>>) {
    const nextWidths = ticketTable.stripTicketTableSystemColumnWidths(apply(u, persistedSizing))
    syncPref({ type: 'set_widths', columnWidths: nextWidths }, { columnWidths: nextWidths })
  }
  function onVis(u: Updater<ticketTable.ColumnVisibilityState>) {
    const visibility = apply(u, columnVisibility)
    syncPref(
      { type: 'set_visibility', schemaNames, visibility },
      tablePrefs.patchForVisibilityChange(prefs, schemaNames, visibility).patch
    )
  }
  function onPin(u: Updater<string[]>) {
    const nextPinned = ticketTable.stripTicketTableSystemColumns(apply(u, effectivePinned))
    syncPref({ type: 'set_pinned', pinnedColumns: nextPinned }, { pinnedColumns: nextPinned })
  }

  const statusMsg =
    tickets.error ??
    (!showSkeleton && total === 0
      ? hasFilters
        ? 'Aucune réclamation ne correspond aux filtres.'
        : 'Aucune réclamation dans ce panier.'
      : null)
  function renderContent(scrollRef: RefObject<HTMLElement | null>) {
    return statusMsg ? (
      <surface.BoardStatusLine alert={Boolean(tickets.error)}>{statusMsg}</surface.BoardStatusLine>
    ) : showSkeleton ? (
      <BoardTableSkeleton columnIds={SKELETON_COLS} label="Chargement des réclamations" />
    ) : (
      <BoardTable
        rows={tickets.data}
        columns={buildTicketsColumns(tickets.columns, {
          settings: uiSettings,
          columnFilters,
          url: settings.url,
          onColumnFiltersChange: handleFilters,
          hasUnread: (row) => unreadIds.has(String(row.id_reclamation ?? '').trim()),
          visibleRowIds
        })}
        getRowId={getRowId}
        columnOrder={tableColumnOrder}
        onColumnOrderChange={onOrder}
        columnSizing={persistedSizing}
        onColumnSizingChange={onSizing}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={onVis}
        pinnedColumns={[ticketTable.TICKET_TABLE_SELECTION_COLUMN_ID, ...effectivePinned]}
        onPinnedColumnsChange={onPin}
        columnSorting={sorting}
        onColumnSortingChange={setSorting}
        manualSorting={serverSort != null}
        selectedId={drawer.ticket ? (getTicketId(drawer.ticket) ?? null) : null}
        onRowClick={onRowClick}
        emptyMessage="Aucune réclamation importée."
        scrollRef={scrollRef}
      />
    )
  }
  function pagerBtn(label: string, onClick: () => void, disabled: boolean, icon: ReactNode) {
    return (
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
      >
        {icon}
      </Button>
    )
  }
  const pager = !showSkeleton && (tickets.canPrevPage || tickets.canNextPage) && (
    <div className="flex items-center gap-1">
      <span className="text-muted-foreground pe-1 text-xs tabular-nums">{`${total === 0 ? 0 : tickets.offset + 1}–${tickets.offset + tickets.data.length} / ${total}`}</span>
      {pagerBtn('Page précédente', tickets.prevPage, !tickets.canPrevPage, <ChevronLeft />)}
      {pagerBtn('Page suivante', tickets.nextPage, !tickets.canNextPage, <ChevronRight />)}
    </div>
  )
  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      <ModuleGate entry="tickets">
        {!hidden && (
          <BoardSelectionProvider
            value={{
              checkedIds,
              disabled: bulk.running,
              onToggleMany: toggleIds,
              onCheckedChange
            }}
          >
            <surface.BoardCanvas
              tabs={buckets.map((b) => ({
                id: b.id,
                label: b.label,
                count: tickets.meta?.bucket_counts?.[b.id]
              }))}
              activeTab={activeBucket}
              onTabChange={setRequestedBucket}
              actions={
                <surface.BoardToolbarActions
                  summary={pager}
                  hasActiveFilters={hasFilters && !showSkeleton}
                  onClearFilters={() => handleFilters(ticketTable.clearAllColumnFilters())}
                  hasActiveSorting={sorting.length > 0 && !showSkeleton}
                  onClearSorting={() => setSorting([])}
                  columnIds={showSkeleton ? SKELETON_COLS : schemaNames}
                  isColumnVisible={(name) => !hiddenColumns.includes(name)}
                  onToggleColumn={onToggleColumn}
                  loading={tickets.loading}
                  onRefresh={tickets.reload}
                />
              }
              selectionDock={
                checkedIds.size > 0 && (
                  <surface.BoardSelectionDock
                    count={checkedIds.size}
                    noun="réclamation"
                    phaseLabel="Panier"
                    disabled={bulk.running}
                    onClear={() => setSelectedRows(new Map())}
                    onSelectAction={setBulkKind}
                  />
                )
              }
            >
              {renderContent}
            </surface.BoardCanvas>
          </BoardSelectionProvider>
        )}
        <TicketReclamationDrawer
          url={settings.url}
          userLogin={userLogin}
          open={drawer.open && contextTarget == null}
          onOpenChange={(open) => setDrawer((cur) => ({ ...cur, open }))}
          sheetOpenToken={drawer.token}
          ticket={drawer.ticket}
          initialComposeMode={null}
          onPostNote={postNote}
          onCaseStateChange={tickets.reload}
        />
        <bulkDlg.CaseBulkActionDialog
          open={bulkKind !== null}
          initialKind={bulkKind ?? 'phase'}
          countLabel={`${checkedIds.size} réclamation${checkedIds.size > 1 ? 's' : ''}`}
          description="L’action s’applique à chaque réclamation sélectionnée. Pierre n’envoie rien."
          phaseChoiceLabel="Changer le panier"
          phaseFieldLabel="Panier"
          phasePlaceholder="Choisir un panier"
          phases={buckets}
          tags={ticketsReady ? ticketTagOptions() : []}
          progress={bulk.progress}
          progressLabel={(cur) => `Réclamation ${cur.index} sur ${cur.total}`}
          pierreHint="Un résultat distinct est enregistré dans chaque réclamation."
          onClose={() => setBulkKind(null)}
          onStop={bulk.stop}
          onSubmit={submitBulk}
        />
      </ModuleGate>
    </div>
  )
}
