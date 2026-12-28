import { useEffect, useEffectEvent, useRef, useState } from 'react'

export type FindInPageMatch = { active: number; total: number }

export function useFindInPage() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [match, setMatch] = useState<FindInPageMatch | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const focusInput = useEffectEvent(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  })
  function close() {
    setOpen(false)
    setMatch(null)
    void window.api.stopFindInPage('clearSelection')
  }
  const onFoundInPage = useEffectEvent(
    (r: { activeMatchOrdinal: number; matches: number; finalUpdate: boolean }) => {
      if (!open || !r.finalUpdate) return
      setMatch({ active: r.activeMatchOrdinal, total: r.matches })
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  )
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      return close()
    }
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'f') return
    e.preventDefault()
    if (open) return focusInput()
    setOpen(true)
    queueMicrotask(focusInput)
  })
  const clearOnUnmount = useEffectEvent(() => {
    if (open) void window.api?.stopFindInPage?.('clearSelection')
  })

  useEffect(() => window.api.onFoundInPage((r) => onFoundInPage(r)), [])

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      clearOnUnmount()
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (query) void window.api.findInPage(query)
    else void window.api.stopFindInPage('clearSelection')
  }, [open, query])

  return {
    open,
    query,
    setQuery,
    match,
    inputRef,
    close,
    findNext: (forward: boolean) => {
      if (query) void window.api.findInPage(query, { findNext: true, forward })
    }
  }
}
