import { useEffect, useEffectEvent, useRef } from 'react'

export function useDebouncedPatch<T extends Record<string, unknown>>(options: {
  delayMs: number
  commit: (merged: Partial<T>) => Promise<unknown>
  merge?: (base: Partial<T>, next: Partial<T>) => Partial<T>
  onDirty?: () => void
  onPersisted?: () => void
}) {
  const { delayMs, commit, merge = (a, b) => ({ ...a, ...b }), onDirty, onPersisted } = options
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Partial<T>>({})

  const commitAndNotify = useEffectEvent((merged: Partial<T>) => {
    void commit(merged).then(() => onPersisted?.())
  })

  function cancel() {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    pending.current = {}
  }

  async function flush() {
    const merged = pending.current
    pending.current = {}
    if (Object.keys(merged).length === 0) return
    await commit(merged)
    onPersisted?.()
  }

  function patch(partial: Partial<T>) {
    onDirty?.()
    pending.current = merge(pending.current, partial)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void flush()
    }, delayMs)
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      const merged = pending.current
      pending.current = {}
      if (Object.keys(merged).length > 0) {
        commitAndNotify(merged)
      }
    },
    []
  )

  return { patch, cancel }
}
