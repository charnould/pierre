/** Formes et géométrie radiale adaptées de jeremy-prt/bloub (MIT). */

import { clamp, type MascotShape, r2 } from './look'

export const TAU = Math.PI * 2
export const PROFILE_SAMPLES = 64
export const BODY_R = 50
export const MASCOT_VIEWBOX_SIZE = 158
export const MASCOT_VIEWBOX_MIN = -(MASCOT_VIEWBOX_SIZE / 2)
export const MASCOT_VIEWBOX = `${MASCOT_VIEWBOX_MIN} ${MASCOT_VIEWBOX_MIN} ${MASCOT_VIEWBOX_SIZE} ${MASCOT_VIEWBOX_SIZE}`
export const MASCOT_BODY_VIEWBOX = `${-BODY_R} ${-BODY_R} ${BODY_R * 2} ${BODY_R * 2}`
export type MascotFit = 'scene' | 'body'
export function mascotViewBox(fit: MascotFit = 'scene') {
  return fit === 'body' ? MASCOT_BODY_VIEWBOX : MASCOT_VIEWBOX
}

type Pt = [number, number]
const ANGLES = Array.from({ length: PROFILE_SAMPLES }, (_, i) => (i / PROFILE_SAMPLES) * TAU)
const COS = ANGLES.map(Math.cos)
const SIN = ANGLES.map(Math.sin)

function normalize(radii: number[], max = 1) {
  const peak = Math.max(...radii)
  return peak <= 0 ? radii : radii.map((r) => (r * max) / peak)
}
function sampleA(fn: (a: number, i: number) => number, max = 1) {
  return normalize(ANGLES.map(fn), max)
}

function polyProfile(poly: Pt[]): number[] {
  const n = poly.length
  return ANGLES.map((_, k) => {
    const cosK = COS[k]!
    const sinK = SIN[k]!
    let best = 0
    for (let i = 0; i < n; i++) {
      const [ax, ay] = poly[i]!
      const [bx, by] = poly[(i + 1) % n]!
      const [ex, ey] = [bx - ax, by - ay]
      const den = cosK * ey - sinK * ex
      if (Math.abs(den) < 1e-9) continue
      const t = (ax * ey - ay * ex) / den
      const u = (ax * sinK - ay * cosK) / den
      if (t > best && u >= 0 && u <= 1) best = t
    }
    return best
  })
}

function hullProfile(x1: number, y1: number, r1: number, x2: number, y2: number, r2v: number) {
  const base = Math.atan2(y2 - y1, x2 - x1)
  const sp = Math.acos(clamp((r1 - r2v) / (Math.hypot(x2 - x1, y2 - y1) || 1e-6), -1, 1))
  function arc(cx: number, cy: number, r: number, a0: number, span: number): Pt[] {
    return Array.from({ length: 49 }, (_, i) => {
      const a = a0 + (span * i) / 48
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
    })
  }
  return polyProfile([
    ...arc(x1, y1, r1, base + sp, TAU - 2 * sp),
    ...arc(x2, y2, r2v, base - sp, 2 * sp)
  ])
}

function circlesProfile(circles: [number, number, number][]): number[] {
  return ANGLES.map((_, i) => {
    const cosI = COS[i]!
    const sinI = SIN[i]!
    let best = 0
    for (const [cx, cy, r] of circles) {
      const b = cosI * cx + sinI * cy
      const disc = b * b - (cx * cx + cy * cy - r * r)
      if (disc >= 0) best = Math.max(best, b + Math.sqrt(disc))
    }
    return best
  })
}

function regularPolyProfile(sides: number, radius: number, rc: number, rotDeg = 0): number[] {
  const v = Array.from({ length: sides }, (_, i): Pt => {
    const a = (rotDeg * Math.PI) / 180 + (i / sides) * TAU
    return [Math.cos(a) * (radius - rc), Math.sin(a) * (radius - rc)]
  })
  function norm(a: Pt, b: Pt) {
    return Math.atan2(a[0] - b[0], b[1] - a[1])
  }
  return polyProfile(
    v.flatMap((cur, i) => {
      const a0 = norm(v[(i - 1 + sides) % sides]!, cur)
      let d = norm(cur, v[(i + 1) % sides]!) - a0
      if (d > Math.PI) d -= TAU
      if (d < -Math.PI) d += TAU
      return Array.from({ length: 11 }, (_, k): Pt => {
        const a = a0 + (d * k) / 10
        return [cur[0] + Math.cos(a) * rc, cur[1] + Math.sin(a) * rc]
      })
    })
  )
}

const CLOUD: [number, number, number][] = [
  [-0.44, 0.2, 0.54],
  [0.46, 0.2, 0.5],
  [0.02, 0.3, 0.6],
  [-0.24, -0.3, 0.48],
  [0.3, -0.24, 0.44]
]

export const SHAPES: { id: MascotShape; radii: number[] }[] = [
  { id: 'cercle', radii: Array.from({ length: PROFILE_SAMPLES }, () => 1) },
  {
    id: 'galet',
    radii: sampleA((a) => 1 + 0.075 * Math.cos(2 * a + 0.5) + 0.035 * Math.cos(3 * a + 2.1), 1.02)
  },
  {
    id: 'squircle',
    radii: sampleA(
      (_, i) => (Math.abs(COS[i]!) ** 4.2 + Math.abs(SIN[i]!) ** 4.2) ** (-1 / 4.2),
      1.15
    )
  },
  { id: 'capsule', radii: hullProfile(-0.42, 0, 0.62, 0.42, 0, 0.62) },
  { id: 'triangle', radii: regularPolyProfile(3, 1.12, 0.34, -90) },
  { id: 'hexagone', radii: regularPolyProfile(6, 1.04, 0.26) },
  { id: 'nuage', radii: normalize(circlesProfile(CLOUD), 1.02) },
  {
    id: 'goutte',
    radii: normalize(hullProfile(0, 0.28, 0.66, 0, -0.96, 0.05), 1.04)
  }
]

export const SHAPE_BY_ID = new Map(SHAPES.map((s) => [s.id, s]))
export function mascotRadii(shape: MascotShape): number[] {
  return SHAPE_BY_ID.get(shape)!.radii
}

export function radiusAtAngle(radii: number[], angle: number): number {
  const n = radii.length
  const t = ((((angle / TAU) % 1) + 1) % 1) * n
  const i = Math.floor(t)
  const a = radii[i % n] ?? 1
  return a + ((radii[(i + 1) % n] ?? 1) - a) * (t - i)
}

export function mascotBodyPath(shape: MascotShape): string {
  const pts: Pt[] = mascotRadii(shape).map((r, i) => [r * COS[i]! * BODY_R, r * SIN[i]! * BODY_R])
  const n = pts.length
  const first = pts[0]!
  let d = `M${r2(first[0])} ${r2(first[1])}`
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[(i - 1 + n) % n]!
    const [x1, y1] = pts[i]!
    const [x2, y2] = pts[(i + 1) % n]!
    const [x3, y3] = pts[(i + 2) % n]!
    d += `C${r2(x1 + (x2 - x0) / 6)} ${r2(y1 + (y2 - y0) / 6)} ${r2(x2 - (x3 - x1) / 6)} ${r2(y2 - (y3 - y1) / 6)} ${r2(x2)} ${r2(y2)}`
  }
  return `${d}Z`
}
