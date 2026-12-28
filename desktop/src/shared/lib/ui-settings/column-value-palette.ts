import {
  type ColumnValuesConfig,
  type ColumnValueStyle,
  lookupNormalized,
  normalizeColumnValueKey,
  parseHexColor
} from './tickets-table'

export const COLUMN_VALUE_FAMILY_COUNT = 12
export const COLUMN_VALUE_VARIANTS_PER_FAMILY = 15
export const COLUMN_VALUE_PALETTE_SIZE =
  COLUMN_VALUE_FAMILY_COUNT * COLUMN_VALUE_VARIANTS_PER_FAMILY
export type ColumnValueColorFamily = {
  id: string
  variants: ColumnValueStyle[]
}

type FamilyTuple = readonly [string, string, string, number, number, number, boolean?]

const CURATED_FAMILIES: readonly FamilyTuple[] = [
  ['crimson', '#FCD2D2', '#8F1818', 24, 0.082, 0.165],
  ['vermilion', '#FDD8BC', '#9A3412', 50, 0.088, 0.155],
  ['amber', '#FDE5A8', '#78350F', 84, 0.095, 0.12],
  ['lime', '#DDF2AE', '#365314', 124, 0.095, 0.125],
  ['emerald', '#BCEFD4', '#065F46', 158, 0.085, 0.118],
  ['teal', '#B8EFEA', '#115E59', 188, 0.078, 0.095],
  ['sky', '#BFE4FD', '#075985', 236, 0.082, 0.125],
  ['cobalt', '#CAD8FE', '#1E3A8A', 264, 0.082, 0.155],
  ['indigo', '#DAD0FE', '#3B218F', 288, 0.085, 0.165],
  ['plum', '#F0C8F5', '#6B1A78', 320, 0.088, 0.16],
  ['rose', '#FCCAE0', '#8D154B', 352, 0.085, 0.158],
  ['stone', '#DFDDD8', '#33302D', 65, 0.008, 0.008, true]
]

function oklabToRgb(lightness: number, a: number, b: number): [number, number, number] {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

function oklchToHex(lightness: number, chroma: number, hueDeg: number): string {
  const rad = ((((hueDeg % 360) + 360) % 360) * Math.PI) / 180
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)]
  function ok(rgb: [number, number, number]) {
    return rgb.every((c) => c >= 0 && c <= 1)
  }
  let rgb = oklabToRgb(lightness, chroma * cos, chroma * sin)
  if (!ok(rgb) && chroma > 0) {
    let [lo, hi] = [0, chroma]
    for (let step = 0; step < 16; step++) {
      const mid = (lo + hi) / 2
      const cand = oklabToRgb(lightness, mid * cos, mid * sin)
      if (ok(cand)) [lo, rgb] = [mid, cand]
      else hi = mid
    }
  }
  return `#${rgb
    .map((v) => {
      const c = Math.min(1, Math.max(0, v))
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
      return Math.round(Math.min(1, Math.max(0, s)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`.toUpperCase()
}

export function pairKey(style: ColumnValueStyle): string {
  return `${style.bgColor}|${style.textColor}`
}

function buildVariants([, bgColor, textColor, hue, bgC, fgC, neutral]: FamilyTuple) {
  const anchor: ColumnValueStyle = { bgColor, textColor }
  const variants: ColumnValueStyle[] = [anchor]
  const seen = new Set([pairKey(anchor)])
  for (let i = 0; i < COLUMN_VALUE_VARIANTS_PER_FAMILY - 1; i++) {
    const dH = (i % 2 ? -1 : 1) * (3 + Math.floor(i / 2) * 1.5)
    const cScale = 0.88 + ((i * 5) % 7) * 0.055
    const cand: ColumnValueStyle = neutral
      ? {
          bgColor: oklchToHex(0.895 - (i % 7) * 0.01, bgC, hue + dH),
          textColor: oklchToHex(0.28 + (i % 5) * 0.02, fgC, hue)
        }
      : {
          bgColor: oklchToHex(0.85 + ((i * 3) % 7) * 0.009, bgC * cScale, hue + dH),
          textColor: oklchToHex(0.29 + ((i * 2) % 7) * 0.011, fgC * cScale, hue + dH)
        }
    const pair = !seen.has(pairKey(cand))
      ? cand
      : {
          bgColor: oklchToHex(0.88 - i * 0.004, bgC + 0.004 * (i % 3), hue + i * 2),
          textColor: oklchToHex(0.3 + i * 0.006, fgC, hue - i)
        }
    seen.add(pairKey(pair))
    variants.push(pair)
  }
  return variants
}

export function buildColumnValueColorGroups(): ColumnValueColorFamily[] {
  return CURATED_FAMILIES.map((seed) => ({
    id: seed[0],
    variants: buildVariants(seed)
  }))
}
export const COLUMN_VALUE_COLOR_GROUPS = buildColumnValueColorGroups()
export const COLUMN_VALUE_COLOR_PALETTE = COLUMN_VALUE_COLOR_GROUPS.flatMap((g) => g.variants)

export function shuffleWithRandom<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

export class ColumnValuePaletteExhaustedError extends Error {
  constructor(distinctCount: number, paletteSize: number) {
    super(`Cannot assign ${distinctCount} unique color pairs from a palette of ${paletteSize}`)
    this.name = 'ColumnValuePaletteExhaustedError'
  }
}

export function familyIdForStyle(
  groups: readonly ColumnValueColorFamily[],
  style: ColumnValueStyle
): string | undefined {
  return groups.find((g) => g.variants.some((v) => pairKey(v) === pairKey(style)))?.id
}

export function generateColumnValueStyles(
  values: string[],
  options?: {
    random?: () => number
    groups?: readonly ColumnValueColorFamily[]
  }
): Record<string, ColumnValueStyle> {
  const groups = options?.groups ?? COLUMN_VALUE_COLOR_GROUPS
  const random = options?.random ?? Math.random
  const seen = new Set<string>()
  const keys = values.reduce<string[]>((acc, v) => {
    const k = v ? normalizeColumnValueKey(v) : ''
    if (k && !seen.has(k.toLowerCase())) {
      seen.add(k.toLowerCase())
      acc.push(k)
    }
    return acc
  }, [])
  const total = groups.reduce((s, g) => s + g.variants.length, 0)
  if (keys.length > total) throw new ColumnValuePaletteExhaustedError(keys.length, total)
  const prepared = shuffleWithRandom(groups, random).map((g) =>
    g.variants.length > 1
      ? [g.variants[0], ...shuffleWithRandom(g.variants.slice(1), random)]
      : [...g.variants]
  )
  const cursors = prepared.map(() => 0)
  const used = new Set<string>()
  const styles: Record<string, ColumnValueStyle> = {}
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    let assigned = false
    for (let o = 0; o < prepared.length && !assigned; o++) {
      const g = (i + o) % prepared.length
      const group = prepared[g]!
      while (cursors[g]! < group.length) {
        const pair = group[cursors[g]!]!
        cursors[g] = cursors[g]! + 1
        if (used.has(pairKey(pair))) continue
        used.add(pairKey(pair))
        styles[key] = pair
        assigned = true
        break
      }
    }
    if (!assigned) throw new ColumnValuePaletteExhaustedError(keys.length, total)
  }
  return styles
}

export function findColumnValueStylesMap(
  columnValues: ColumnValuesConfig | undefined,
  column: string
): Record<string, ColumnValueStyle> | undefined {
  return lookupNormalized(columnValues, column)
}
export function hasColumnValueStyles(
  columnValues: ColumnValuesConfig | undefined,
  column: string
): boolean {
  return Object.keys(findColumnValueStylesMap(columnValues, column) ?? {}).length > 0
}
export function columnColorizeButtonLabel(hasExisting: boolean): string {
  return hasExisting ? 'Recoloriser' : 'Coloriser les valeurs'
}
export function columnDecolorizeButtonLabel(): string {
  return 'Décoloriser'
}

export function clearColumnValueStyles(
  columnValues: ColumnValuesConfig | undefined,
  column: string
): ColumnValuesConfig {
  if (!columnValues) return {}
  const lower = normalizeColumnValueKey(column).toLowerCase()
  return Object.fromEntries(
    Object.entries(columnValues).filter(([k]) => normalizeColumnValueKey(k).toLowerCase() !== lower)
  )
}

export function isValidColumnValuePalette(palette: readonly ColumnValueStyle[]): boolean {
  if (palette.length !== COLUMN_VALUE_PALETTE_SIZE) return false
  const seen = new Set<string>()
  return palette.every((p) => {
    const k = pairKey(p)
    if (!parseHexColor(p.bgColor) || !parseHexColor(p.textColor) || seen.has(k)) return false
    seen.add(k)
    return true
  })
}
