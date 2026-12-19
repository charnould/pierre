type WindowTimerEntry = {
  id: number
  delay: number
  cleared: boolean
  fn: () => void
}

export function spyWindowTimers(passthrough: (delay: number) => boolean = () => false): {
  scheduled: WindowTimerEntry[]
  restore: () => void
} {
  const originalSetTimeout = window.setTimeout.bind(window)
  const originalClearTimeout = window.clearTimeout.bind(window)
  // Negative IDs never collide with positive real happy-dom timer IDs in the shared worker.
  let nextId = 0
  const scheduled: WindowTimerEntry[] = []

  window.setTimeout = ((fn: TimerHandler, delay?: number) => {
    const normalizedDelay = Number(delay ?? 0)
    if (passthrough(normalizedDelay)) return originalSetTimeout(fn, normalizedDelay)

    const entry: WindowTimerEntry = {
      id: --nextId,
      delay: normalizedDelay,
      cleared: false,
      fn: () => {
        if (!entry.cleared && typeof fn === 'function') (fn as () => void)()
      }
    }
    scheduled.push(entry)
    return entry.id
  }) as typeof window.setTimeout

  window.clearTimeout = ((id: number) => {
    const entry = scheduled.find((item) => item.id === id)
    if (entry) entry.cleared = true
    else originalClearTimeout(id)
  }) as typeof window.clearTimeout

  return {
    scheduled,
    restore() {
      window.setTimeout = originalSetTimeout
      window.clearTimeout = originalClearTimeout
    }
  }
}
