import type { LedgerMovementRow } from '@pierre/shared/ledger'

import { parseLedgerDate } from './ledger-date'

const DEMI_CENTIME = 0.005
export function roundToCents(amount: number): number {
  const rounded = Math.round(amount * 100) / 100
  return rounded === 0 ? 0 : rounded
}
export function isSettledBalance(balance: number): boolean {
  return balance < DEMI_CENTIME
}

export type TenantBalancePoint = {
  period: string
  label: string
  balance: number
}
export type DebtEpisodeMetrics = {
  firstUnpaidPeriod: string
  firstUnpaidLabel: string
  ageMonths: number
}
export type DebtEpisodeTrend = 'up' | 'down' | 'flat'

export function movementAmount(row: LedgerMovementRow): number | null {
  const raw = row.variation_dette_ttc_en_euros
  if (raw == null) return null
  const amount = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(amount) ? amount : null
}

export function movementPeriod(row: LedgerMovementRow): string | null {
  const d = parseLedgerDate(row.exigible_le)
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : null
}

export function formatTenantBalancePeriodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number)
  if (
    y === undefined ||
    m === undefined ||
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    m < 1 ||
    m > 12
  )
    return period
  const s = new Date(y, m - 1, 1).toLocaleDateString('fr-FR', {
    month: 'short',
    year: 'numeric'
  })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function buildDebtEpisodes(points: TenantBalancePoint[]) {
  const episodes: TenantBalancePoint[][] = []
  let i = 0
  while (i < points.length) {
    while (i < points.length && isSettledBalance(points[i]!.balance)) i += 1
    const startPoint = points[i]
    if (!startPoint) break
    const [y, m] = startPoint.period.split('-').map(Number)
    const d = new Date(y ?? 0, (m ?? 1) - 2, 1)
    const prior = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const prefix = points.find((p) => p.period === prior) ?? {
      period: prior,
      label: formatTenantBalancePeriodLabel(prior),
      balance: 0
    }
    const ep: TenantBalancePoint[] = [prefix]
    while (i < points.length) {
      const pt = points[i++]!
      ep.push(pt)
      if (isSettledBalance(pt.balance)) break
    }
    if (ep.length >= 2) episodes.push(ep)
  }
  return episodes
}

export function debtEpisodeTrend(ep: TenantBalancePoint[] | null | undefined): DebtEpisodeTrend {
  if (!ep || ep.length < 2) return 'flat'
  const delta = ep.at(-1)!.balance - ep[0]!.balance
  return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'
}

export function computeDebtEpisodeMetrics(
  ep: TenantBalancePoint[] | null
): DebtEpisodeMetrics | null {
  const first = ep?.find((p) => !isSettledBalance(p.balance))
  const last = ep?.at(-1)
  if (!first || !last) return null
  const [sy, sm] = first.period.split('-').map(Number)
  const [ey, em] = last.period.split('-').map(Number)
  if (sy === undefined || sm === undefined || ey === undefined || em === undefined) return null
  const age = (ey - sy) * 12 + (em - sm) + 1
  return Number.isFinite(age) && age > 0
    ? {
        firstUnpaidPeriod: first.period,
        firstUnpaidLabel: first.label,
        ageMonths: age
      }
    : null
}

export function selectDebtEpisode(points: TenantBalancePoint[] | null, balance: number) {
  const episodes = points?.length ? buildDebtEpisodes(points) : []
  if (!episodes.length) return null
  function settled(e: TenantBalancePoint[]) {
    return isSettledBalance(e.at(-1)?.balance ?? 0)
  }
  if (!isSettledBalance(balance))
    return episodes.findLast((e) => !settled(e)) ?? episodes.at(-1) ?? null
  return episodes.findLast(settled) ?? null
}

export function resolveTenantDebtEpisode(movements: LedgerMovementRow[], balance: number) {
  return selectDebtEpisode(buildTenantBalanceSeries(movements), balance)
}

export function buildTenantBalanceSeries(
  movements: LedgerMovementRow[]
): TenantBalancePoint[] | null {
  const deltas = new Map<string, number>()
  for (const row of movements) {
    const period = movementPeriod(row)
    const amount = movementAmount(row)
    if (period && amount != null) deltas.set(period, (deltas.get(period) ?? 0) + amount)
  }
  if (!deltas.size) return null
  let running = 0
  return [...deltas.keys()].toSorted().map((period) => {
    running = roundToCents(running + (deltas.get(period) ?? 0))
    return {
      period,
      label: formatTenantBalancePeriodLabel(period),
      balance: running
    }
  })
}
