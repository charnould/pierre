export type TimelineDateFormat = 'none' | 'dd/mm' | 'dd/mm/yy'

const TIMELINE_DATE_FORMATS = new Set<string>(['none', 'dd/mm', 'dd/mm/yy'])

export function parseTimelineDateFormat(value: unknown): TimelineDateFormat | undefined {
  if (typeof value === 'string' && TIMELINE_DATE_FORMATS.has(value)) {
    return value as TimelineDateFormat
  }
  return undefined
}

export function formatTimelineDate(
  isoDate: string | null | undefined,
  format: TimelineDateFormat
): string | null {
  if (!isoDate || format === 'none') return null
  const day = isoDate.slice(8, 10)
  const month = isoDate.slice(5, 7)
  const shortYear = isoDate.slice(2, 4)
  if (day.length !== 2 || month.length !== 2) return isoDate
  if (format === 'dd/mm/yy' && shortYear.length === 2) {
    return `${day}/${month}/${shortYear}`
  }
  return `${day}/${month}`
}
