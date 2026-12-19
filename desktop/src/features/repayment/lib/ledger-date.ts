/**
 * Analyse des dates du grand livre et de la chronologie d'apurement.
 *
 * Les colonnes `*_le` (dont `exigible_le`) sont normalisées à l'import sous
 * deux formes ISO canoniques : `YYYY-MM-DD` (date civile) ou
 * `YYYY-MM-DDTHH:MM:SSZ` (horodatage UTC). Les dates d'activités suivent
 * également le format ISO. Pas de second parseur pour `DD/MM/YYYY` ni texte libre.
 */

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

function isValidClock(hours: number, minutes: number, seconds: number): boolean {
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59 && seconds >= 0 && seconds <= 59
}

/** Analyse une date ISO du grand livre ou de la chronologie. Renvoie `null` si elle est illisible. */
export function parseLedgerDate(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text) return null

  // Construite en heure locale : `new Date('2024-01-05')` vaut minuit UTC et
  // désigne donc la veille dans les fuseaux à l'ouest de Greenwich.
  const dateOnly = ISO_DATE_ONLY.exec(text)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    if (!isValidCalendarDate(year, month, day)) return null
    return new Date(year, month - 1, day)
  }

  const dateTime = ISO_DATE_TIME.exec(text)
  if (!dateTime) return null

  const year = Number(dateTime[1])
  const month = Number(dateTime[2])
  const day = Number(dateTime[3])
  const hours = Number(dateTime[4])
  const minutes = Number(dateTime[5])
  const seconds = Number(dateTime[6] ?? 0)
  if (!isValidCalendarDate(year, month, day) || !isValidClock(hours, minutes, seconds)) {
    return null
  }

  if (dateTime[7]) {
    const parsed = new Date(text.replace(' ', 'T'))
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }

  return new Date(year, month - 1, day, hours, minutes, seconds)
}

/** Tri chronologique croissant ; les dates illisibles sont renvoyées en fin de liste. */
export function compareLedgerDatesAsc(a: unknown, b: unknown): number {
  const left = parseLedgerDate(a)
  const right = parseLedgerDate(b)
  if (!left) return right ? 1 : 0
  if (!right) return -1
  return left.getTime() - right.getTime()
}

/** Tri chronologique décroissant ; les dates illisibles restent en fin de liste. */
export function compareLedgerDatesDesc(a: unknown, b: unknown): number {
  const left = parseLedgerDate(a)
  const right = parseLedgerDate(b)
  if (!left) return right ? 1 : 0
  if (!right) return -1
  return right.getTime() - left.getTime()
}
