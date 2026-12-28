const SWEEP_THRESHOLD = 512
const FIXED_WINDOW_MS = 60_000
const MAX_TRACKED_KEYS = 4_096

export type RateLimitResult = { ok: true } | { ok: false; retryAfter: number }

export function positiveInteger(name: string, fallback: number): number {
  const value = Number(Bun.env[name] ?? fallback)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function prune(timestamps: number[], windowMs: number, now: number): number[] {
  const cutoff = now - windowMs
  let first = 0
  while (first < timestamps.length && timestamps[first]! <= cutoff) first += 1
  return first > 0 ? timestamps.slice(first) : timestamps
}

export function createSlidingWindow(limit: number, windowMs: number) {
  const store = new Map<string, number[]>()

  function sweepIfLarge(now: number) {
    if (store.size < SWEEP_THRESHOLD) return
    for (const [key, timestamps] of store) {
      const recent = prune(timestamps, windowMs, now)
      if (recent.length === 0) store.delete(key)
      else if (recent.length !== timestamps.length) store.set(key, recent)
    }
  }

  function check(key: string, now: number): RateLimitResult {
    const recent = prune(store.get(key) ?? [], windowMs, now)
    if (recent.length === 0) {
      store.delete(key)
      return { ok: true }
    }
    store.set(key, recent)
    if (recent.length >= limit) {
      const oldest = recent[0] ?? now
      return {
        ok: false,
        retryAfter: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      }
    }
    return { ok: true }
  }

  function record(key: string, now: number): void {
    sweepIfLarge(now)
    if (!store.has(key) && store.size >= MAX_TRACKED_KEYS) {
      const oldestKey = store.keys().next().value
      if (oldestKey !== undefined) store.delete(oldestKey)
    }
    const recent = prune(store.get(key) ?? [], windowMs, now)
    recent.push(now)
    store.set(key, recent)
  }

  function consume(key: string, now: number): RateLimitResult {
    const status = check(key, now)
    if (!status.ok) return status
    record(key, now)
    return { ok: true }
  }

  function clear(key: string): void {
    store.delete(key)
  }

  function reset(): void {
    store.clear()
  }

  return { check, record, consume, clear, reset }
}

export function createFixedWindow(
  envName: string,
  defaultLimit: number,
  windowMs = FIXED_WINDOW_MS
) {
  const hits = new Map<string, number>()
  let windowStartedAt = 0

  return {
    check(address: string, now = Date.now(), commit = true): RateLimitResult {
      if (windowStartedAt === 0 || now < windowStartedAt || now - windowStartedAt >= windowMs) {
        hits.clear()
        windowStartedAt = now
      }
      const limit = positiveInteger(envName, defaultLimit)
      const count = hits.get(address) ?? 0
      if (count >= limit) {
        return {
          ok: false,
          retryAfter: Math.max(1, Math.ceil((windowStartedAt + windowMs - now) / 1000))
        }
      }
      if (commit) this.record(address)
      return { ok: true }
    },
    record(address: string): void {
      const count = hits.get(address) ?? 0
      if (hits.size >= MAX_TRACKED_KEYS && !hits.has(address)) {
        const oldest = hits.keys().next().value
        if (oldest !== undefined) hits.delete(oldest)
      }
      hits.set(address, count + 1)
    },
    reset(): void {
      hits.clear()
      windowStartedAt = 0
    }
  }
}
