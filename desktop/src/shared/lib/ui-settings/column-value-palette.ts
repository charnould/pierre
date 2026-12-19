import {
  type ColumnValuesConfig,
  type ColumnValueStyle,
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

type CuratedFamilySeed = {
  id: string
  anchor: ColumnValueStyle
  hue: number
  bgChroma: number
  fgChroma: number
  neutral?: boolean
}

/**
 * 12 perceptually-spaced OKLCH anchor pairs tuned for PIERRE's light stone-50 paper:
 * unmistakable colored pastel fill (L ~0.86–0.90) + deep AA ink (WCAG >= 5.5:1).
 */
const CURATED_FAMILIES: readonly CuratedFamilySeed[] = [
  {
    id: 'crimson',
    anchor: { bgColor: '#FCD2D2', textColor: '#8F1818' },
    hue: 24,
    bgChroma: 0.082,
    fgChroma: 0.165
  },
  {
    id: 'vermilion',
    anchor: { bgColor: '#FDD8BC', textColor: '#9A3412' },
    hue: 50,
    bgChroma: 0.088,
    fgChroma: 0.155
  },
  {
    id: 'amber',
    anchor: { bgColor: '#FDE5A8', textColor: '#78350F' },
    hue: 84,
    bgChroma: 0.095,
    fgChroma: 0.12
  },
  {
    id: 'lime',
    anchor: { bgColor: '#DDF2AE', textColor: '#365314' },
    hue: 124,
    bgChroma: 0.095,
    fgChroma: 0.125
  },
  {
    id: 'emerald',
    anchor: { bgColor: '#BCEFD4', textColor: '#065F46' },
    hue: 158,
    bgChroma: 0.085,
    fgChroma: 0.118
  },
  {
    id: 'teal',
    anchor: { bgColor: '#B8EFEA', textColor: '#115E59' },
    hue: 188,
    bgChroma: 0.078,
    fgChroma: 0.095
  },
  {
    id: 'sky',
    anchor: { bgColor: '#BFE4FD', textColor: '#075985' },
    hue: 236,
    bgChroma: 0.082,
    fgChroma: 0.125
  },
  {
    id: 'cobalt',
    anchor: { bgColor: '#CAD8FE', textColor: '#1E3A8A' },
    hue: 264,
    bgChroma: 0.082,
    fgChroma: 0.155
  },
  {
    id: 'indigo',
    anchor: { bgColor: '#DAD0FE', textColor: '#3B218F' },
    hue: 288,
    bgChroma: 0.085,
    fgChroma: 0.165
  },
  {
    id: 'plum',
    anchor: { bgColor: '#F0C8F5', textColor: '#6B1A78' },
    hue: 320,
    bgChroma: 0.088,
    fgChroma: 0.16
  },
  {
    id: 'rose',
    anchor: { bgColor: '#FCCAE0', textColor: '#8D154B' },
    hue: 352,
    bgChroma: 0.085,
    fgChroma: 0.158
  },
  {
    id: 'stone',
    anchor: { bgColor: '#DFDDD8', textColor: '#33302D' },
    hue: 65,
    bgChroma: 0.008,
    fgChroma: 0.008,
    neutral: true
  }
]

const oklabToLinearSrgb = (L: number, a: number, b: number): [number, number, number] => {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

const inSrgbGamut = ([r, g, b]: [number, number, number]): boolean =>
  r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1

const linearToSrgbByte = (value: number): number => {
  const clamped = Math.min(1, Math.max(0, value))
  const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, srgb)) * 255)
}

/** Converts OKLCH to sRGB hex, preserving lightness & hue by reducing chroma to the sRGB boundary. */
const oklchToHex = (L: number, C: number, hueDeg: number): string => {
  const rad = (((hueDeg % 360) + 360) % 360) * (Math.PI / 180)
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)

  let rgb = oklabToLinearSrgb(L, C * cos, C * sin)
  if (!inSrgbGamut(rgb) && C > 0) {
    let low = 0
    let high = C
    for (let step = 0; step < 16; step++) {
      const mid = (low + high) / 2
      const candidate = oklabToLinearSrgb(L, mid * cos, mid * sin)
      if (inSrgbGamut(candidate)) {
        low = mid
        rgb = candidate
      } else {
        high = mid
      }
    }
  }

  const hex = (channel: number) => linearToSrgbByte(channel).toString(16).padStart(2, '0')
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`.toUpperCase()
}

const SECONDARY_OFFSETS: readonly { dH: number; bgL: number; fgL: number; cScale: number }[] = [
  { dH: 8, bgL: 0.885, fgL: 0.34, cScale: 1.05 },
  { dH: -8, bgL: 0.87, fgL: 0.31, cScale: 1.1 },
  { dH: 5, bgL: 0.905, fgL: 0.36, cScale: 0.92 },
  { dH: -5, bgL: 0.855, fgL: 0.3, cScale: 1.15 },
  { dH: 11, bgL: 0.89, fgL: 0.33, cScale: 0.98 },
  { dH: -11, bgL: 0.875, fgL: 0.34, cScale: 1.02 },
  { dH: 3, bgL: 0.86, fgL: 0.31, cScale: 1.18 },
  { dH: -3, bgL: 0.9, fgL: 0.36, cScale: 0.88 },
  { dH: 9, bgL: 0.85, fgL: 0.29, cScale: 1.2 },
  { dH: -9, bgL: 0.895, fgL: 0.33, cScale: 0.95 },
  { dH: 6, bgL: 0.868, fgL: 0.31, cScale: 1.12 },
  { dH: -6, bgL: 0.882, fgL: 0.35, cScale: 0.96 },
  { dH: 12, bgL: 0.862, fgL: 0.32, cScale: 1.08 },
  { dH: -12, bgL: 0.848, fgL: 0.29, cScale: 1.22 }
]

export const pairKey = (style: ColumnValueStyle): string => `${style.bgColor}|${style.textColor}`

const buildFamilyVariants = (seed: CuratedFamilySeed): ColumnValueStyle[] => {
  const variants: ColumnValueStyle[] = [seed.anchor]
  const seen = new Set<string>([pairKey(seed.anchor)])

  for (let i = 0; i < COLUMN_VALUE_VARIANTS_PER_FAMILY - 1; i++) {
    const spec = SECONDARY_OFFSETS[i]
    const pair: ColumnValueStyle = seed.neutral
      ? {
          bgColor: oklchToHex(0.895 - (i % 7) * 0.01, seed.bgChroma, seed.hue + spec.dH),
          textColor: oklchToHex(0.28 + (i % 5) * 0.02, seed.fgChroma, seed.hue)
        }
      : {
          bgColor: oklchToHex(spec.bgL, seed.bgChroma * spec.cScale, seed.hue + spec.dH),
          textColor: oklchToHex(spec.fgL, seed.fgChroma * spec.cScale, seed.hue + spec.dH)
        }

    const key = pairKey(pair)
    if (!seen.has(key)) {
      seen.add(key)
      variants.push(pair)
    } else {
      const nudged: ColumnValueStyle = {
        bgColor: oklchToHex(0.88 - i * 0.004, seed.bgChroma + 0.004 * (i % 3), seed.hue + i * 2),
        textColor: oklchToHex(0.3 + i * 0.006, seed.fgChroma, seed.hue - i)
      }
      seen.add(pairKey(nudged))
      variants.push(nudged)
    }
  }

  return variants
}

/** 12 perceptually-uniform OKLCH families (curated anchor first, then gamut-mapped steps). */
export const buildColumnValueColorGroups = (): ColumnValueColorFamily[] =>
  CURATED_FAMILIES.map((seed) => ({
    id: seed.id,
    variants: buildFamilyVariants(seed)
  }))

export const COLUMN_VALUE_COLOR_GROUPS = buildColumnValueColorGroups()

export const COLUMN_VALUE_COLOR_PALETTE = COLUMN_VALUE_COLOR_GROUPS.flatMap(
  (group) => group.variants
)

export const shuffleWithRandom = <T>(items: readonly T[], random: () => number): T[] => {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]!
    copy[j] = tmp
  }
  return copy
}

export class ColumnValuePaletteExhaustedError extends Error {
  constructor(distinctCount: number, paletteSize: number) {
    super(`Cannot assign ${distinctCount} unique color pairs from a palette of ${paletteSize}`)
    this.name = 'ColumnValuePaletteExhaustedError'
  }
}

const assignColumnValueStylesRoundRobin = (
  keys: string[],
  groups: readonly ColumnValueColorFamily[],
  random: () => number
): Record<string, ColumnValueStyle> => {
  const totalCapacity = groups.reduce((sum, group) => sum + group.variants.length, 0)
  if (keys.length > totalCapacity) {
    throw new ColumnValuePaletteExhaustedError(keys.length, totalCapacity)
  }

  // Always keep each family's curated anchor at index 0, shuffle only secondary variants.
  const preparedGroups = shuffleWithRandom(groups, random).map((group) => ({
    id: group.id,
    variants:
      group.variants.length > 1
        ? [group.variants[0], ...shuffleWithRandom(group.variants.slice(1), random)]
        : [...group.variants]
  }))
  const cursors = preparedGroups.map(() => 0)
  const usedPairs = new Set<string>()
  const styles: Record<string, ColumnValueStyle> = {}

  for (let i = 0; i < keys.length; i++) {
    let assigned = false
    for (let offset = 0; offset < preparedGroups.length; offset++) {
      const gIdx = (i + offset) % preparedGroups.length
      const group = preparedGroups[gIdx]
      let vIdx = cursors[gIdx]
      while (vIdx < group.variants.length) {
        const pair = group.variants[vIdx]
        vIdx++
        cursors[gIdx] = vIdx
        const key = pairKey(pair)
        if (usedPairs.has(key)) continue
        usedPairs.add(key)
        styles[keys[i]] = pair
        assigned = true
        break
      }
      if (assigned) break
    }
    if (!assigned) {
      throw new ColumnValuePaletteExhaustedError(keys.length, totalCapacity)
    }
  }

  return styles
}

export const familyIdForStyle = (
  groups: readonly ColumnValueColorFamily[],
  style: ColumnValueStyle
): string | undefined => {
  const key = pairKey(style)
  for (const group of groups) {
    if (group.variants.some((variant) => pairKey(variant) === key)) return group.id
  }
  return undefined
}

export const generateColumnValueStyles = (
  values: string[],
  options?: {
    random?: () => number
    groups?: readonly ColumnValueColorFamily[]
  }
): Record<string, ColumnValueStyle> => {
  const groups = options?.groups ?? COLUMN_VALUE_COLOR_GROUPS
  const random = options?.random ?? Math.random

  const keys: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    if (value === '') continue
    const key = normalizeColumnValueKey(value)
    const dedupeKey = key.toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    keys.push(key)
  }

  return assignColumnValueStylesRoundRobin(keys, groups, random)
}

export const findColumnValueStylesMap = (
  columnValues: ColumnValuesConfig | undefined,
  column: string
): Record<string, ColumnValueStyle> | undefined => {
  if (!columnValues) return undefined

  const columnKey = normalizeColumnValueKey(column)
  if (columnValues[column]) return columnValues[column]

  for (const [name, styles] of Object.entries(columnValues)) {
    if (normalizeColumnValueKey(name).toLowerCase() === columnKey.toLowerCase()) {
      return styles
    }
  }
  return undefined
}

export const hasColumnValueStyles = (
  columnValues: ColumnValuesConfig | undefined,
  column: string
): boolean => {
  const styles = findColumnValueStylesMap(columnValues, column)
  return styles !== undefined && Object.keys(styles).length > 0
}

export const columnColorizeButtonLabel = (hasExistingStyles: boolean): string =>
  hasExistingStyles ? 'Recoloriser' : 'Coloriser les valeurs'

export const columnDecolorizeButtonLabel = (): string => 'Décoloriser'

/** Retire les styles d’une colonne (insensible à la casse du nom de colonne). */
export function clearColumnValueStyles(
  columnValues: ColumnValuesConfig | undefined,
  column: string
): ColumnValuesConfig {
  if (!columnValues) return {}
  const columnKey = normalizeColumnValueKey(column).toLowerCase()
  const next: ColumnValuesConfig = {}
  for (const [name, styles] of Object.entries(columnValues)) {
    if (normalizeColumnValueKey(name).toLowerCase() === columnKey) continue
    next[name] = styles
  }
  return next
}

export const isValidColumnValuePalette = (palette: readonly ColumnValueStyle[]): boolean => {
  if (palette.length !== COLUMN_VALUE_PALETTE_SIZE) return false
  const seen = new Set<string>()
  for (const pair of palette) {
    if (!parseHexColor(pair.bgColor) || !parseHexColor(pair.textColor)) return false
    const key = pairKey(pair)
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}
