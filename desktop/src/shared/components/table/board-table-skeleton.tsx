import { Skeleton } from '@/shared/components/ui/skeleton'
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'

import { useSyncedHorizontalScroll } from '../../hooks/use-synced-horizontal-scroll'
import { BOARD_TABLE_CLASS_NAME } from './board-dual-table'

export function BoardTableSkeleton({
  columnIds,
  label = 'Chargement du tableau'
}: {
  columnIds: readonly string[]
  label?: string
}) {
  const { headerScrollRef, bodyScrollRef, onHeaderScroll, onBodyScroll } =
    useSyncedHorizontalScroll()
  const width = Math.max(columnIds.length, 1) * 140
  const colgroup = (
    <colgroup>
      {columnIds.map((id) => (
        <col key={id} className="w-35" />
      ))}
    </colgroup>
  )

  return (
    <div className="relative w-full min-w-0" aria-busy="true" aria-label={label}>
      <div
        ref={headerScrollRef}
        onScroll={onHeaderScroll}
        className="bg-background border-border sticky top-0 z-10 w-full min-w-0 scrollbar-none overflow-x-auto border-b"
      >
        <table className={BOARD_TABLE_CLASS_NAME} style={{ width }}>
          {colgroup}
          <TableHeader>
            <TableRow>
              {columnIds.map((id) => (
                <TableHead key={id} variant="board" className="relative text-start">
                  <Skeleton className="h-3 w-3/4" aria-hidden />
                  <span className="sr-only">{id}</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
        </table>
      </div>
      <div ref={bodyScrollRef} onScroll={onBodyScroll} className="w-full min-w-0 overflow-x-auto">
        <table className={BOARD_TABLE_CLASS_NAME} style={{ width }}>
          {colgroup}
          <TableBody>
            {Array.from({ length: 10 }, (_, rowIndex) => (
              <TableRow key={rowIndex} variant="board">
                {columnIds.map((id) => (
                  <TableCell
                    key={id}
                    variant="board"
                    className="max-w-0 overflow-hidden text-start"
                  >
                    <Skeleton className="h-4 w-full" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </table>
      </div>
    </div>
  )
}
