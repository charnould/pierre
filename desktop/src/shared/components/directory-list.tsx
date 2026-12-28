import { type ReactNode, useEffect, useId, useState } from 'react'

import { Spinner } from '@/shared/components/ui/spinner'
import { cn } from '@/shared/lib/utils'

const DIRECTORY_ROW_COLUMNS = 'grid-cols-directory'

export function DirectoryList({
  children,
  className
}: {
  children: ReactNode
  className?: string
}) {
  return <ul className={cn('flex min-w-0 flex-col', className)}>{children}</ul>
}

export function DirectoryListLoading() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setVisible(true), 150)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <div className="flex min-h-60 items-center justify-center">
      {visible ? <Spinner data-directory-loading-spinner aria-label="Chargement" /> : null}
    </div>
  )
}

export function DirectoryRow({
  selected = false,
  onSelect,
  children,
  className
}: {
  selected?: boolean
  onSelect?: () => void
  children: ReactNode
  className?: string
}) {
  const labelId = useId()
  return (
    <li
      className={cn(
        'group border-border/60 relative grid min-w-0 items-center gap-15 border-b px-4 py-2',
        DIRECTORY_ROW_COLUMNS,
        onSelect && 'hover:bg-muted cursor-pointer',
        selected && 'bg-muted',
        className
      )}
      onClick={onSelect}
    >
      {onSelect ? (
        <>
          <span
            role="button"
            tabIndex={0}
            aria-labelledby={labelId}
            aria-current={selected ? 'true' : undefined}
            className="pointer-events-none absolute inset-0"
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              onSelect()
            }}
          />
          <div id={labelId} className="col-span-full grid min-w-0 grid-cols-subgrid items-center">
            {children}
          </div>
        </>
      ) : (
        children
      )}
    </li>
  )
}
