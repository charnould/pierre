import type * as Bulk from '@pierre/shared/bulk-operations'
import { ArrowLeft, Mails } from 'lucide-react'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { formatBulkOperationDate } from '@/features/bulk/lib/labels'
import * as display from '@/features/bulk/lib/report-display'
import { RepaymentInspector } from '@/features/repayment/components/repayment-inspector'
import { serverApi } from '@/shared/api'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { VirtualizedTableBody } from '@/shared/components/table/virtualized-table-body'
import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Spinner } from '@/shared/components/ui/spinner'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'

const TITLE_CLS = 'm-0 font-sans text-xl leading-6 font-semibold tracking-tight text-balance'
const META_CLS =
  'text-muted-foreground shrink-0 font-sans text-xl leading-6 font-medium tracking-tight'
const META_TRUNC_CLS =
  'text-muted-foreground min-w-0 shrink-0 truncate font-sans text-xl leading-6 font-medium tracking-tight'

function EmptyReports(p: { title: string; desc?: string }) {
  return (
    <Empty className="min-h-60">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Mails />
        </EmptyMedia>
        <EmptyTitle>{p.title}</EmptyTitle>
        {p.desc ? <EmptyDescription>{p.desc}</EmptyDescription> : null}
      </EmptyHeader>
    </Empty>
  )
}

export function BulkReportItemRow({
  item,
  index,
  selected,
  measureRef,
  onSelect
}: {
  item: Bulk.BulkReportItem
  index: number
  selected?: boolean
  measureRef?: (node: Element | null) => void
  onSelect?: (item: Bulk.BulkReportItem) => void
}) {
  return (
    <TableRow
      data-index={index}
      ref={measureRef}
      className={onSelect ? 'cursor-pointer' : undefined}
      data-state={selected ? 'selected' : undefined}
      onClick={onSelect ? () => onSelect(item) : undefined}
    >
      <TableCell className="text-start">{item.itemId}</TableCell>
      <TableCell className="text-start whitespace-normal">
        {display.reportItemChannel(item)}
      </TableCell>
      <TableCell className="text-start">
        <TableCellValue display={display.reportItemStatusDisplay(item.reportStatus)} />
      </TableCell>
      <TableCell className="text-start whitespace-normal">
        {display.reportItemOutcome(item)}
      </TableCell>
      <TableCell className="text-start whitespace-normal">
        {display.reportItemDetail(item)}
      </TableCell>
    </TableRow>
  )
}

export function BulkReportRunSection({
  detail,
  selectedItemId,
  scrollRef,
  onSelectItem
}: {
  detail: Bulk.BulkReportDetail
  selectedItemId?: string | null
  scrollRef: RefObject<HTMLElement | null>
  onSelectItem: (item: Bulk.BulkReportItem) => void
}) {
  const headerRef = useRef<HTMLElement>(null)
  const [chromeHeight, setChromeHeight] = useState(0)

  useLayoutEffect(() => {
    const el = headerRef.current
    if (!el) return
    const target = el
    function sync() {
      return setChromeHeight(Math.ceil(target.getBoundingClientRect().height))
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <section className="bg-background flex w-full min-w-0 flex-col [&:first-child>header]:border-t-0">
      <header
        ref={headerRef}
        className="border-border bg-background sticky top-0 z-20 flex shrink-0 flex-wrap items-baseline gap-2 border-t border-b py-2 ps-4 pe-2"
      >
        <h3 className="m-0 font-sans text-xl leading-6 font-semibold tracking-tight text-balance tabular-nums">
          {formatBulkOperationDate(detail.report.confirmedAt)}
        </h3>
        {display.bulkReportRunMeta(detail.report).map((part, index) => (
          <span key={`${index}-${part}`} className="flex min-w-0 items-baseline gap-2">
            <span className={META_CLS} aria-hidden>
              ·
            </span>
            <span className="text-muted-foreground min-w-0 shrink-0 truncate font-sans text-xl leading-6 font-medium tracking-tight tabular-nums">
              {part}
            </span>
          </span>
        ))}
      </header>
      <div className="bg-background w-full min-w-0">
        {detail.items.length === 0 ? (
          <EmptyReports title="Aucun élément dans cette exécution." />
        ) : (
          <table className="w-full table-fixed font-sans text-xs tabular-nums">
            <thead
              className="bg-background text-muted-foreground sticky z-10 text-xs font-semibold"
              style={{ top: chromeHeight }}
            >
              <tr className="border-border border-b">
                <th className="h-8 w-32 px-2 text-start font-medium">Identité</th>
                <th className="h-8 w-32 px-2 text-start font-medium">Canal ou mode</th>
                <th className="h-8 w-24 px-2 text-start font-medium">Statut</th>
                <th className="h-8 w-36 px-2 text-start font-medium">Résultat</th>
                <th className="h-8 px-2 text-start font-medium">Détail</th>
              </tr>
            </thead>
            <VirtualizedTableBody
              rows={detail.items}
              scrollRef={scrollRef}
              columnCount={5}
              estimateSize={32}
              renderRow={(item, { index, measureRef }) => (
                <BulkReportItemRow
                  key={item.id}
                  item={item}
                  index={index}
                  selected={item.itemId === selectedItemId}
                  measureRef={measureRef}
                  onSelect={onSelectItem}
                />
              )}
            />
          </table>
        )}
      </div>
    </section>
  )
}

export function BulkReports(p: {
  url: string
  operation: Bulk.BulkOperationSummary
  userLogin: string
  notifications: NotificationsApi
  onBack: () => void
}) {
  const [selected, setSelected] = useState<{
    itemId: string
    activityId?: number
  } | null>(null)
  const [sheetOpenToken, setSheetOpenToken] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { items: details, loading } = usePolledDirectory<Bulk.BulkReportDetail>({
    scopeKey: `${p.url}:${p.operation.id}`,
    enabled: true,
    intervalMs: (r) => (r.some((d) => d.report.status === 'in_progress') ? 3_000 : null),
    fetcher: async () =>
      (
        await serverApi.getBulkOperationReports({
          url: p.url,
          id: p.operation.id
        })
      )?.data ?? null
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border bg-background flex shrink-0 items-center gap-2 border-b py-2 ps-2 pe-2">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Retour"
          onClick={p.onBack}
        >
          <ArrowLeft />
        </Button>
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h2 className={TITLE_CLS}>Historique</h2>
          <span className={META_CLS} aria-hidden>
            ·
          </span>
          <span className={META_TRUNC_CLS}>{p.operation.name}</span>
        </div>
      </header>
      <div
        ref={scrollRef}
        className="flex min-h-0 w-full min-w-0 flex-1 scroll-pb-4 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-6"
      >
        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner aria-label="Chargement des rapports" />
          </div>
        ) : details.length === 0 ? (
          <EmptyReports
            title="Aucune exécution"
            desc="Les rapports apparaîtront après la première application de cette campagne."
          />
        ) : (
          details.map((detail) => (
            <BulkReportRunSection
              key={detail.report.executionId}
              detail={detail}
              selectedItemId={selected?.itemId}
              scrollRef={scrollRef}
              onSelectItem={(item) => {
                setSelected({
                  itemId: item.itemId,
                  activityId: item.currentActivityId ?? undefined
                })
                setSheetOpenToken((t) => t + 1)
              }}
            />
          ))
        )}
      </div>
      {selected ? (
        <RepaymentInspector
          url={p.url}
          userLogin={p.userLogin}
          notifications={p.notifications}
          tenantId={selected.itemId}
          notificationId={selected.activityId}
          sheetOpenToken={sheetOpenToken}
          embedded={false}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </div>
  )
}
