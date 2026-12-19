import { createSlidingWindow, type RateLimitResult } from '../rate-limit'

const WINDOW_MS = 60_000
const SUBMIT_LIMIT_PER_MINUTE = 30
const SPEECH_LIMIT_PER_MINUTE = 30
const PASSWORD_FAIL_WINDOW_MS = 10 * 60_000
const PASSWORD_FAIL_LIMIT = 10

const submitLimiter = createSlidingWindow(SUBMIT_LIMIT_PER_MINUTE, WINDOW_MS)
const speechLimiter = createSlidingWindow(SPEECH_LIMIT_PER_MINUTE, WINDOW_MS)
const passwordFailureLimiter = createSlidingWindow(PASSWORD_FAIL_LIMIT, PASSWORD_FAIL_WINDOW_MS)

export function checkIntakeSubmitLimit(address: string, now = Date.now()): RateLimitResult {
  return submitLimiter.consume(address, now)
}

export function checkIntakeSpeechLimit(address: string, now = Date.now()): RateLimitResult {
  return speechLimiter.consume(address, now)
}

export function checkIntakePasswordLimit(
  address: string,
  token: string,
  now = Date.now()
): RateLimitResult {
  return passwordFailureLimiter.check(`${address}:${token}`, now)
}

export function recordIntakePasswordFailure(
  address: string,
  token: string,
  now = Date.now()
): void {
  passwordFailureLimiter.record(`${address}:${token}`, now)
}

export function resetIntakeRateLimits(): void {
  submitLimiter.reset()
  speechLimiter.reset()
  passwordFailureLimiter.reset()
}
