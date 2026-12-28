import type { Activity } from '@pierre/shared/activities'
import type { LedgerMovementRow } from '@pierre/shared/ledger'

import { actionTimelineDate } from '@/shared/lib/activities/action-activity'
import { formatSignedEuro } from '@/shared/lib/format-fr'

import {
  computeDebtEpisodeMetrics,
  movementAmount,
  movementPeriod,
  resolveTenantDebtEpisode,
  roundToCents,
  type TenantBalancePoint
} from './build-tenant-balance-series'
import { compareLedgerDatesAsc, compareLedgerDatesDesc } from './ledger-date'

type MovementBalanceSnapshot = {
  balanceAfter: number
  balanceDelta: number | null
}
export type RepaymentTimelineItem =
  | {
      source: 'movement'
      id: string
      date: string
      row: LedgerMovementRow
      balanceAfter: number
      balanceDelta: number | null
    }
  | { source: 'activity'; id: string; date: string; row: Activity }
export type BuildRepaymentTimelineOptions = {
  currentBalance?: number
  episode?: TenantBalancePoint[] | null
}

const LABELS: Record<string, string> = {
  loyer_principal: 'Loyer principal',
  charges: 'Charges',
  regularisation_charges: 'Régularisation de charges',
  plan_apurement: 'Échéance plan d’apurement',
  frais: 'Frais',
  reparations_locatives: 'Réparations locatives',
  materiel_recuperable: 'Matériel récupérable',
  appel_depot_garantie: 'Appel dépôt de garantie',
  restitution_depot_garantie: 'Restitution dépôt de garantie',
  effacement_dette: 'Effacement de dette',
  supplement_loyer_solidarite: 'Supplément de loyer de solidarité',
  reduction_loyer_solidarite: 'Réduction de loyer de solidarité',
  assurance: 'Assurance',
  caf_apl: 'CAF / aides',
  encaissement_locataire: 'Encaissement locataire',
  remboursement_locataire: 'Remboursement locataire',
  rejet_paiement: 'Rejet de paiement',
  annulation: 'Annulation',
  solde_initial: 'Solde initial'
}

function mDate(r: LedgerMovementRow) {
  return typeof r.exigible_le === 'string'
    ? r.exigible_le.trim()
    : r.exigible_le != null && r.exigible_le !== ''
      ? String(r.exigible_le).trim()
      : ''
}
function mId(r: LedgerMovementRow) {
  return `movement:${mDate(r)}:${String(r.variation_dette_ttc_en_euros ?? '')}`
}

function toRecords(movements: LedgerMovementRow[]) {
  const counts = new Map<string, number>()
  const baseIds = movements.map((r) => {
    const id = mId(r)
    counts.set(id, (counts.get(id) ?? 0) + 1)
    return id
  })
  const occ = new Map<string, number>()
  const used = new Set<string>()
  return movements.map((row, inputIndex) => {
    const sortId = baseIds[inputIndex] ?? mId(row)
    const n = (occ.get(sortId) ?? 0) + 1
    occ.set(sortId, n)
    let id = counts.get(sortId) === 1 ? sortId : `${sortId}:occurrence:${n}`
    while (used.has(id)) id += ':collision'
    used.add(id)
    return { row, id, sortId, inputIndex }
  })
}

function calcBalances(records: ReturnType<typeof toRecords>) {
  const sorted = [...records].toSorted(
    (a, b) =>
      compareLedgerDatesAsc(mDate(a.row), mDate(b.row)) ||
      a.sortId.localeCompare(b.sortId) ||
      a.inputIndex - b.inputIndex
  )
  const balances = new Map<string, MovementBalanceSnapshot>()
  let running = 0
  for (const [i, rec] of sorted.entries()) {
    const amount = movementAmount(rec.row) ?? 0
    running = roundToCents(running + amount)
    balances.set(rec.id, {
      balanceAfter: running,
      balanceDelta: i === 0 ? null : amount
    })
  }
  return { balances, finalBalance: running }
}

export function computeMovementBalances(m: LedgerMovementRow[]) {
  return calcBalances(toRecords(m)).balances
}
export function finalMovementBalance(m: LedgerMovementRow[]) {
  return calcBalances(toRecords(m)).finalBalance
}
export function movementCategoryLabel(cat?: string | null) {
  return cat?.trim()
    ? (LABELS[cat.trim().toLowerCase()] ?? cat.replaceAll('_', ' '))
    : 'Mouvement financier'
}
export function movementOnOrAfterPeriod(row: LedgerMovementRow, firstUnpaid: string) {
  const p = movementPeriod(row)
  return p != null && p >= firstUnpaid
}
export function mapLedgerMovementToEntry(row: LedgerMovementRow) {
  return {
    source: 'movement' as const,
    id: mId(row),
    date: mDate(row),
    row
  }
}
export function mapNotificationToEntry(row: Activity) {
  return {
    source: 'activity' as const,
    id: `activity:${row.id}`,
    date: actionTimelineDate(row),
    row
  }
}
export function movementAmountLabel(row: LedgerMovementRow) {
  const a = movementAmount(row)
  return a == null ? null : formatSignedEuro(a)
}

export function buildRepaymentTimeline(
  movements: LedgerMovementRow[],
  notifications: Activity[],
  options?: BuildRepaymentTimelineOptions
): RepaymentTimelineItem[] {
  const records = toRecords(movements)
  const { balances, finalBalance } = calcBalances(records)
  const ep =
    options?.episode !== undefined
      ? options.episode
      : resolveTenantDebtEpisode(movements, options?.currentBalance ?? finalBalance)
  const firstUnpaid = computeDebtEpisodeMetrics(ep)?.firstUnpaidPeriod
  const visible = firstUnpaid
    ? records.filter((r) => movementOnOrAfterPeriod(r.row, firstUnpaid))
    : []
  return [
    ...visible.map((r) => ({
      entry: {
        ...mapLedgerMovementToEntry(r.row),
        id: r.id,
        balanceAfter: balances.get(r.id)?.balanceAfter ?? 0,
        balanceDelta: balances.get(r.id)?.balanceDelta ?? null
      } satisfies RepaymentTimelineItem,
      sortId: r.sortId,
      inputIndex: r.inputIndex
    })),
    ...notifications.map((row, idx) => {
      const entry = mapNotificationToEntry(row)
      return { entry, sortId: entry.id, inputIndex: movements.length + idx }
    })
  ]
    .toSorted(
      (a, b) =>
        compareLedgerDatesDesc(a.entry.date, b.entry.date) ||
        b.sortId.localeCompare(a.sortId) ||
        a.inputIndex - b.inputIndex
    )
    .map(({ entry }) => entry)
}
