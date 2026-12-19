const FR_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})

const FR_SHORT_DAY_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short'
})

const CIVIL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MS_PER_DAY = 86_400_000

function formatClock(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${hours}h${minutes}`
}

function parseTimelineDate(iso: string): { date: Date; hasTime: boolean } | null {
  const trimmed = iso.trim()
  if (!trimmed) return null
  if (CIVIL_DATE_RE.test(trimmed)) {
    const year = Number(trimmed.slice(0, 4))
    const month = Number(trimmed.slice(5, 7))
    const day = Number(trimmed.slice(8, 10))
    const date = new Date(year, month - 1, day, 12, 0, 0)
    return Number.isNaN(date.getTime()) ? null : { date, hasTime: false }
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return null
  return { date, hasTime: true }
}

function parseUtcDayMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (!match) return null
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** Local civil date `YYYY-MM-DD` (avoids UTC midnight drift). */
export function localTodayIso(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Calendar days overdue relative to `todayIso`, or `0` when due today / upcoming / undated. */
export function overdueDays(
  dueOn: string | null | undefined,
  todayIso: string = localTodayIso()
): number {
  const dueMs = parseUtcDayMs(dueOn)
  const todayMs = parseUtcDayMs(todayIso)
  if (dueMs === null || todayMs === null || dueMs >= todayMs) return 0
  return Math.round((todayMs - dueMs) / MS_PER_DAY)
}

/** Inspector timeline: date first, then clock. */
export function formatInspectorTimelineDateline(iso: string): string {
  const parsed = parseTimelineDate(iso)
  if (!parsed) return iso || '—'
  if (!parsed.hasTime) return FR_DATE_FORMATTER.format(parsed.date)
  return `${FR_DATE_FORMATTER.format(parsed.date)} · ${formatClock(parsed.date)}`
}

export type TimelineGutterDate = {
  day: string
  dayKey: string
  time: string | null
  full: string
  timestampMs: number | null
}

/**
 * Swiss left chronological gutter (`30 nov.`, or `14 oct. 25` outside referenceYear) + `dayKey` for day deduplication.
 */
export function formatTimelineGutterDate(
  iso: string,
  referenceYear: number = new Date().getFullYear()
): TimelineGutterDate {
  const parsed = parseTimelineDate(iso)
  if (!parsed) {
    return {
      day: '—',
      dayKey: '',
      time: null,
      full: iso || '—',
      timestampMs: null
    }
  }
  const { date, hasTime } = parsed
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const dayNum = String(date.getDate()).padStart(2, '0')
  const shortDay = FR_SHORT_DAY_FORMATTER.format(date)
  const day = year === referenceYear ? shortDay : `${shortDay} ${String(year).slice(-2)}`
  const time = hasTime ? formatClock(date) : null
  const full = time ? `${FR_DATE_FORMATTER.format(date)} · ${time}` : FR_DATE_FORMATTER.format(date)

  return {
    day,
    dayKey: `${year}-${month}-${dayNum}`,
    time,
    full,
    timestampMs: date.getTime()
  }
}
