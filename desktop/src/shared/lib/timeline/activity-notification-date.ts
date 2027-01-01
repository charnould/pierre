import { zonedDateParts } from '@pierre/shared/zoned-date'

import { instanceTimezone } from '@/shared/lib/instance-customization'

const CIVIL = /^(\d{4})-(\d{2})-(\d{2})$/
const FLOATING = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
const FR_DATE = { day: '2-digit', month: '2-digit', year: 'numeric' } as const
const FR_SHORT = { day: 'numeric', month: 'short' } as const

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function formatUtcCivil(
  year: number,
  month: number,
  day: number,
  options: Intl.DateTimeFormatOptions
) {
  return new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day, 12))
  )
}

function formatInstant(date: Date, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('fr-FR', {
    ...options,
    timeZone: instanceTimezone()
  }).format(date)
}

function clockParts(hour: number, minute: number) {
  return `${pad(hour)}h${pad(minute)}`
}

function utcMs(iso: string | null | undefined) {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim()) : null
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export function localTodayIso(now = new Date()) {
  const p = zonedDateParts(now, instanceTimezone())
  return `${String(p.year).padStart(4, '0')}-${pad(p.month)}-${pad(p.day)}`
}

export function overdueDays(dueOn: string | null | undefined, today = localTodayIso()) {
  const a = utcMs(dueOn)
  const b = utcMs(today)
  return a !== null && b !== null && a < b ? Math.round((b - a) / 86_400_000) : 0
}

export function formatInspectorTimelineDateline(iso: string) {
  const s = iso.trim()
  if (!s) return iso || '—'
  const civil = CIVIL.exec(s)
  if (civil) return `${civil[3]}/${civil[2]}/${civil[1]}`
  const floating = FLOATING.exec(s)
  if (floating) {
    return `${floating[3]}/${floating[2]}/${floating[1]} · ${clockParts(Number(floating[4]), Number(floating[5]))}`
  }
  const date = new Date(s)
  if (Number.isNaN(date.getTime())) return iso || '—'
  const p = zonedDateParts(date, instanceTimezone())
  return `${formatInstant(date, FR_DATE)} · ${clockParts(p.hour, p.minute)}`
}

export type TimelineGutterDate = {
  day: string
  dayKey: string
  time: string | null
  full: string
  timestampMs: number | null
}

export function formatTimelineGutterDate(
  iso: string,
  refYear = zonedDateParts(new Date(), instanceTimezone()).year
): TimelineGutterDate {
  const s = iso.trim()
  const empty = {
    day: '—',
    dayKey: '',
    time: null,
    full: iso || '—',
    timestampMs: null
  }
  if (!s) return empty
  const civil = CIVIL.exec(s)
  if (civil) {
    const year = Number(civil[1])
    const month = Number(civil[2])
    const day = Number(civil[3])
    const short = formatUtcCivil(year, month, day, FR_SHORT)
    const text = formatUtcCivil(year, month, day, FR_DATE)
    return {
      day: year === refYear ? short : `${short} ${String(year).slice(-2)}`,
      dayKey: `${civil[1]}-${civil[2]}-${civil[3]}`,
      time: null,
      full: text,
      timestampMs: Date.UTC(year, month - 1, day, 12)
    }
  }
  const floating = FLOATING.exec(s)
  if (floating) {
    const year = Number(floating[1])
    const month = Number(floating[2])
    const day = Number(floating[3])
    const short = formatUtcCivil(year, month, day, FR_SHORT)
    const text = formatUtcCivil(year, month, day, FR_DATE)
    const time = clockParts(Number(floating[4]), Number(floating[5]))
    return {
      day: year === refYear ? short : `${short} ${String(year).slice(-2)}`,
      dayKey: `${floating[1]}-${floating[2]}-${floating[3]}`,
      time,
      full: `${text} · ${time}`,
      timestampMs: Date.UTC(year, month - 1, day, Number(floating[4]), Number(floating[5]))
    }
  }
  const date = new Date(s)
  if (Number.isNaN(date.getTime())) return empty
  const p = zonedDateParts(date, instanceTimezone())
  const short = formatInstant(date, FR_SHORT)
  const text = formatInstant(date, FR_DATE)
  const time = clockParts(p.hour, p.minute)
  return {
    day: p.year === refYear ? short : `${short} ${String(p.year).slice(-2)}`,
    dayKey: localTodayIso(date),
    time,
    full: `${text} · ${time}`,
    timestampMs: date.getTime()
  }
}
