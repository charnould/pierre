// Utilitaires de dates civiles ISO 8601 et d’horodatages locaux avec gestion DST (IANA).
// Parsing charCodeAt sans regex + cache DST journalier + raccourci 2 h pour `isDateTimeAfter`.

const pad2 = (value: number): string => (value < 10 ? `0${value}` : String(value))

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) return isLeap(year) ? 29 : 28
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30
  return 31
}

const digit = (s: string, index: number): number => {
  const c = s.charCodeAt(index) - 48
  return c >= 0 && c <= 9 ? c : -1
}

const parse2 = (s: string, index: number): number => {
  const a = digit(s, index)
  const b = digit(s, index + 1)
  return a < 0 || b < 0 ? -1 : a * 10 + b
}

const parse4 = (s: string, index: number): number => {
  const a = digit(s, index)
  const b = digit(s, index + 1)
  const c = digit(s, index + 2)
  const d = digit(s, index + 3)
  return a < 0 || b < 0 || c < 0 || d < 0 ? -1 : a * 1000 + b * 100 + c * 10 + d
}

export const isValidCivilDate = (value: string): boolean => {
  if (value.length !== 10 || value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) return false
  const year = parse4(value, 0)
  const month = parse2(value, 5)
  const day = parse2(value, 8)
  return year >= 0 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

export const isValidLocalDateTime = (value: string): boolean => {
  const len = value.length
  if (len === 10) return isValidCivilDate(value)
  if (
    len !== 19 ||
    value.charCodeAt(4) !== 45 ||
    value.charCodeAt(7) !== 45 ||
    value.charCodeAt(10) !== 84 ||
    value.charCodeAt(13) !== 58 ||
    value.charCodeAt(16) !== 58
  ) {
    return false
  }
  const year = parse4(value, 0)
  const month = parse2(value, 5)
  const day = parse2(value, 8)
  if (year < 0 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return false
  const hour = parse2(value, 11)
  const minute = parse2(value, 14)
  const second = parse2(value, 17)
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59
}

const KNOWN_IANA_ZONES: ReadonlySet<string> = (() => {
  const zones = new Set<string>(['UTC', 'Etc/UTC'])
  if (typeof Intl.supportedValuesOf === 'function') {
    for (const tz of Intl.supportedValuesOf('timeZone')) zones.add(tz)
  }
  return zones
})()

export const isValidIanaTimeZone = (value: string): boolean => {
  if (!value || (!value.includes('/') && value !== 'UTC')) return false
  if (KNOWN_IANA_ZONES.has(value)) return true
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions()
      .timeZone
    return Boolean(resolved) && (resolved === value || KNOWN_IANA_ZONES.has(resolved))
  } catch {
    return false
  }
}

const wallFormatters = new Map<string, Intl.DateTimeFormat>()

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  let formatter = wallFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
    wallFormatters.set(timeZone, formatter)
  }
  return formatter
}

type WallParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const parseWallParts = (value: string): WallParts | null => {
  if (value.length !== 19) return null
  const year = parse4(value, 0)
  const month = parse2(value, 5)
  const day = parse2(value, 8)
  const hour = parse2(value, 11)
  const minute = parse2(value, 14)
  const second = parse2(value, 17)
  if (year < 0 || month < 1 || day < 1 || hour < 0 || minute < 0 || second < 0) return null
  return { year, month, day, hour, minute, second }
}

const parseNaiveUtcMs = (value: string): number =>
  Date.UTC(
    parse4(value, 0),
    parse2(value, 5) - 1,
    parse2(value, 8),
    parse2(value, 11),
    parse2(value, 14),
    parse2(value, 17)
  )

const formatWallParts = (epochMs: number, timeZone: string): WallParts => {
  const parts = formatterFor(timeZone).formatToParts(new Date(epochMs))
  let year = 0
  let month = 0
  let day = 0
  let hour = 0
  let minute = 0
  let second = 0
  for (const part of parts) {
    if (part.type === 'year') year = Number(part.value)
    else if (part.type === 'month') month = Number(part.value)
    else if (part.type === 'day') day = Number(part.value)
    else if (part.type === 'hour') hour = Number(part.value) % 24
    else if (part.type === 'minute') minute = Number(part.value)
    else if (part.type === 'second') second = Number(part.value)
  }
  return { year, month, day, hour, minute, second }
}

const sameWall = (a: WallParts, b: WallParts): boolean =>
  a.year === b.year &&
  a.month === b.month &&
  a.day === b.day &&
  a.hour === b.hour &&
  a.minute === b.minute &&
  a.second === b.second

const zoneOffsetMs = (epochMs: number, timeZone: string): number => {
  const wall = formatWallParts(epochMs, timeZone)
  return (
    Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - epochMs
  )
}

// Cache par (fuseau, YYYY-MM-DD) indiquant si une bascule DST traverse cette journée civile.
// Sur ~363 jours/an, les offsets aux deux bornes élargies (±14 h autour de midi UTC) sont égaux :
// aucun trou ni heure doublée n’existe ce jour-là -> O(1) sans appel Intl.
const dstTransitionDayCache = new Map<string, boolean>()

const dayHasDstTransition = (dateIso: string, timeZone: string): boolean => {
  const key = `${timeZone}\0${dateIso}`
  const cached = dstTransitionDayCache.get(key)
  if (cached !== undefined) return cached
  if (dstTransitionDayCache.size >= 10_000) dstTransitionDayCache.clear()

  const noonUtc = Date.UTC(parse4(dateIso, 0), parse2(dateIso, 5) - 1, parse2(dateIso, 8), 12, 0, 0)
  const hasTransition =
    zoneOffsetMs(noonUtc - 50_400_000, timeZone) !== zoneOffsetMs(noonUtc + 50_400_000, timeZone)
  dstTransitionDayCache.set(key, hasTransition)
  return hasTransition
}

/** Résout un instant local `YYYY-MM-DDTHH:MM:SS` en 0 (trou DST), 1 (normal) ou 2 (heure doublée DST) epochs UTC. */
const resolveLocalEpochs = (value: string, timeZone: string): number[] => {
  const target = parseWallParts(value)
  if (!target) return []
  const naiveUtc = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second
  )
  const matches: number[] = []
  for (const probeDelta of [-7_200_000, 0, 7_200_000]) {
    const candidate = naiveUtc - zoneOffsetMs(naiveUtc + probeDelta, timeZone)
    if (!matches.includes(candidate) && sameWall(formatWallParts(candidate, timeZone), target)) {
      matches.push(candidate)
    }
  }
  return matches.sort((left, right) => left - right)
}

export const isNonExistentLocalTime = (value: string, timeZone: string): boolean => {
  if (value.length !== 19) return false
  if (!dayHasDstTransition(value.slice(0, 10), timeZone)) return false
  return resolveLocalEpochs(value, timeZone).length === 0
}

/**
 * Retourne `true` si `candidate` est strictement postérieur à `reference` (inversion chronologique).
 * - Si l’une des deux valeurs n’a pas d’heure : comparaison sur la date civile (`YYYY-MM-DD`).
 * - Si les deux portent l’heure : comparaison des instants réels dans `timeZone`,
 *   ce qui tolère jusqu’à 60 min de recul apparent pendant la bascule vers l’heure d’hiver.
 */
export const isDateTimeAfter = (
  candidate: string,
  reference: string,
  timeZone: string | null
): boolean => {
  if (candidate.length === 10 || reference.length === 10) {
    return candidate.slice(0, 10) > reference.slice(0, 10)
  }
  if (!timeZone) return candidate > reference
  // Aucun décalage DST réel n’excède 2 h : au-delà, l’ordre naïf est mathématiquement identique.
  const candNaive = parseNaiveUtcMs(candidate)
  const refNaive = parseNaiveUtcMs(reference)
  const diff = candNaive - refNaive
  if (diff > 7_200_000) return true
  if (diff < -7_200_000) return false

  const candDay = candidate.slice(0, 10)
  const refDay = reference.slice(0, 10)
  if (!dayHasDstTransition(candDay, timeZone) && !dayHasDstTransition(refDay, timeZone)) {
    return candNaive > refNaive
  }

  const candEpochs = resolveLocalEpochs(candidate, timeZone)
  const refEpochs = resolveLocalEpochs(reference, timeZone)
  if (candEpochs.length === 0 || refEpochs.length === 0) return candidate > reference
  return candEpochs[0]! > refEpochs.at(-1)!
}

export const addDays = (iso: string, days: number): string => {
  const date = new Date(Date.UTC(parse4(iso, 0), parse2(iso, 5) - 1, parse2(iso, 8) + days))
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

export const addMonths = (iso: string, months: number): string => {
  const year = parse4(iso, 0)
  const month = parse2(iso, 5)
  const day = parse2(iso, 8)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const targetYear = target.getUTCFullYear()
  const targetMonth = target.getUTCMonth() + 1
  const last = daysInMonth(targetYear, targetMonth)
  return `${targetYear}-${pad2(targetMonth)}-${pad2(day < last ? day : last)}`
}

export const diffDays = (later: string, earlier: string): number => {
  const a = Date.UTC(parse4(later, 0), parse2(later, 5) - 1, parse2(later, 8))
  const b = Date.UTC(parse4(earlier, 0), parse2(earlier, 5) - 1, parse2(earlier, 8))
  return Math.round((a - b) / 86_400_000)
}

const anniversaryOn = (debut: string, year: number): string => {
  const month = debut.slice(5, 7)
  const day = debut.slice(8, 10)
  if (month === '02' && day === '29' && !isLeap(year)) return `${year}-02-28`
  return `${year}-${month}-${day}`
}

/** Écart en jours entre aujourd'hui et l'anniversaire de bail le plus proche, dans ±40 jours. */
export const nearestAnniversaryOffset = (debut: string, today: string): number | null => {
  const startYear = parse4(debut, 0)
  const currentYear = parse4(today, 0)
  for (let year = currentYear - 1; year <= currentYear + 1; year++) {
    if (year < startYear + 1) continue
    const delta = diffDays(anniversaryOn(debut, year), today)
    if (delta >= -40 && delta <= 40) return delta
  }
  return null
}

/** Début de bail dont l'anniversaire tombe `delta` jours après `today`. */
export const debutForOffset = (today: string, delta: number, yearsAgo = 4): string => {
  const anniversary = addDays(today, delta)
  const targetYear = parse4(anniversary, 0) - yearsAgo
  const month = anniversary.slice(5, 7)
  const day = anniversary.slice(8, 10)
  if (month === '02' && day === '29' && !isLeap(targetYear)) return `${targetYear}-02-28`
  return `${targetYear}-${month}-${day}`
}

export const formatLocalTimestamp = (epochMs: number, timeZone: string): string => {
  const w = formatWallParts(epochMs, timeZone)
  return `${String(w.year).padStart(4, '0')}-${pad2(w.month)}-${pad2(w.day)}T${pad2(w.hour)}:${pad2(w.minute)}:${pad2(w.second)}`
}

export const normalizeDateString = (raw: string): string | null => {
  const fr = /^(\d{2})[/-](\d{2})[/-](\d{4})$/u.exec(raw)
  if (fr) {
    const candidate = `${fr[3]}-${fr[2]}-${fr[1]}`
    return isValidCivilDate(candidate) ? candidate : null
  }
  const isoSlash = /^(\d{4})\/(\d{2})\/(\d{2})$/u.exec(raw)
  if (isoSlash) {
    const candidate = `${isoSlash[1]}-${isoSlash[2]}-${isoSlash[3]}`
    return isValidCivilDate(candidate) ? candidate : null
  }
  return null
}

/**
 * Convertit un horodatage brut vers le format local canonique (`YYYY-MM-DDTHH:MM:SS` ou `YYYY-MM-DD`)
 * dans `timeZone` : accepte ISO avec `Z`/offset (`+02:00`, `-0400`, `+02`), millisecondes, `/` ou espace,
 * et formats français `DD/MM/YYYY HH:MM(:SS)`.
 */
export const normalizeDateTimeToLocal = (raw: string, timeZone: string): string | null => {
  if (isValidLocalDateTime(raw)) return raw

  const isoOffset =
    /^(\d{4})[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,9})?(Z|[+-]\d{2}(?::?\d{2})?)$/iu.exec(
      raw
    )
  if (isoOffset) {
    const datePart = `${isoOffset[1]}-${isoOffset[2]}-${isoOffset[3]}`
    if (!isValidCivilDate(datePart)) return null
    const hour = Number(isoOffset[4])
    const minute = Number(isoOffset[5])
    const second = Number(isoOffset[6] ?? '0')
    if (hour > 23 || minute > 59 || second > 59) return null

    const tzToken = isoOffset[7]!
    let offsetMinutes = 0
    if (tzToken !== 'Z' && tzToken !== 'z') {
      const sign = tzToken.charCodeAt(0) === 45 ? -1 : 1
      const offH = Number(tzToken.slice(1, 3))
      const offM = tzToken.length === 3 ? 0 : Number(tzToken.slice(-2))
      if (offH > 23 || offM > 59) return null
      offsetMinutes = sign * (offH * 60 + offM)
    }

    const epochMs =
      Date.UTC(
        Number(isoOffset[1]),
        Number(isoOffset[2]) - 1,
        Number(isoOffset[3]),
        hour,
        minute,
        second
      ) -
      offsetMinutes * 60_000
    return formatLocalTimestamp(epochMs, timeZone)
  }

  const isoLocal =
    /^(\d{4})[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,9})?$/u.exec(raw)
  if (isoLocal) {
    const candidate = `${isoLocal[1]}-${isoLocal[2]}-${isoLocal[3]}T${isoLocal[4]}:${isoLocal[5]}:${isoLocal[6] ?? '00'}`
    return isValidLocalDateTime(candidate) ? candidate : null
  }

  const frDt =
    /^(\d{2})[/-](\d{2})[/-](\d{4})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,9})?$/u.exec(raw)
  if (frDt) {
    const candidate = `${frDt[3]}-${frDt[2]}-${frDt[1]}T${frDt[4]}:${frDt[5]}:${frDt[6] ?? '00'}`
    return isValidLocalDateTime(candidate) ? candidate : null
  }

  return normalizeDateString(raw)
}

export const todayParis = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
