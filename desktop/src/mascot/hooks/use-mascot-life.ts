import { useEffect, useRef, useState } from 'react'

import { clamp, MASCOT_REST_GAZE } from '../look'
import {
  easeInOutCubic,
  ORBIT_DURATION,
  ORBIT_PASTILLE_AT,
  PASTILLE_POP_S,
  pastillePopScale,
  shouldPlayOrbit,
  shouldPlayPastillePop
} from '../orbit'

export type MascotWait = { min: number; max: number; bias: 'flat' | 'square' }
export const IDLE_MODE = {
  wait: { min: 2200, max: 8000, bias: 'square' } as MascotWait,
  clips: [
    { id: 'blink', weight: 58 },
    { id: 'blink-double', weight: 13 },
    { id: 'glance', weight: 15 }
  ] as const
}

export const REST_GAZE = MASCOT_REST_GAZE
export { easeInOutCubic, shouldPlayOrbit, shouldPlayPastillePop }

export function waitMs(wait: MascotWait, t: number) {
  const u = clamp(t)
  return wait.min + (wait.max - wait.min) * (wait.bias === 'square' ? u * u : u)
}

export function pickWeighted<T>(items: readonly { id: T; weight: number }[], t: number): T {
  let cursor = clamp(t) * items.reduce((sum, item) => sum + item.weight, 0)
  for (const item of items) {
    cursor -= item.weight
    if (cursor <= 0) return item.id
  }
  return items[items.length - 1]!.id
}

export function easeInQuad(t: number) {
  return clamp(t) ** 2
}
export function easeOutCubic(t: number) {
  return 1 - (1 - clamp(t)) ** 3
}
export function breatheScale(nowMs: number, periodMs = 2400, amplitude = 0.045) {
  return (
    1 + amplitude * ((1 - Math.cos((nowMs / (periodMs <= 0 ? 2400 : periodMs)) * Math.PI * 2)) / 2)
  )
}

function evalBlink(ms: number) {
  return ms < 90 ? 1 - 0.82 * easeInQuad(ms / 90) : 0.18 + 0.82 * easeOutCubic((ms - 90) / 170)
}

const REST = {
  gazeX: REST_GAZE.x as number,
  gazeY: REST_GAZE.y as number,
  blink: 1,
  squash: 1,
  orbitT: null as number | null,
  pastilleScale: 1
}
type LifeFrame = typeof REST
export type MascotLife = LifeFrame & { showPastille: boolean }

type Phase =
  | { kind: 'idle'; at: number }
  | { kind: 'blink'; at: number; doubles: boolean }
  | { kind: 'glance'; at: number; toX: number; toY: number; hold: number }
  | { kind: 'orbit'; at: number }
  | { kind: 'pop'; at: number }

export function useMascotLife(
  unreadCount: number,
  reduceMotion: boolean | null,
  random = Math.random,
  allowOrbit = true
): MascotLife {
  const [frame, setFrame] = useState(REST)
  const prevUnread = useRef(unreadCount)
  const phaseRef = useRef<Phase>({ kind: 'idle', at: 0 })

  useEffect(() => {
    const prev = prevUnread.current
    prevUnread.current = unreadCount
    const k = phaseRef.current.kind
    if (reduceMotion) return
    if (allowOrbit && shouldPlayOrbit(prev, unreadCount)) {
      phaseRef.current = { kind: 'orbit', at: performance.now() }
    } else if (shouldPlayPastillePop(prev, unreadCount) && k !== 'orbit' && k !== 'pop') {
      phaseRef.current = { kind: 'pop', at: performance.now() }
    }
  }, [allowOrbit, reduceMotion, unreadCount])

  useEffect(() => {
    if (reduceMotion) return
    function idle(now: number): Phase {
      return {
        kind: 'idle',
        at: now + waitMs(IDLE_MODE.wait, random())
      }
    }
    function startClip(now: number): Phase {
      const id = pickWeighted(IDLE_MODE.clips, random())
      if (id !== 'glance') return { kind: 'blink', at: now, doubles: id === 'blink-double' }
      const toX = REST_GAZE.x + (random() < 0.5 ? -0.32 : 0.32)
      const toY = REST_GAZE.y + random() * 0.18 - 0.08
      return { kind: 'glance', at: now, toX, toY, hold: 280 + random() * 220 }
    }
    if (phaseRef.current.kind === 'idle' && phaseRef.current.at === 0) {
      phaseRef.current = idle(performance.now())
    }

    function step(now: number): LifeFrame {
      function f(patch?: Partial<LifeFrame>) {
        return { ...REST, squash: breatheScale(now), ...patch }
      }
      const p = phaseRef.current
      const ms = Math.max(0, now - p.at)
      if (p.kind === 'orbit') {
        const t = ms / 1000
        if (t < ORBIT_DURATION) {
          const pastilleScale = t >= ORBIT_PASTILLE_AT ? pastillePopScale(t - ORBIT_PASTILLE_AT) : 1
          return f({ orbitT: t, pastilleScale })
        }
        phaseRef.current = idle(now)
      } else if (p.kind === 'pop') {
        const t = ms / 1000
        if (t < PASTILLE_POP_S) return f({ pastilleScale: pastillePopScale(t) })
        phaseRef.current = idle(now)
      } else if (p.kind === 'idle') {
        if (now >= p.at) phaseRef.current = startClip(now)
      } else if (p.kind === 'blink') {
        if (ms < (p.doubles ? 640 : 260)) {
          return f({
            blink: ms < 260 ? evalBlink(ms) : ms >= 380 ? evalBlink(ms - 380) : 1
          })
        }
        phaseRef.current = idle(now)
      } else {
        const back = 560 + p.hold
        if (ms < back + 680) {
          const k =
            ms < 560
              ? easeInOutCubic(ms / 560)
              : ms < back
                ? 1
                : 1 - easeInOutCubic((ms - back) / 680)
          function lerp(a: number, b: number) {
            return a + (b - a) * k
          }
          return f({
            gazeX: lerp(REST_GAZE.x, p.toX),
            gazeY: lerp(REST_GAZE.y, p.toY)
          })
        }
        phaseRef.current = idle(now)
      }
      return f()
    }

    let rafId = 0
    function tick(now: number) {
      setFrame(step(now))
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [random, reduceMotion])

  const active = reduceMotion ? REST : frame
  const showPastille =
    unreadCount > 0 && (active.orbitT === null || active.orbitT >= ORBIT_PASTILLE_AT)
  return { ...active, showPastille }
}
