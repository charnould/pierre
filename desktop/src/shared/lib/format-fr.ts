const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/

const EURO_COMPACT = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0
})

const EURO_CENTS = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})

const SHORT_DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit'
})

const FULL_DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

export function formatFrenchDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = ISO_DATE_RE.exec(iso.trim())
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

export function formatEuro(amount: number, cents = false): string {
  return (cents ? EURO_CENTS : EURO_COMPACT).format(amount)
}

export function formatSignedEuro(amount: number, cents = false): string {
  const formatted = formatEuro(Math.abs(amount), cents)
  return amount > 0 ? `+${formatted}` : amount < 0 ? `−${formatted}` : formatted
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? iso : SHORT_DATE_TIME.format(parsed)
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? iso : FULL_DATE_TIME.format(parsed)
}
