const FR_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})

function formatClock(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${hours}h${minutes}`
}

export function formatActivityNotificationTime(iso: string): string {
  return formatClock(new Date(iso))
}

export function formatActivityNotificationDateline(iso: string): string {
  const date = new Date(iso)
  return `${formatClock(date)} · ${FR_DATE_FORMATTER.format(date)}`
}

/** Inspector timeline: date first, then clock. Activity keeps `HHhMM · JJ/MM/AAAA`. */
export function formatInspectorTimelineDateline(iso: string): string {
  const date = new Date(iso)
  return `${FR_DATE_FORMATTER.format(date)} · ${formatClock(date)}`
}
