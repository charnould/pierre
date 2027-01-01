import { type AvatarHex, parseAvatarHex } from '@pierre/shared/avatar'

export function clamp(v: number, lo = 0, hi = 1) {
  return v < lo ? lo : v > hi ? hi : v
}
export function r2(v: number) {
  return Math.round(v * 100) / 100
}

export function createRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const MASCOT_SHAPES = [
  'cercle',
  'galet',
  'squircle',
  'capsule',
  'triangle',
  'hexagone',
  'nuage',
  'goutte'
] as const

export type MascotShape = (typeof MASCOT_SHAPES)[number]
export type MascotColor = AvatarHex
export type MascotLook = {
  shape: MascotShape
  color: MascotColor
  badgeColor: MascotColor
}

export const DEFAULT_MASCOT_SHAPE: MascotShape = 'galet'
export const DEFAULT_MASCOT_COLOR: AvatarHex = '#5a7eb5'
export const DEFAULT_MASCOT_BADGE_COLOR: AvatarHex = '#ff6a45'
export const DEFAULT_MASCOT_LOOK: MascotLook = {
  shape: DEFAULT_MASCOT_SHAPE,
  color: DEFAULT_MASCOT_COLOR,
  badgeColor: DEFAULT_MASCOT_BADGE_COLOR
}
export const MASCOT_REST_GAZE = { x: -0.34, y: 0.28 } as const

const SHAPE_SET = new Set<string>(MASCOT_SHAPES)
export function isMascotShape(v: unknown): v is MascotShape {
  return typeof v === 'string' && SHAPE_SET.has(v)
}
export function parseMascotShape(v: unknown): MascotShape | undefined {
  return isMascotShape(v) ? v : undefined
}
export function parseMascotColor(v: unknown): MascotColor | undefined {
  return parseAvatarHex(typeof v === 'string' ? v.toLowerCase() : v) ?? undefined
}
export function mascotLooksEqual(a: MascotLook, b: MascotLook) {
  return a.shape === b.shape && a.color === b.color && a.badgeColor === b.badgeColor
}

function byteHex(n: number) {
  return Math.round(clamp(n, 0, 255))
    .toString(16)
    .padStart(2, '0')
}
function hexToRgb(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

function mixRgb(hex: string, toward: number, amount: number): MascotColor {
  const t = clamp(amount)
  const [r, g, b] = hexToRgb(parseMascotColor(hex) ?? DEFAULT_MASCOT_COLOR)
  return `#${byteHex(r + (toward - r) * t)}${byteHex(g + (toward - g) * t)}${byteHex(b + (toward - b) * t)}`
}

export function lightenHex(hex: string, amount = 0.5) {
  return mixRgb(hex, 255, amount)
}
export function darkenHex(hex: string, amount = 0.55) {
  return mixRgb(hex, 0, amount)
}

function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as [number, number, number]
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

export function hslToHex(h: number, s: number, l: number): MascotColor {
  const hue = ((h % 360) + 360) % 360
  const a = s * Math.min(l, 1 - l)
  function ch(n: number) {
    const k = (n + hue / 30) % 12
    return byteHex(255 * (l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)))
  }
  return `#${ch(0)}${ch(8)}${ch(4)}`
}

export function shiftHue(hex: string, dH: number, dS = 0, dL = 0): MascotColor {
  const [h, s, l] = hexToHsl(parseMascotColor(hex) ?? DEFAULT_MASCOT_COLOR)
  return hslToHex(h + dH, clamp(s + dS), clamp(l + dL))
}

const POOLS = [
  ['cool', 22, 10, 2, 12, 56, 12, [-48, -32, 0.16, 0.08, -0.04], 0.5, 0.1],
  ['warm', 10, 12, 28, 8, 48, 10, [42, 40, 0.18, 0.1, 0.04], 0.46, 0.1],
  ['deep', -26, -8, 22, 10, 52, 10, [-82, -28, 0.14, -0.06, -0.04], 0.4, 0.1],
  ['caustic', -14, -8, -12, -8, 32, 8, [-58, -18, 0.1, 0.14, 0.05], 0.28, 0.08],
  ['sheen', -14, -8, -18, -8, 44, 8, null, 0.28, 0.08],
  ['limb', -40, -8, -42, -8, 54, 8, null, 0.3, 0.08]
] as const

/** Volume + iridescence derived from one picker colour. Seeded, stable per hex. */
export function mascotBodyPaint(color: MascotColor) {
  const hex = parseMascotColor(color) ?? DEFAULT_MASCOT_COLOR
  const rng = createRng(Number.parseInt(hex.slice(1), 16))
  const s = hexToHsl(hex)[1]
  const sat = s < 0.28 ? 0.34 - s : 0.14
  function j(base: number, span: number) {
    return r2(base + rng() * span)
  }
  function sh([dh, dhS, ds, dl, dlS]: readonly [number, number, number, number, number]) {
    return shiftHue(hex, dh + rng() * dhS, ds + sat, dl + rng() * dlS)
  }
  const wash = shiftHue(hex, -28 - rng() * 16, 0.12 + sat * 0.35, 0.12 + rng() * 0.05)
  const lit = lightenHex(wash, 0.28 + rng() * 0.08)

  return {
    vol: {
      cx: j(-16, -10),
      cy: j(-20, -10),
      r: j(92, 14),
      lit,
      wash,
      mid: hex,
      blush: shiftHue(hex, 32 + rng() * 28, 0.1 + sat * 0.4, 0.06 + rng() * 0.04),
      dim: shiftHue(hex, -12 + rng() * 10, 0.08 + sat * 0.2, -0.08 - rng() * 0.04)
    },
    pools: POOLS.map(([id, x, xS, y, yS, r, rS, tint, op, opS]) => ({
      id,
      cx: j(x, xS),
      cy: j(y, yS),
      r: j(r, rS),
      color: tint ? sh(tint) : lit,
      opacity: j(op, opS)
    })),
    rim: { color: sh([-8, 14, 0.16, -0.06, -0.04]), opacity: j(0.32, 0.08) }
  }
}

export function randomMascotLook(avoid?: MascotLook, rnd = Math.random): MascotLook {
  function hex() {
    return hslToHex(rnd() * 360, 0.48 + rnd() * 0.38, 0.4 + rnd() * 0.22)
  }
  for (let i = 0; ; i++) {
    const idx = Math.min(MASCOT_SHAPES.length - 1, Math.floor(rnd() * MASCOT_SHAPES.length))
    const next: MascotLook = {
      shape: MASCOT_SHAPES[idx]!,
      color: hex(),
      badgeColor: hex()
    }
    if (i === 7 || !avoid || !mascotLooksEqual(next, avoid)) return next
  }
}
