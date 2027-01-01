/** Anneaux d’orbit, visage sphérique et pastille adaptés de jeremy-prt/bloub (MIT). */

import { clamp, createRng, hslToHex, r2 } from './look'
import { BODY_R, radiusAtAngle, TAU } from './profiles'

export const ORBIT_DURATION = 3.6
export const ORBIT_PASTILLE_AT = 2.5
export const PASTILLE_POP_S = 0.45
export const NOTIF_POP = 1.14

type Vec3 = [number, number, number]
const DEG = Math.PI / 180
const rng = createRng(0xa11ce)
const RINGS = Array.from({ length: 6 }, (_, i) => ({
  a: 1.3 + rng() * 0.1,
  k: 0.05 + rng() * 0.4,
  tilt: (i / 6) * Math.PI + rng() * 0.5,
  speed: 3 + rng() * 0.7,
  phase: rng() * TAU,
  sweep: 0.6 + rng() * 0.25,
  hue: (i * 360) / 6 + rng() * 30,
  hueSpan: 60 + rng() * 60,
  width: 0.05 + rng() * 0.012
}))

function wheel(hue: number) {
  return hslToHex(hue, 0.55, 0.62)
}

export function easeInOutCubic(t: number): number {
  const u = clamp(t)
  return u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2
}

export function orbitArcs(t: number, scale = BODY_R) {
  const fade = clamp(t / 0.8) * clamp((ORBIT_DURATION - t) / 0.9)
  return RINGS.flatMap((s, idx) => {
    const opacity = fade * clamp((t - idx * 0.13) / 0.3)
    if (opacity <= 0.01) return []
    const cu = Math.cos(s.tilt)
    const su = Math.sin(s.tilt)
    const kz = Math.sqrt(Math.max(0, 1 - s.k * s.k))
    const spin = s.phase + t * s.speed * TAU
    const span = s.sweep * TAU
    let front = ''
    let back = ''
    let prev: boolean | null = null
    for (let i = 0; i <= 64; i++) {
      const th = spin + (i / 64) * span
      const ct = Math.cos(th)
      const st = Math.sin(th)
      const sx = r2(s.a * (ct * cu - st * su * s.k) * scale)
      const sy = r2((s.a * (ct * su + st * cu * s.k) + 0.1) * scale)
      const behind = s.a * st * kz < 0
      const seg = `${behind !== prev ? 'M' : 'L'}${sx} ${sy}`
      if (behind) back += seg
      else front += seg
      prev = behind
    }
    const [gx, gy, cy] = [cu * s.a * scale, su * s.a * scale, 0.1 * scale]
    return [
      {
        id: `rg${idx}`,
        front,
        back,
        width: s.width * scale,
        opacity,
        box: { x1: r2(-gx), y1: r2(cy - gy), x2: r2(gx), y2: r2(cy + gy) },
        stops: [wheel(s.hue), wheel(s.hue + s.hueSpan * 0.5), wheel(s.hue + s.hueSpan)]
      }
    ]
  })
}

export function orbitIdleBlend(t: number) {
  return clamp((t - 2.6) / 0.7)
}

function spinVec(u: Vec3, v: Vec3, deg: number): [Vec3, Vec3] {
  const [c, s] = [Math.cos(deg * DEG), Math.sin(deg * DEG)]
  return [
    [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s],
    [v[0] * c - u[0] * s, v[1] * c - u[1] * s, v[2] * c - u[2] * s]
  ]
}

export function orbitEyes(t: number, radii: number[], eyelid: number) {
  const back = easeInOutCubic(clamp((t - 1.6) / 0.9))
  const [hw, hh] = [0.105 * BODY_R, (0.2 + back * 0.035) * BODY_R]
  const r = Math.min(hw, hh)
  function arc(x: number, y: number) {
    return `A${r2(r)} ${r2(r)} 0 0 1 ${r2(x)} ${r2(y)}`
  }
  const d = `M${r2(-hw)} ${r2(-hh + r)}${arc(-hw + r, -hh)}L${r2(hw - r)} ${r2(-hh)}${arc(hw, -hh + r)}L${r2(hw)} ${r2(hh - r)}${arc(hw - r, hh)}L${r2(-hw + r)} ${r2(hh)}${arc(-hw, hh - r)}Z`
  const lid = 0.06 + 0.94 * clamp(eyelid)
  let [f, right] = spinVec([0, 0, 1], [1, 0, 0], 28.49 + Math.sin(t * 6.5) * 65 * (1 - back))
  let down: Vec3
  ;[down, f] = spinVec([0, 1, 0], f, -4 + back * 32)
  ;[right, down] = spinVec(right, down, -13)
  return [-1, 1].flatMap((side) => {
    const [ef, er] = spinVec(f, right, 15.46 * side)
    if (ef[2] <= 0.02) return []
    const [x, y] = [ef[0] * BODY_R, ef[1] * BODY_R]
    const fit = radiusAtAngle(radii, Math.atan2(y, x))
    const transform = `matrix(${r2(er[0])},${r2(er[1] * lid)},${r2(down[0])},${r2(down[1] * lid)},${r2(x * fit)},${r2(y * fit)})`
    return [{ d, transform, opacity: clamp(ef[2] / 0.12) }]
  })
}

export function pastilleLayout(radii: number[], scale: number) {
  const a = -42 * DEG
  const dist = radiusAtAngle(radii, a) * 1.003 * BODY_R
  const r = 0.15 * BODY_R * scale
  return {
    cx: Math.cos(a) * dist,
    cy: Math.sin(a) * dist,
    r,
    notch: r + 0.054 * BODY_R
  }
}

export function pastillePopScale(local: number): number {
  const p = clamp(local / PASTILLE_POP_S)
  return p >= 1 ? 1 : 1 + (NOTIF_POP - 1) * Math.sin(p * Math.PI) * (1 - p * 0.35)
}

export function shouldPlayOrbit(prev: number, next: number) {
  return next > prev
}
export function shouldPlayPastillePop(prev: number, next: number) {
  return prev > 0 && next > prev
}
