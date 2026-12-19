import type { Database } from 'bun:sqlite'

import { RELOCATION_DATE_COLUMNS } from '../../../shared/relocation'

export type RelocationSqlRow = Record<string, unknown>

export type RelocationFullLeaseRow = {
  id_bail: string
  id_client: string | null
  id_lot_principal: string
  id_candidature: string | null
  noms_titulaires: string | null
  emails_titulaires: string | null
  telephones_titulaires: string | null
  debut_bail_le: string
  conge_recu_le: string | null
  fin_juridique_bail_le: string | null
  liberation_physique_le: string | null
  signature_bail_le: string | null
  pre_etat_des_lieux_sortie_prevu_le: string | null
  pre_etat_des_lieux_sortie_realise_le: string | null
  etat_des_lieux_sortie_prevu_le: string | null
  etat_des_lieux_sortie_realise_le: string | null
  etat_des_lieux_entree_prevu_le: string | null
  etat_des_lieux_entree_realise_le: string | null
}

const RELOCATION_BAUX_COLUMNS = [
  'id_bail',
  'id_client',
  'id_lot_principal',
  'id_candidature',
  'noms_titulaires',
  'emails_titulaires',
  'telephones_titulaires',
  'debut_bail_le',
  'conge_recu_le',
  'fin_juridique_bail_le',
  'liberation_physique_le',
  ...RELOCATION_DATE_COLUMNS
] as const

const CHUNK_SIZE = 500
const BAIL_PREFIX = '__bail_'

export const quoteId = (col: string): string => `"${col.replaceAll('"', '""')}"`

export const tableColumns = (db: Database, table: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quoteId(table)})`)
      .all()
      .map((row) => row.name)
  )

export const queryChunked = <T>(
  ids: readonly string[],
  runChunk: (chunk: readonly string[]) => T[]
): T[] => {
  if (ids.length === 0) return []
  const out: T[] = []
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    out.push(...runChunk(ids.slice(i, i + CHUNK_SIZE)))
  }
  return out
}

const asText = (value: unknown): string | null => {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

const toFullLeaseRow = (row: RelocationSqlRow, prefix = ''): RelocationFullLeaseRow | null => {
  const idBail = asText(row[`${prefix}id_bail`])
  const idLot = asText(row[`${prefix}id_lot_principal`])
  const debut = asText(row[`${prefix}debut_bail_le`])
  if (!idBail || !idLot || !debut) return null
  return {
    id_bail: idBail,
    id_client: asText(row[`${prefix}id_client`]),
    id_lot_principal: idLot,
    id_candidature: asText(row[`${prefix}id_candidature`]),
    noms_titulaires: asText(row[`${prefix}noms_titulaires`]),
    emails_titulaires: asText(row[`${prefix}emails_titulaires`]),
    telephones_titulaires: asText(row[`${prefix}telephones_titulaires`]),
    debut_bail_le: debut,
    conge_recu_le: asText(row[`${prefix}conge_recu_le`]),
    fin_juridique_bail_le: asText(row[`${prefix}fin_juridique_bail_le`]),
    liberation_physique_le: asText(row[`${prefix}liberation_physique_le`]),
    signature_bail_le: asText(row[`${prefix}signature_bail_le`]),
    pre_etat_des_lieux_sortie_prevu_le: asText(row[`${prefix}pre_etat_des_lieux_sortie_prevu_le`]),
    pre_etat_des_lieux_sortie_realise_le: asText(
      row[`${prefix}pre_etat_des_lieux_sortie_realise_le`]
    ),
    etat_des_lieux_sortie_prevu_le: asText(row[`${prefix}etat_des_lieux_sortie_prevu_le`]),
    etat_des_lieux_sortie_realise_le: asText(row[`${prefix}etat_des_lieux_sortie_realise_le`]),
    etat_des_lieux_entree_prevu_le: asText(row[`${prefix}etat_des_lieux_entree_prevu_le`]),
    etat_des_lieux_entree_realise_le: asText(row[`${prefix}etat_des_lieux_entree_realise_le`])
  }
}

const notCancelledSql = (bauxCols: ReadonlySet<string>): string =>
  bauxCols.has('fin_juridique_bail_le')
    ? `AND (NULLIF(b."fin_juridique_bail_le", '') IS NULL OR b."fin_juridique_bail_le" > b."debut_bail_le")`
    : ''

const availableBauxColumns = (bauxCols: ReadonlySet<string>): string[] =>
  RELOCATION_BAUX_COLUMNS.filter((col) => bauxCols.has(col))

/** Requête 1 : lots vacants en exploitation (`id_bail_occupant IS NULL`). */
export function queryVacantLots(
  db: Database,
  patCols: ReadonlySet<string>,
  patSelect: readonly string[],
  communesJoin: string
): RelocationSqlRow[] {
  const vacantClause = patCols.has('id_bail_occupant') ? 'AND p."id_bail_occupant" IS NULL' : ''
  return db
    .query<RelocationSqlRow, []>(
      `SELECT ${patSelect.join(', ')}
       FROM "patrimoine" p
       ${communesJoin}
       WHERE p."statut_patrimonial" = 'en_exploitation'
         ${vacantClause}`
    )
    .all()
}

/**
 * Complément 1b : dernier bail sortant non annulé de chaque lot vacant (pour `vac/j`, `vac/e`
 * et continuité de `id_dossier = '<id_lot>::<id_bail>'`).
 */
export function queryLastOutgoingLeases(
  db: Database,
  vacantLotIds: readonly string[],
  today: string,
  bauxCols: ReadonlySet<string>
): Map<string, RelocationFullLeaseRow> {
  const result = new Map<string, RelocationFullLeaseRow>()
  if (vacantLotIds.length === 0) return result

  const hasLib = bauxCols.has('liberation_physique_le')
  const hasFin = bauxCols.has('fin_juridique_bail_le')
  if (!hasLib && !hasFin) return result

  const exitDateExpr =
    hasLib && hasFin
      ? `COALESCE(NULLIF(b."liberation_physique_le", ''), NULLIF(b."fin_juridique_bail_le", ''))`
      : hasLib
        ? `NULLIF(b."liberation_physique_le", '')`
        : `NULLIF(b."fin_juridique_bail_le", '')`

  const cols = availableBauxColumns(bauxCols)
  const outerSelect = cols.map(quoteId).join(', ')
  const innerSelect = cols.map((col) => `b.${quoteId(col)}`).join(', ')
  const notCancelled = notCancelledSql(bauxCols)

  const rows = queryChunked(vacantLotIds, (chunk) =>
    db
      .query<RelocationSqlRow, string[]>(
        `SELECT ${outerSelect}
         FROM (
           SELECT
             ${innerSelect},
             ROW_NUMBER() OVER (
               PARTITION BY b."id_lot_principal"
               ORDER BY ${exitDateExpr} DESC, b."debut_bail_le" DESC, b."id_bail" ASC
             ) AS rn
           FROM "baux" b
           WHERE b."id_lot_principal" IN (${chunk.map(() => '?').join(', ')})
             AND NULLIF(b."debut_bail_le", '') <= ?
             AND ${exitDateExpr} IS NOT NULL
             ${notCancelled}
         )
         WHERE rn = 1`
      )
      .all(...chunk, today)
  )

  for (const row of rows) {
    const lease = toFullLeaseRow(row)
    if (lease) result.set(lease.id_lot_principal, lease)
  }
  return result
}

/**
 * Requête 2 : lots occupés en préavis (`fin_juridique_bail_le >= :today`, non annulé,
 * joint sur `id_bail_occupant` et `id_lot_principal`).
 */
export function queryPreavisLots(
  db: Database,
  today: string,
  patCols: ReadonlySet<string>,
  bauxCols: ReadonlySet<string>,
  patSelect: readonly string[],
  communesJoin: string
): Array<{ lotRow: RelocationSqlRow; b_out: RelocationFullLeaseRow }> {
  if (!patCols.has('id_bail_occupant') || !bauxCols.has('fin_juridique_bail_le')) {
    return []
  }

  const bauxPrefixed = availableBauxColumns(bauxCols).map(
    (col) => `b.${quoteId(col)} AS ${quoteId(`${BAIL_PREFIX}${col}`)}`
  )

  const rows = db
    .query<RelocationSqlRow, [string, string]>(
      `SELECT ${patSelect.join(', ')}, ${bauxPrefixed.join(', ')}
       FROM "patrimoine" p
       JOIN "baux" b
         ON b."id_bail" = p."id_bail_occupant"
         AND b."id_lot_principal" = p."id_lot"
       ${communesJoin}
       WHERE p."statut_patrimonial" = 'en_exploitation'
         AND NULLIF(b."debut_bail_le", '') <= ?
         AND b."fin_juridique_bail_le" >= ?
         AND b."fin_juridique_bail_le" > b."debut_bail_le"`
    )
    .all(today, today)

  const out: Array<{ lotRow: RelocationSqlRow; b_out: RelocationFullLeaseRow }> = []
  for (const row of rows) {
    const b_out = toFullLeaseRow(row, BAIL_PREFIX)
    if (b_out) out.push({ lotRow: row, b_out })
  }
  return out
}

/**
 * Requête 3 : bail futur le plus proche (`debut_bail_le > :today`, trié par `debut_bail_le ASC`,
 * `id_bail ASC`) pour enrichir les lots vacants et en préavis.
 */
export function queryFutureLeases(
  db: Database,
  lotIds: readonly string[],
  today: string,
  bauxCols: ReadonlySet<string>
): Map<string, RelocationFullLeaseRow> {
  const result = new Map<string, RelocationFullLeaseRow>()
  if (lotIds.length === 0) return result

  const cols = availableBauxColumns(bauxCols)
  const outerSelect = cols.map(quoteId).join(', ')
  const innerSelect = cols.map((col) => `b.${quoteId(col)}`).join(', ')
  const notCancelled = notCancelledSql(bauxCols)

  const rows = queryChunked(lotIds, (chunk) =>
    db
      .query<RelocationSqlRow, string[]>(
        `SELECT ${outerSelect}
         FROM (
           SELECT
             ${innerSelect},
             ROW_NUMBER() OVER (
               PARTITION BY b."id_lot_principal"
               ORDER BY b."debut_bail_le" ASC, b."id_bail" ASC
             ) AS rn
           FROM "baux" b
           WHERE b."id_lot_principal" IN (${chunk.map(() => '?').join(', ')})
             AND b."debut_bail_le" > ?
             ${notCancelled}
         )
         WHERE rn = 1`
      )
      .all(...chunk, today)
  )

  for (const row of rows) {
    const lease = toFullLeaseRow(row)
    if (lease) result.set(lease.id_lot_principal, lease)
  }
  return result
}

/** Résolution mono-lot (pour `GET /timeline?id_lot=`) utilisant exactement les mêmes 3 requêtes SQL. */
export function queryLotRotationLeaseIds(
  db: Database,
  idLot: string,
  today: string
): { inScope: boolean; b_out_id: string | null; b_in_id: string | null } {
  const patCols = tableColumns(db, 'patrimoine')
  const bauxCols = tableColumns(db, 'baux')
  if (
    !patCols.has('id_lot') ||
    !bauxCols.has('id_bail') ||
    !bauxCols.has('id_lot_principal') ||
    !bauxCols.has('debut_bail_le')
  ) {
    return { inScope: false, b_out_id: null, b_in_id: null }
  }

  const selectCols = [
    ...(patCols.has('statut_patrimonial') ? ['"statut_patrimonial"'] : []),
    ...(patCols.has('id_bail_occupant') ? ['"id_bail_occupant"'] : [])
  ]
  const patRow =
    selectCols.length > 0
      ? db
          .query<RelocationSqlRow, [string]>(
            `SELECT ${selectCols.join(', ')} FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1`
          )
          .get(idLot)
      : db
          .query<RelocationSqlRow, [string]>(
            'SELECT "id_lot" FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1'
          )
          .get(idLot)

  if (!patRow) return { inScope: false, b_out_id: null, b_in_id: null }
  if (
    patCols.has('statut_patrimonial') &&
    asText(patRow['statut_patrimonial']) !== 'en_exploitation'
  ) {
    return { inScope: false, b_out_id: null, b_in_id: null }
  }

  const occupantLeaseId = patCols.has('id_bail_occupant')
    ? asText(patRow['id_bail_occupant'])
    : null

  if (occupantLeaseId == null) {
    const b_out = queryLastOutgoingLeases(db, [idLot], today, bauxCols).get(idLot) ?? null
    const b_in = queryFutureLeases(db, [idLot], today, bauxCols).get(idLot) ?? null
    return {
      inScope: true,
      b_out_id: b_out?.id_bail ?? null,
      b_in_id: b_in?.id_bail ?? null
    }
  }

  if (!bauxCols.has('fin_juridique_bail_le')) {
    return { inScope: false, b_out_id: null, b_in_id: null }
  }

  const preavis = db
    .query<{ id_bail: string }, [string, string, string, string]>(
      `SELECT b."id_bail"
       FROM "baux" b
       WHERE b."id_bail" = ?
         AND b."id_lot_principal" = ?
         AND NULLIF(b."debut_bail_le", '') <= ?
         AND b."fin_juridique_bail_le" >= ?
         AND b."fin_juridique_bail_le" > b."debut_bail_le"
       LIMIT 1`
    )
    .get(occupantLeaseId, idLot, today, today)

  if (!preavis) return { inScope: false, b_out_id: null, b_in_id: null }

  const b_in = queryFutureLeases(db, [idLot], today, bauxCols).get(idLot) ?? null
  return {
    inScope: true,
    b_out_id: occupantLeaseId,
    b_in_id: b_in?.id_bail ?? null
  }
}
