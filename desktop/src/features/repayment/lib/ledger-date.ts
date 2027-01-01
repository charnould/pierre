import { zonedDateParts } from '@pierre/shared/zoned-date'

import { instanceTimezone } from '@/shared/lib/instance-customization'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DT =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/

function validDate(y: number, m: number, d: number) {
  const c = new Date(Date.UTC(y, m - 1, d))
  return c.getUTCFullYear() === y && c.getUTCMonth() === m - 1 && c.getUTCDate() === d
}

export function parseLedgerDate(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text) return null
  const d = ISO_DATE.exec(text)
  if (d) {
    const y = Number(d[1])
    const m = Number(d[2])
    const day = Number(d[3])
    return validDate(y, m, day) ? new Date(y, m - 1, day) : null
  }
  const dt = ISO_DT.exec(text)
  if (!dt) return null
  const y = Number(dt[1])
  const m = Number(dt[2])
  const day = Number(dt[3])
  const hh = Number(dt[4])
  const mm = Number(dt[5])
  const ss = Number(dt[6] ?? 0)
  if (!validDate(y, m, day) || hh > 23 || mm > 59 || ss > 59) return null
  if (dt[7]) {
    const p = new Date(text.replace(' ', 'T'))
    return Number.isNaN(p.getTime()) ? null : p
  }
  return new Date(y, m - 1, day, hh, mm, ss)
}

export function compareLedgerDatesAsc(a: unknown, b: unknown) {
  const [l, r] = [parseLedgerDate(a), parseLedgerDate(b)]
  return !l ? (r ? 1 : 0) : !r ? -1 : l.getTime() - r.getTime()
}

export function compareLedgerDatesDesc(a: unknown, b: unknown) {
  const [l, r] = [parseLedgerDate(a), parseLedgerDate(b)]
  return !l ? (r ? 1 : 0) : !r ? -1 : r.getTime() - l.getTime()
}

const MS_PER_DAY = 86_400_000
function localDay(d: Date) {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
}

export function todayIsoDate(now: Date = new Date()): string {
  function pad(n: number) {
    return String(n).padStart(2, '0')
  }
  const parts = zonedDateParts(now, instanceTimezone())
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

export function daysSinceIsoDate(eventIso: string, referenceIso: string): number {
  const [ref, evt] = [parseLedgerDate(referenceIso), parseLedgerDate(eventIso)]
  return ref && evt ? Math.max(0, Math.floor((localDay(ref) - localDay(evt)) / MS_PER_DAY)) : 0
}

export function daysSinceToday(eventIso: string, now: Date = new Date()) {
  return daysSinceIsoDate(eventIso, todayIsoDate(now))
}

export function daysElapsedBetweenIsoDates(recent: string, older: string): number {
  const [a, b] = [parseLedgerDate(recent), parseLedgerDate(older)]
  return a && b ? Math.abs(localDay(a) - localDay(b)) / MS_PER_DAY : 0
}
