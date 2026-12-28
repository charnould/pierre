import { parseLedgerDate } from './ledger-date'

export function formatRepaymentDateIso(date: string): string {
  const p = parseLedgerDate(date)
  if (!p) return ''
  function pad(n: number) {
    return String(n).padStart(2, '0')
  }
  return `${p.getFullYear()}-${pad(p.getMonth() + 1)}-${pad(p.getDate())}`
}

export function formatPeriodeLabel(periode: string): string {
  const [y, m] = periode.split('-')
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('fr-FR', {
    month: 'short',
    year: 'numeric'
  })
}

export function quantizeDebtRentRatioMonths(ratio: number): number {
  return Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 2) / 2 : 0
}

export function formatDebtRentRatioMonths(ratio: number): string {
  const m = quantizeDebtRentRatioMonths(ratio)
  const opts =
    m % 1 === 0
      ? { maximumFractionDigits: 0 }
      : { minimumFractionDigits: 1, maximumFractionDigits: 1 }
  return `∼ ${m.toLocaleString('fr-FR', opts)} mois`
}

export function formatDebtRentRatioMonthsOneDecimal(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '—'
  const n = Math.round(ratio * 10) / 10
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mois`
}

export function formatDaysSinceLastAction(days: number): string {
  if (!Number.isFinite(days) || days < 0) return '—'
  return days === 0 ? "Aujourd'hui" : days === 1 ? '1 jour' : `${days} jours`
}
