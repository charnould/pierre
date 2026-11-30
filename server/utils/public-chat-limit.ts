import { createWindowLimiter, positiveInteger } from './public-rate-limit'

const DEFAULT_PER_WINDOW = 600
const DEFAULT_MAX_ACTIVE = 96

const windowLimiter = createWindowLimiter('PUBLIC_CHAT_PER_MINUTE', DEFAULT_PER_WINDOW)
let active = 0

export function beginPublicChat(
  address: string,
  now = Date.now()
): { ok: true; release: () => void } | { ok: false; retryAfter: number } {
  const decision = windowLimiter.check(address, now, false)
  if (!decision.ok) return decision
  if (active >= positiveInteger('SMOLVM_MAX_ACTIVE', DEFAULT_MAX_ACTIVE)) {
    return { ok: false, retryAfter: 1 }
  }
  windowLimiter.record(address)
  active += 1
  let released = false
  return {
    ok: true,
    release() {
      if (released) return
      released = true
      active = Math.max(0, active - 1)
    }
  }
}

export function resetPublicChatLimit(): void {
  windowLimiter.reset()
  active = 0
}
