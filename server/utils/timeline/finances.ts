import type { Database } from 'bun:sqlite'

import type {
  TimelineFinances,
  TimelineMonthlyEvolution,
  TimelinePaymentMarker
} from '../../../shared/timeline'
import { centsToEur } from './helpers'

// ---------------------------------------------------------------------------
// 3. Ledger 1-pass SQL aggregates (`ecritures_locataires`)
// ---------------------------------------------------------------------------

function lastSixMonths(asOfDate: string): [string, string, string, string, string, string] {
  const year = Number(asOfDate.slice(0, 4))
  const month = Number(asOfDate.slice(5, 7))
  const months: string[] = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    const total = year * 12 + (month - 1) - offset
    const y = Math.floor(total / 12)
    const m = (total % 12) + 1
    months.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`)
  }
  return months as [string, string, string, string, string, string]
}

const CENTS_SQL = 'ROUND("variation_dette_ttc_en_euros" * 100)'

type LeaseLedgerAggregateRow = {
  total_count: number
  due_cents: number | null
  future_cents: number | null
  future_count: number | null
  prior_cents: number | null
  has_categories: number | null
  last_tenant_payment: string | null
  last_apl_payment: string | null
  [key: string]: number | string | null
}

function parsePaymentMarker(raw: string | null): TimelinePaymentMarker | null {
  if (!raw) return null
  const sep = raw.indexOf('|')
  if (sep <= 0) return null
  const date = raw.slice(0, sep)
  const cents = Number(raw.slice(sep + 1))
  if (!date || !Number.isFinite(cents)) return null
  return { date, variation_dette_en_euros: centsToEur(cents) }
}

export function queryLeaseFinances(
  db: Database,
  ecrituresCols: ReadonlySet<string>,
  idBail: string,
  asOfDate: string,
  monthlyRentCc: number | null
): TimelineFinances | null {
  const months = lastSixMonths(asOfDate)
  const starts = months.map((m) => `${m}-01`) as [string, string, string, string, string, string]
  const hasCategoryCol = ecrituresCols.has('categorie_ecriture')

  const monthSelectParts: string[] = []
  const monthParams: string[] = []
  for (let i = 0; i < 6; i += 1) {
    const cond =
      i < 5
        ? `"exigible_le" >= ? AND "exigible_le" < ?`
        : `"exigible_le" >= ? AND "exigible_le" <= ?`
    const start = starts[i]!
    const end = i < 5 ? starts[i + 1]! : asOfDate
    monthSelectParts.push(
      `SUM(CASE WHEN ${cond} AND "variation_dette_ttc_en_euros" > 0 THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_deb`,
      `SUM(CASE WHEN ${cond} AND "variation_dette_ttc_en_euros" < 0 THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_cred`,
      `SUM(CASE WHEN ${cond} THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_net`
    )
    monthParams.push(start, end, start, end, start, end)
    if (hasCategoryCol) {
      monthSelectParts.push(
        `SUM(CASE WHEN ${cond} AND "categorie_ecriture" = 'encaissement_locataire' THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_loc`,
        `SUM(CASE WHEN ${cond} AND "categorie_ecriture" = 'caf_apl' THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_apl`
      )
      monthParams.push(start, end, start, end)
    }
  }

  const categorySelectSql = hasCategoryCol
    ? `,
       SUM(CASE WHEN "categorie_ecriture" IS NOT NULL AND trim("categorie_ecriture") != '' THEN 1 ELSE 0 END) AS has_categories,
       MAX(CASE WHEN "exigible_le" <= ? AND "categorie_ecriture" = 'encaissement_locataire' THEN "exigible_le" || '|' || CAST(${CENTS_SQL} AS INTEGER) END) AS last_tenant_payment,
       MAX(CASE WHEN "exigible_le" <= ? AND "categorie_ecriture" = 'caf_apl' THEN "exigible_le" || '|' || CAST(${CENTS_SQL} AS INTEGER) END) AS last_apl_payment`
    : `,
       0 AS has_categories,
       NULL AS last_tenant_payment,
       NULL AS last_apl_payment`

  const params: string[] = [
    asOfDate,
    asOfDate,
    asOfDate,
    starts[0],
    ...monthParams,
    ...(hasCategoryCol ? [asOfDate, asOfDate] : []),
    idBail
  ]

  const row = db
    .query<LeaseLedgerAggregateRow, string[]>(
      `SELECT
         COUNT(*) AS total_count,
         SUM(CASE WHEN "exigible_le" <= ? THEN ${CENTS_SQL} ELSE 0 END) AS due_cents,
         SUM(CASE WHEN "exigible_le" > ? THEN ${CENTS_SQL} ELSE 0 END) AS future_cents,
         SUM(CASE WHEN "exigible_le" > ? AND "variation_dette_ttc_en_euros" IS NOT NULL THEN 1 ELSE 0 END) AS future_count,
         SUM(CASE WHEN "exigible_le" < ? THEN ${CENTS_SQL} ELSE 0 END) AS prior_cents,
         ${monthSelectParts.join(',\n         ')}
         ${categorySelectSql}
       FROM "ecritures_locataires"
       WHERE "id_bail" = ?
         AND "exigible_le" >= '0'
         AND "exigible_le" < ':'`
    )
    .get(...params)

  if (!row || row.total_count === 0) return null

  const hasCategories = (row.has_categories ?? 0) > 0
  let runningCents = row.prior_cents ?? 0
  const monthlyEvolution: TimelineMonthlyEvolution[] = months.map((mois, index) => {
    const deb = Number(row[`m${index}_deb`] ?? 0)
    const cred = Number(row[`m${index}_cred`] ?? 0)
    const net = Number(row[`m${index}_net`] ?? 0)
    runningCents += net
    const entry: TimelineMonthlyEvolution = {
      mois,
      debits_en_euros: centsToEur(deb),
      credits_en_euros: centsToEur(cred),
      ...(hasCategories
        ? {
            dont_locataire_en_euros: centsToEur(Number(row[`m${index}_loc`] ?? 0)),
            dont_apl_en_euros: centsToEur(Number(row[`m${index}_apl`] ?? 0))
          }
        : {}),
      variation_en_euros: centsToEur(net),
      solde_en_euros: centsToEur(runningCents)
    }
    return entry
  })

  const solde = centsToEur(row.due_cents ?? 0)
  const futureCount = row.future_count ?? 0
  const equivalentMois =
    solde > 0 && monthlyRentCc && monthlyRentCc > 0
      ? Math.round((solde / monthlyRentCc) * 10) / 10
      : undefined

  return {
    solde_exigible_en_euros: solde,
    ...(futureCount > 0 ? { echeances_futures_en_euros: centsToEur(row.future_cents ?? 0) } : {}),
    ...(equivalentMois !== undefined ? { equivalent_mois_loyer: equivalentMois } : {}),
    ...(hasCategories
      ? {
          dernier_encaissement_locataire: parsePaymentMarker(row.last_tenant_payment),
          dernier_versement_apl: parsePaymentMarker(row.last_apl_payment)
        }
      : {}),
    evolution_mensuelle: monthlyEvolution
  }
}

export function queryRelatedBalances(
  db: Database,
  relatedIds: readonly string[],
  asOfDate: string
): Map<string, number | null> {
  const balances = new Map<string, number | null>()
  for (const id of relatedIds) balances.set(id, null)
  if (relatedIds.length === 0) return balances
  const placeholders = relatedIds.map(() => '?').join(', ')
  const rows = db
    .query<{ id_bail: string; row_count: number; due_cents: number | null }, string[]>(
      `SELECT "id_bail", COUNT(*) AS row_count, SUM(CASE WHEN "exigible_le" <= ? THEN ${CENTS_SQL} ELSE 0 END) AS due_cents
       FROM "ecritures_locataires"
       WHERE "id_bail" IN (${placeholders})
         AND "exigible_le" >= '0'
         AND "exigible_le" < ':'
       GROUP BY "id_bail"`
    )
    .all(asOfDate, ...relatedIds)
  for (const row of rows) {
    balances.set(row.id_bail, row.row_count > 0 ? centsToEur(row.due_cents ?? 0) : null)
  }
  return balances
}
