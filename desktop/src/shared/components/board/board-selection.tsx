import { createContext, type ReactNode, use, useRef, useState } from 'react'

import { UnreadPingIndicator } from '@/shared/components/table/unread-ping-indicator'
import { Checkbox } from '@/shared/components/ui/checkbox'

type BoardSelection = {
  checkedIds: ReadonlySet<string>
  disabled: boolean
  onCheckedChange: (id: string, checked: boolean, options?: { shiftKey?: boolean }) => void
  onToggleMany?: (ids: readonly string[], checked: boolean) => void
}

const BoardSelectionContext = createContext<BoardSelection | null>(null)
function stop(e: { stopPropagation: () => void }) {
  return e.stopPropagation()
}

export function useBoardRowSelection(input: {
  allIds: readonly string[]
  visibleIds: readonly string[]
  disabled: boolean
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const lastClickedIdRef = useRef<string | null>(null)

  const live = selectedIds.size > 0 ? new Set(input.allIds) : null
  const checkedIds =
    live && [...selectedIds].some((id) => !live.has(id))
      ? new Set([...selectedIds].filter((id) => live.has(id)))
      : selectedIds

  function onToggleMany(ids: readonly string[], checked: boolean) {
    return setSelectedIds((cur) => {
      const next = new Set(cur)
      for (const id of ids) checked ? next.add(id) : next.delete(id)
      return next
    })
  }

  function onCheckedChange(id: string, checked: boolean, options?: { shiftKey?: boolean }) {
    const from =
      options?.shiftKey && lastClickedIdRef.current
        ? input.visibleIds.indexOf(lastClickedIdRef.current)
        : -1
    const to = from !== -1 ? input.visibleIds.indexOf(id) : -1
    onToggleMany(
      from !== -1 && to !== -1
        ? input.visibleIds.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [id],
      checked
    )
    lastClickedIdRef.current = id
  }

  return {
    checkedIds,
    selection: {
      checkedIds,
      disabled: input.disabled,
      onCheckedChange,
      onToggleMany
    },
    clear: () => setSelectedIds(new Set()),
    replace: (ids: Iterable<string>) => setSelectedIds(new Set(ids))
  }
}

export function BoardSelectionProvider(p: { value: BoardSelection; children: ReactNode }) {
  return <BoardSelectionContext value={p.value}>{p.children}</BoardSelectionContext>
}

export function useBoardSelection(): BoardSelection | null {
  return use(BoardSelectionContext)
}

export function BoardSelectionHeaderCell({ visibleIds }: { visibleIds: readonly string[] }) {
  const sel = use(BoardSelectionContext)
  if (!sel?.onToggleMany) return <span className="sr-only">Sélection</span>
  const checkedCount = visibleIds.filter((id) => sel.checkedIds.has(id)).length
  const allChecked = visibleIds.length > 0 && checkedCount === visibleIds.length
  return (
    <div
      className="flex h-full w-full items-center justify-end pe-2.5"
      onClick={stop}
      onPointerDown={stop}
      onKeyDown={stop}
    >
      <Checkbox
        checked={allChecked}
        indeterminate={checkedCount > 0 && !allChecked}
        disabled={sel.disabled || visibleIds.length === 0}
        aria-label={
          checkedCount > 0
            ? 'Désélectionner les lignes affichées'
            : 'Sélectionner les lignes affichées'
        }
        onCheckedChange={() => sel.onToggleMany?.(visibleIds, checkedCount === 0)}
      />
    </div>
  )
}

export function BoardSelectionCell(p: { id: string; label: string; unread?: boolean }) {
  const sel = use(BoardSelectionContext)
  const shiftRef = useRef(false)
  if (!sel) return null
  function captureShift(e: { shiftKey: boolean; stopPropagation: () => void }) {
    shiftRef.current = e.shiftKey
    e.stopPropagation()
  }
  return (
    <div
      className="relative flex h-full w-full items-center justify-end pe-2.5"
      onClick={stop}
      onPointerDown={captureShift}
      onKeyDown={captureShift}
    >
      {p.unread && (
        <span
          className="absolute left-1.5 flex items-center justify-center"
          role="img"
          aria-label="Message non lu"
          title="Message non lu"
        >
          <UnreadPingIndicator />
        </span>
      )}
      <Checkbox
        checked={sel.checkedIds.has(p.id)}
        disabled={sel.disabled}
        aria-label={p.label}
        onCheckedChange={(checked) => {
          const shiftKey = shiftRef.current
          shiftRef.current = false
          sel.onCheckedChange(p.id, checked, shiftKey ? { shiftKey: true } : undefined)
        }}
      />
    </div>
  )
}
