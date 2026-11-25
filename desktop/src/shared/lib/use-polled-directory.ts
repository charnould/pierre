import { useCallback, useEffect, useState } from 'react'

import { createRequestSequencer } from '@/shared/lib/request-sequencer'

type DirectoryState<T> = {
  scopeKey: string
  items: T[]
}

type IntervalOption<T> = number | ((items: readonly T[]) => number)

const EMPTY: never[] = []

function resolveDelay<T>(intervalMs: IntervalOption<T>, items: readonly T[]): number {
  return typeof intervalMs === 'function' ? intervalMs(items) : intervalMs
}

type PollConfig = {
  scopeKey: string | null
  enabled: boolean
}

function createPollController<T>(
  commit: (next: DirectoryState<T> | null) => void,
  initialFetcher: () => Promise<T[] | null>,
  initialIntervalMs: IntervalOption<T>
) {
  const sequencer = createRequestSequencer()
  let config: PollConfig | null = null
  let currentFetcher = initialFetcher
  let currentIntervalMs = initialIntervalMs
  let items: T[] | null = null
  let skipNextResumeLoad = false
  let timer: number | null = null
  let scheduledDelay: number | null = null

  const clearTimer = () => {
    if (timer === null) return
    window.clearTimeout(timer)
    timer = null
    scheduledDelay = null
  }

  const schedule = (scopeKey: string, rows: readonly T[]) => {
    clearTimer()
    if (!config?.enabled || config.scopeKey !== scopeKey) return

    scheduledDelay = resolveDelay(currentIntervalMs, rows)
    timer = window.setTimeout(() => {
      timer = null
      scheduledDelay = null
      if (!config?.enabled || config.scopeKey !== scopeKey) return
      void load(scopeKey)
    }, scheduledDelay)
  }

  const load = async (scopeKey: string): Promise<boolean> => {
    if (config?.scopeKey !== scopeKey) return false
    clearTimer()
    const fetcher = currentFetcher
    const token = sequencer.begin()
    let data: T[] | null = null
    try {
      data = await fetcher()
    } catch {
      data = null
    }
    if (!sequencer.isCurrent(token) || config?.scopeKey !== scopeKey) return false

    if (data !== null) {
      items = data
      commit({ scopeKey, items: data })
    } else if (items === null) {
      items = []
      commit({ scopeKey, items })
    }

    schedule(scopeKey, items)
    return data !== null
  }

  return {
    setHandlers(fetcher: () => Promise<T[] | null>, intervalMs: IntervalOption<T>) {
      currentFetcher = fetcher
      currentIntervalMs = intervalMs
    },

    configure(next: PollConfig) {
      const previous = config
      config = next

      if (!previous || previous.scopeKey !== next.scopeKey) {
        sequencer.begin()
        clearTimer()
        items = null
        skipNextResumeLoad = false
        commit(null)
        if (next.enabled && next.scopeKey !== null) void load(next.scopeKey)
        return
      }

      if (previous.enabled && !next.enabled) {
        sequencer.begin()
        clearTimer()
        return
      }

      if (!previous.enabled && next.enabled && next.scopeKey !== null) {
        if (skipNextResumeLoad && items !== null) {
          skipNextResumeLoad = false
          schedule(next.scopeKey, items)
        } else {
          void load(next.scopeKey)
        }
        return
      }

      if (!next.enabled || next.scopeKey === null || timer === null) return
      const nextDelay = resolveDelay(currentIntervalMs, items ?? EMPTY)
      if (nextDelay !== scheduledDelay) schedule(next.scopeKey, items ?? EMPTY)
    },

    async refresh() {
      const scopeKey = config?.scopeKey ?? null
      if (scopeKey === null) return
      skipNextResumeLoad = false
      const ok = await load(scopeKey)
      if (ok && config && !config.enabled && config.scopeKey === scopeKey) {
        skipNextResumeLoad = true
      }
    },

    update(updater: (previous: T[]) => T[]) {
      if (!config || config.scopeKey === null) return
      const scopeKey = config.scopeKey
      sequencer.begin()
      const nextItems = updater(items ?? [])
      items = nextItems
      commit({ scopeKey, items: nextItems })
      if (config.enabled) {
        const nextDelay = resolveDelay(currentIntervalMs, nextItems)
        if (timer === null || nextDelay !== scheduledDelay) {
          schedule(scopeKey, nextItems)
        }
      }
    },

    dispose() {
      config = null
      items = null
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
}): {
  items: T[]
  loading: boolean
  refresh: () => Promise<void>
  setItems: (updater: (prev: T[]) => T[]) => void
} {
  const { scopeKey, enabled, intervalMs = 15_000, fetcher } = options
  const [state, setState] = useState<DirectoryState<T> | null>(null)
  const [controller] = useState(() => createPollController<T>(setState, fetcher, intervalMs))
  const scalarInterval = typeof intervalMs === 'number' ? intervalMs : null

  useEffect(() => {
    controller.setHandlers(fetcher, intervalMs)
  }, [controller, fetcher, intervalMs])

  useEffect(() => {
    controller.configure({ scopeKey, enabled })
  }, [controller, enabled, scalarInterval, scopeKey])

  useEffect(() => () => controller.dispose(), [controller])

  const refresh = useCallback(() => controller.refresh(), [controller])
  const setItems = useCallback(
    (updater: (previous: T[]) => T[]) => controller.update(updater),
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
