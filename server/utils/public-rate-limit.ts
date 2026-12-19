const WINDOW_MS = 60_000
const DEFAULT_MODEL_PER_MINUTE = 60
const DEFAULT_TELEMETRY_PER_MINUTE = 120
const MAX_TRACKED_KEYS = 4_096

const LOCAL_ADDRESSES = new Set(['local', '127.0.0.1', '::1', '100.96.0.1'])

export const positiveInteger = (name: string, fallback: number): number => {
  const value = Number(Bun.env[name] ?? fallback)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

type RateLimitDecision = { ok: true } | { ok: false; retryAfter: number }

export function createWindowLimiter(envName: string, defaultLimit: number) {
  const hits = new Map<string, number>()
  let windowStartedAt = 0

  return {
    check(address: string, now = Date.now(), commit = true): RateLimitDecision {
      if (windowStartedAt === 0 || now < windowStartedAt || now - windowStartedAt >= WINDOW_MS) {
        hits.clear()
        windowStartedAt = now
      }
      const limit = positiveInteger(envName, defaultLimit)
      const count = hits.get(address) ?? 0
      if (count >= limit) {
        return {
          ok: false,
          retryAfter: Math.max(1, Math.ceil((windowStartedAt + WINDOW_MS - now) / 1000))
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

const modelLimiters = {
  carl: createWindowLimiter('CARL_PER_MINUTE', DEFAULT_MODEL_PER_MINUTE),
  mario: createWindowLimiter('MARIO_PER_MINUTE', DEFAULT_MODEL_PER_MINUTE)
}
const telemetryLimiter = createWindowLimiter('TELEMETRY_PER_MINUTE', DEFAULT_TELEMETRY_PER_MINUTE)

export function checkModelRateLimit(
  model: keyof typeof modelLimiters,
  address: string,
  now = Date.now()
): RateLimitDecision {
  if (LOCAL_ADDRESSES.has(address)) return { ok: true }
  return modelLimiters[model].check(address, now)
}

export function checkTelemetryRateLimit(address: string, now = Date.now()): RateLimitDecision {
  return telemetryLimiter.check(address, now)
}

export function resetPublicRateLimits(): void {
  modelLimiters.carl.reset()
  modelLimiters.mario.reset()
  telemetryLimiter.reset()
}
