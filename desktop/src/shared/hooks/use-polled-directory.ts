import { useCallback, useEffect, useState } from 'react'

import { createRequestSequencer } from '@/shared/lib/request-sequencer'

type DirectoryState<T> = { scopeKey: string; items: T[] }
type IntervalOption<T> = number | null | ((items: readonly T[]) => number | null)
type PollConfig = { scopeKey: string | null; enabled: boolean }
const EMPTY: never[] = []
function resolveDelay<T>(intervalMs: IntervalOption<T>, items: readonly T[]) {
  return typeof intervalMs === 'function' ? intervalMs(items) : intervalMs
}

function createPollController<T>(
  commit: (next: DirectoryState<T> | null) => void,
  currentFetcher: () => Promise<T[] | null>,
  currentIntervalMs: IntervalOption<T>
) {
  const sequencer = createRequestSequencer()
  let config: PollConfig | null = null
  let items: T[] | null = null
  let skipNextResumeLoad = false
  let inFlight = false
  let timer: number | null = null
  let scheduledDelay: number | null = null

  function clearTimer() {
    if (timer !== null) window.clearTimeout(timer)
    timer = null
    scheduledDelay = null
  }
  function schedule(scopeKey: string, rows: readonly T[]) {
    clearTimer()
    const delay =
      config?.enabled && config.scopeKey === scopeKey ? resolveDelay(currentIntervalMs, rows) : null
    if (delay === null) return
    scheduledDelay = delay
    timer = window.setTimeout(() => {
      timer = null
      scheduledDelay = null
      if (config?.enabled && config.scopeKey === scopeKey) void load(scopeKey)
    }, delay)
  }
  async function load(scopeKey: string): Promise<boolean> {
    if (config?.scopeKey !== scopeKey) return false
    clearTimer()
    const token = sequencer.begin()
    inFlight = true
    const data = await currentFetcher().catch(() => null)
    if (!sequencer.isCurrent(token) || config?.scopeKey !== scopeKey) return false
    inFlight = false
    if (data !== null) commit({ scopeKey, items: (items = data) })
    else if (items === null) commit({ scopeKey, items: (items = []) })
    schedule(scopeKey, items)
    return data !== null
  }

  return {
    setHandlers(fetcher: () => Promise<T[] | null>, intervalMs: IntervalOption<T>) {
      currentFetcher = fetcher
      currentIntervalMs = intervalMs
    },
    configure(next: PollConfig) {
      const prev = config
      config = next
      if (!prev || prev.scopeKey !== next.scopeKey) {
        sequencer.begin()
        inFlight = false
        clearTimer()
        items = null
        skipNextResumeLoad = false
        commit(null)
        if (next.enabled && next.scopeKey !== null) void load(next.scopeKey)
      } else if (prev.enabled && !next.enabled) {
        sequencer.begin()
        inFlight = false
        clearTimer()
      } else if (!prev.enabled && next.enabled && next.scopeKey !== null) {
        if (skipNextResumeLoad && items !== null) {
          skipNextResumeLoad = false
          schedule(next.scopeKey, items)
        } else void load(next.scopeKey)
      } else if (next.enabled && next.scopeKey !== null && !inFlight && items !== null) {
        if (resolveDelay(currentIntervalMs, items) !== scheduledDelay)
          schedule(next.scopeKey, items)
      }
    },
    async refresh() {
      const scopeKey = config?.scopeKey ?? null
      if (scopeKey === null) return
      skipNextResumeLoad = false
      if ((await load(scopeKey)) && config && !config.enabled && config.scopeKey === scopeKey)
        skipNextResumeLoad = true
    },
    update(updater: (prev: T[]) => T[]) {
      if (!config || config.scopeKey === null) return
      sequencer.begin()
      inFlight = false
      commit({
        scopeKey: config.scopeKey,
        items: (items = updater(items ?? []))
      })
      if (!config.enabled) return
      const nextDelay = resolveDelay(currentIntervalMs, items)
      if (nextDelay !== scheduledDelay || (nextDelay !== null && timer === null))
        schedule(config.scopeKey, items)
    },
    dispose() {
      config = null
      items = null
      inFlight = false
      skipNextResumeLoad = false
      sequencer.begin()
      clearTimer()
    }
  }
}

export function usePolledDirectory<T>(options: {
  scopeKey: string | null
  enabled: boolean
  intervalMs?: IntervalOption<T>
  fetcher: () => Promise<T[] | null>
}) {
  const { scopeKey, enabled, intervalMs = 15_000, fetcher } = options
  const [state, setState] = useState<DirectoryState<T> | null>(null)
  const [controller] = useState(() => createPollController<T>(setState, fetcher, intervalMs))
  const scalarInterval = typeof intervalMs === 'function' ? undefined : intervalMs

  useEffect(() => {
    controller.setHandlers(fetcher, intervalMs)
  }, [controller, fetcher, intervalMs])
  useEffect(() => {
    controller.configure({ scopeKey, enabled })
  }, [controller, enabled, scalarInterval, scopeKey])
  useEffect(() => () => controller.dispose(), [controller])

  const refresh = useCallback(() => controller.refresh(), [controller])
  const setItems = useCallback(
    (updater: (prev: T[]) => T[]) => controller.update(updater),
    [controller]
  )
  const currentItems = scopeKey !== null && state?.scopeKey === scopeKey ? state.items : null
  return {
    items: currentItems ?? EMPTY,
    loading: scopeKey !== null && currentItems === null,
    refresh,
    setItems
  }
}
