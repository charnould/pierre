/** Coalesces rapid callbacks to one invocation per animation frame (with optional min interval). */
export function createRafThrottle(flush: () => void, minIntervalMs = 0) {
  let rafId = 0
  let lastFlushAt: number | null = null

  function runOnFrame(timestamp: number) {
    if (lastFlushAt !== null && timestamp - lastFlushAt < minIntervalMs) {
      rafId = requestAnimationFrame(runOnFrame)
      return
    }
    rafId = 0
    lastFlushAt = timestamp
    flush()
  }

  function cancel() {
    if (!rafId) return
    cancelAnimationFrame(rafId)
    rafId = 0
  }

  function schedule() {
    if (!rafId) rafId = requestAnimationFrame(runOnFrame)
  }

  function flushNow() {
    cancel()
    lastFlushAt = null
    flush()
  }

  return { schedule, flushNow, cancel }
}
