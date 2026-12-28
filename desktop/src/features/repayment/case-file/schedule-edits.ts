import {
  amountToSettle,
  blankInstallment,
  blankSchedule,
  type CommonData,
  type Installment,
  installmentMetrics,
  type Schedule
} from '@pierre/shared/repayment-case-file'

function isoDate(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(Math.max(d, 1), new Date(y, m, 0).getDate())).padStart(2, '0')}`
}

function splitCents(cents: number, count: number) {
  const part = Math.floor(cents / count)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? cents - part * i : part) / 100)
}

export function installmentAmounts(debt: number | null, count: number): (number | null)[] {
  return count <= 0
    ? []
    : debt == null || !Number.isFinite(debt) || debt <= 0
      ? Array.from({ length: count }, () => null)
      : splitCents(Math.round(debt * 100), count)
}

export function firstOfNextMonth(today: Date): string {
  const next = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  return isoDate(next.getFullYear(), next.getMonth() + 1, 1)
}

function scheduleDates(start: string, count: number, day: number): string[] {
  const base = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1
  return Array.from({ length: count }, (_, i) =>
    isoDate(Math.floor((base + i) / 12), ((base + i) % 12) + 1, day)
  )
}

function applyManualAmount(debt: number | null, rows: readonly Installment[], index: number) {
  const tailStart = rows[index]?.montant_en_euros == null ? index : index + 1
  if (debt == null || !Number.isFinite(debt) || debt <= 0) {
    return rows.map((row, i) => (i < tailStart ? row : { ...row, montant_en_euros: null }))
  }
  let remaining = Math.round(debt * 100)
  for (let i = 0; i < tailStart; i++) {
    const v = rows[i]?.montant_en_euros
    if (v != null && Number.isFinite(v)) remaining -= Math.round(v * 100)
  }
  const tailCount = rows.length - tailStart
  const tail =
    tailCount === 0 || remaining <= 0
      ? Array.from({ length: tailCount }, () => 0)
      : splitCents(remaining, tailCount)
  return rows.map((row, i) =>
    i < tailStart ? row : { ...row, montant_en_euros: tail[i - tailStart] ?? 0 }
  )
}

export function applyInstallmentEdit(
  debt: number | null,
  prev: readonly Installment[],
  next: readonly Installment[],
  today: Date,
  defaultDay: number
): Installment[] {
  if (next.length === 0) return []
  const kept = prev.find((r) => r.date_echeance)?.date_echeance
  if (next.length !== prev.length) {
    const amounts = installmentAmounts(debt, next.length)
    const dates = scheduleDates(
      firstOfNextMonth(today),
      next.length,
      kept ? Number(kept.slice(8, 10)) : defaultDay
    )
    return next.map((_, i) => blankInstallment(dates[i] ?? null, amounts[i] ?? null))
  }
  const dateIdx = next.findIndex((r, i) => r.date_echeance !== prev[i]?.date_echeance)
  if (dateIdx >= 0) {
    const edited = next[dateIdx]?.date_echeance
    if (!edited) return prev.map((r) => ({ ...r }))
    const dates = scheduleDates(
      kept ?? firstOfNextMonth(today),
      next.length,
      Number(edited.slice(8, 10))
    )
    return next.map((r, i) => ({ ...r, date_echeance: dates[i] ?? null }))
  }
  const amtIdx = next.findIndex((r, i) => r.montant_en_euros !== prev[i]?.montant_en_euros)
  return amtIdx >= 0 ? applyManualAmount(debt, next, amtIdx) : next.map((r) => ({ ...r }))
}

export function netRentAlert(
  effort: number | null,
  rem: number | null,
  maxE: number,
  minR: number
) {
  return effort != null && rem != null && effort * 100 > maxE && rem < minR
}

function rebalance(schedule: Schedule, debt: number | null): Schedule {
  const amounts = installmentAmounts(debt, schedule.echeances.length)
  return {
    ...schedule,
    echeances: schedule.echeances.map((r, i) => ({
      ...r,
      montant_en_euros: amounts[i] ?? null
    }))
  }
}

export function createInitialSchedule(
  common: CommonData,
  count: number,
  today: Date,
  defaultDay: number
): Schedule {
  const schedule = blankSchedule()
  const debt = amountToSettle(common, schedule)
  const rows = applyInstallmentEdit(
    debt,
    [],
    Array.from({ length: count }, () => blankInstallment()),
    today,
    defaultDay
  )
  return {
    ...schedule,
    montant_a_apurer_en_euros: debt,
    echeances: rows.map((r) => ({ ...r, ...installmentMetrics(common, r) }))
  }
}

export function rebalanceScheduleIfDebtChanged(
  before: CommonData,
  after: CommonData,
  schedule: Schedule | null
) {
  if (!schedule) return null
  const nextDebt = amountToSettle(after, schedule)
  return amountToSettle(before, schedule) === nextDebt ? schedule : rebalance(schedule, nextDebt)
}

export function applyScheduleChange(
  common: CommonData,
  prev: Schedule,
  next: Schedule,
  today: Date,
  defaultDay: number
): Schedule {
  const debt = amountToSettle(common, next)
  const flagsChanged =
    next.traitement_montant_conteste !== prev.traitement_montant_conteste ||
    next.inclure_ancienne_dette_locative !== prev.inclure_ancienne_dette_locative
  return flagsChanged
    ? rebalance(next, debt)
    : {
        ...next,
        echeances: applyInstallmentEdit(debt, prev.echeances, next.echeances, today, defaultDay)
      }
}
