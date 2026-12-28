const FR_DATE = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})
const FR_SHORT = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short'
})
function pad(n: number) {
  return String(n).padStart(2, '0')
}
function clock(d: Date) {
  return `${pad(d.getHours())}h${pad(d.getMinutes())}`
}

function parseDate(iso: string) {
  const s = iso.trim()
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : new Date(s)
  return Number.isNaN(date.getTime()) ? null : { date, hasTime: !m }
}

function utcMs(iso: string | null | undefined) {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim()) : null
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export function localTodayIso(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function overdueDays(dueOn: string | null | undefined, today = localTodayIso()) {
  const a = utcMs(dueOn)
  const b = utcMs(today)
  return a !== null && b !== null && a < b ? Math.round((b - a) / 86_400_000) : 0
}

export function formatInspectorTimelineDateline(iso: string) {
  const p = parseDate(iso)
  if (!p) return iso || '—'
  const day = FR_DATE.format(p.date)
  return p.hasTime ? `${day} · ${clock(p.date)}` : day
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
  refYear = new Date().getFullYear()
): TimelineGutterDate {
  const p = parseDate(iso)
  if (!p)
    return {
      day: '—',
      dayKey: '',
      time: null,
      full: iso || '—',
      timestampMs: null
    }
  const { date, hasTime } = p
  const y = date.getFullYear()
  const short = FR_SHORT.format(date)
  const time = hasTime ? clock(date) : null
  const text = FR_DATE.format(date)
  return {
    day: y === refYear ? short : `${short} ${String(y).slice(-2)}`,
    dayKey: localTodayIso(date),
    time,
    full: time ? `${text} · ${time}` : text,
    timestampMs: date.getTime()
  }
}
