import { createFixedWindow, type RateLimitResult } from './rate-limit'

const DEFAULT_MODEL_PER_MINUTE = 60
const DEFAULT_TELEMETRY_PER_MINUTE = 120
const LOCAL_ADDRESSES = new Set(['local', '127.0.0.1', '::1', '100.96.0.1'])

const modelLimiters = {
  carl: createFixedWindow('CARL_PER_MINUTE', DEFAULT_MODEL_PER_MINUTE),
  mario: createFixedWindow('MARIO_PER_MINUTE', DEFAULT_MODEL_PER_MINUTE)
}
const telemetryLimiter = createFixedWindow('TELEMETRY_PER_MINUTE', DEFAULT_TELEMETRY_PER_MINUTE)

export function checkModelRateLimit(
  model: keyof typeof modelLimiters,
  address: string,
  now = Date.now()
): RateLimitResult {
  if (LOCAL_ADDRESSES.has(address)) return { ok: true }
  return modelLimiters[model].check(address, now)
}

export function checkTelemetryRateLimit(address: string, now = Date.now()): RateLimitResult {
  return telemetryLimiter.check(address, now)
}

export function resetPublicRateLimits(): void {
  modelLimiters.carl.reset()
  modelLimiters.mario.reset()
  telemetryLimiter.reset()
}
