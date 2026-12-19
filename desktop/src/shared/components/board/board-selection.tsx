import { createContext, type ReactNode, use, useCallback, useMemo, useRef, useState } from 'react'

import { UnreadPingIndicator } from '@/shared/components/table/unread-ping-indicator'
import { Checkbox } from '@/shared/components/ui/checkbox'

type BoardSelection = {
  checkedIds: ReadonlySet<string>
  disabled: boolean
  onCheckedChange: (id: string, checked: boolean, options?: { shiftKey?: boolean }) => void
  onToggleMany?: (ids: readonly string[], checked: boolean) => void
}

const BoardSelectionContext = createContext<BoardSelection | null>(null)

export function useBoardRowSelection(input: {
  allIds: readonly string[]
  visibleIds: readonly string[]
  disabled: boolean
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const lastClickedIdRef = useRef<string | null>(null)

  const checkedIds = useMemo(() => {
    if (selectedIds.size === 0) return selectedIds
    const live = new Set(input.allIds)
    let changed = false
    const next = new Set<string>()
    for (const id of selectedIds) {
      if (live.has(id)) next.add(id)
      else changed = true
    }
    return changed ? next : selectedIds
  }, [input.allIds, selectedIds])

  const toggleChecked = useCallback(
    (id: string, checked: boolean, options?: { shiftKey?: boolean }) => {
      setSelectedIds((current) => {
        const next = new Set(current)
        if (options?.shiftKey && lastClickedIdRef.current) {
          const from = input.visibleIds.indexOf(lastClickedIdRef.current)
          const to = input.visibleIds.indexOf(id)
          if (from !== -1 && to !== -1) {
            const [start, end] = from < to ? [from, to] : [to, from]
            for (let index = start; index <= end; index += 1) {
              const targetId = input.visibleIds[index]
              if (checked) next.add(targetId)
              else next.delete(targetId)
            }
            return next
          }
        }
        if (checked) next.add(id)
        else next.delete(id)
        return next
      })
      lastClickedIdRef.current = id
    },
    [input.visibleIds]
  )

  const toggleMany = useCallback((ids: readonly string[], checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])

  const clear = useCallback(() => setSelectedIds(new Set()), [])
  const replace = useCallback((ids: Iterable<string>) => setSelectedIds(new Set(ids)), [])

  const selection = useMemo<BoardSelection>(
    () => ({
      checkedIds,
      disabled: input.disabled,
      onCheckedChange: toggleChecked,
      onToggleMany: toggleMany
    }),
    [checkedIds, input.disabled, toggleChecked, toggleMany]
  )

  return { checkedIds, selection, clear, replace }
}

export function BoardSelectionProvider({
  value,
  children
}: {
  value: BoardSelection
  children: ReactNode
}) {
  return <BoardSelectionContext value={value}>{children}</BoardSelectionContext>
}

export function useBoardSelection(): BoardSelection | null {
  return use(BoardSelectionContext)
}

export function BoardSelectionHeaderCell({ visibleIds }: { visibleIds: readonly string[] }) {
  const selection = use(BoardSelectionContext)
  if (!selection || !selection.onToggleMany) return <span className="sr-only">Sélection</span>

  let checkedCount = 0
  for (const id of visibleIds) {
    if (selection.checkedIds.has(id)) checkedCount++
  }
  const allChecked = visibleIds.length > 0 && checkedCount === visibleIds.length
  const indeterminate = checkedCount > 0 && !allChecked

  return (
    <div
      className="flex h-full w-full items-center justify-end pe-2.5"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Checkbox
        checked={allChecked}
        indeterminate={indeterminate}
        disabled={selection.disabled || visibleIds.length === 0}
        aria-label={
          checkedCount > 0
            ? 'Désélectionner les lignes affichées'
            : 'Sélectionner les lignes affichées'
        }
        onCheckedChange={() => {
          selection.onToggleMany?.(visibleIds, checkedCount === 0)
        }}
      />
    </div>
  )
}

export function BoardSelectionCell({
  id,
  label,
  unread = false
}: {
  id: string
  label: string
  unread?: boolean
}) {
  const selection = use(BoardSelectionContext)
  const shiftPressedRef = useRef(false)
  if (!selection) return null
  return (
    <div
      className="relative flex h-full w-full items-center justify-end pe-2.5"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        shiftPressedRef.current = event.shiftKey
        event.stopPropagation()
      }}
      onKeyDown={(event) => {
        shiftPressedRef.current = event.shiftKey
        event.stopPropagation()
      }}
    >
      {unread ? (
        <span
          className="absolute left-1.5 flex items-center justify-center"
          role="img"
          aria-label="Message non lu"
          title="Message non lu"
        >
          <UnreadPingIndicator />
        </span>
      ) : null}
      <Checkbox
        checked={selection.checkedIds.has(id)}
        disabled={selection.disabled}
        aria-label={label}
        onCheckedChange={(checked) => {
          const shiftKey = shiftPressedRef.current
          shiftPressedRef.current = false
          selection.onCheckedChange(id, checked === true, shiftKey ? { shiftKey: true } : undefined)
        }}
      />
    </div>
  )
}
