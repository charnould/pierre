import type { Database } from 'bun:sqlite'

import { type ActivityModule, activityTimestamp } from '../../shared/activities'
import { CARL_RECLAMATION_FIELDS, CARL_TRAVAUX_FIELDS } from '../../shared/carl'
import {
  coreDataContractForFilename,
  DATASTORE_TABLES,
  parseCoreMeta
} from '../../shared/core-data'
import { computeLeaseStatus } from '../../shared/lease-status'
import { isPiiColumn } from '../../shared/pii'
import { asciiCompare } from '../../shared/primitives'
import type {
  LeaseStatus,
  RelatedLease,
  TimelineAlert,
  TimelineAnchor,
  TimelineCaseTracking,
  TimelineDeadline,
  TimelineFinances,
  TimelineLease,
  TimelineLot,
  TimelineOpenApplication,
  TimelineOpenClaim,
  TimelineOpenWorkOrder,
  TimelineResponse
} from '../../shared/timeline'
import { readOttoCoreMetaBytesInDb } from './knowledge/knowledge-sources'
import { parseQualificationOutput } from './qualify-model'
import { queryLotRotationLeaseIds } from './relocation/sql'
import { quoteIdentifier } from './sql-helpers'
import { projectActivityRows } from './timeline/activities'
import { queryLeaseFinances, queryRelatedBalances } from './timeline/finances'
import {
  type ActivityTimelineRow,
  addDays,
  asNumber,
  asText,
  CLAIM_EVENT_FIELDS,
  EMPTY_MASK_SET,
  existingTables,
  findOccupantLeaseIds,
  INSURANCE_ALERT_DAYS,
  INSURANCE_HORIZON_DAYS,
  LEASE_OBSERVED_DATES,
  LEASE_SCHEDULED_PAIRS,
  leasePriority,
  LEDGER_CATEGORY_EVENT_TYPES,
  LEDGER_EVENT_FIELDS,
  LEDGER_JOURNAL_CATEGORIES,
  MORATORIUM_ALERT_DAYS,
  pickErpFields,
  queryLotContext,
  type RankedEvent,
  readManualRelocationDateSet,
  RECENT_REJECT_DAYS,
  selectExistingColumns,
  type SqlRow,
  tableColumns
} from './timeline/helpers'
import { aggregateWorkOrders } from './work-orders'

export const MAX_TIMELINE_EVENTS = 2_000

export type TimelineOptions = {
  anchor: TimelineAnchor
  includeLedger?: boolean
  allowedModules?: ReadonlySet<ActivityModule>
  asOf?: string
  /** Optional `YYYY-MM-DD` lower bound applied ONLY to `evenements[]`. */
  since?: string
  /** Desktop session only: attaches `id_activite` to activity events and open tasks. */
  includeDesktopMeta?: boolean
}

// ---------------------------------------------------------------------------
// 5. Client lease resolver & Core metadata freshness
// ---------------------------------------------------------------------------

export function resolveLeaseIdForClient(db: Database, rawIdClient: string): string | null {
  const idClient = rawIdClient.trim()
  if (!idClient) return null
  const bauxCols = tableColumns(db, 'baux')
  if (!bauxCols.has('id_client') || !bauxCols.has('id_bail')) return null
  const selectCols = selectExistingColumns(bauxCols, [
    'id_bail',
    'debut_bail_le',
    'conge_recu_le',
    'fin_juridique_bail_le',
    'liberation_physique_le'
  ])
  const rows = db
    .query<SqlRow, [string]>(
      `SELECT ${selectCols.map(quoteIdentifier).join(', ')} FROM "baux" WHERE "id_client" = ?`
    )
    .all(idClient)
  if (rows.length === 0) return null

  const asOfDate = activityTimestamp().slice(0, 10)
  const patCols = tableColumns(db, 'patrimoine')
  const occupied = findOccupantLeaseIds(
    db,
    patCols,
    rows.map((r) => asText(r['id_bail'])).filter((v): v is string => Boolean(v))
  )

  rows.sort((a, b) => {
    const idA = asText(a['id_bail']) ?? ''
    const idB = asText(b['id_bail']) ?? ''
    const statusA = computeLeaseStatus(
      {
        debut_bail_le: asText(a['debut_bail_le']),
        conge_recu_le: asText(a['conge_recu_le']),
        fin_juridique_bail_le: asText(a['fin_juridique_bail_le']),
        liberation_physique_le: asText(a['liberation_physique_le'])
      },
      asOfDate,
      occupied.has(idA)
    )
    const statusB = computeLeaseStatus(
      {
        debut_bail_le: asText(b['debut_bail_le']),
        conge_recu_le: asText(b['conge_recu_le']),
        fin_juridique_bail_le: asText(b['fin_juridique_bail_le']),
        liberation_physique_le: asText(b['liberation_physique_le'])
      },
      asOfDate,
      occupied.has(idB)
    )
    const rankDiff = leasePriority(statusA) - leasePriority(statusB)
    if (rankDiff !== 0) return rankDiff
    const debutDiff = asciiCompare(
      asText(b['debut_bail_le']) ?? '',
      asText(a['debut_bail_le']) ?? ''
    )
    if (debutDiff !== 0) return debutDiff
    return asciiCompare(idA, idB)
  })

  return asText(rows[0]?.['id_bail']) ?? null
}

function readErpFreshness(
  db: Database,
  presentTables: ReadonlySet<string>
): { donnees_erp_au?: Record<string, string>; tables_absentes?: string[] } {
  const absent = DATASTORE_TABLES.filter((table) => !presentTables.has(table))
  let erpDataAsOf: Record<string, string> | undefined
  if (presentTables.has('settings')) {
    const rawMeta = readOttoCoreMetaBytesInDb(db)
    if (rawMeta) {
      const parsed = parseCoreMeta(rawMeta)
      if (parsed.ok) {
        const out: Record<string, string> = {}
        for (const [filename, stamp] of Object.entries(parsed.meta.extractions)) {
          const contract = coreDataContractForFilename(filename)
          if (contract) out[contract.table] = stamp.slice(0, 10)
        }
        if (Object.keys(out).length > 0) erpDataAsOf = out
      }
    }
  }
  return {
    ...(erpDataAsOf ? { donnees_erp_au: erpDataAsOf } : {}),
    ...(absent.length > 0 ? { tables_absentes: absent } : {})
  }
}

// ---------------------------------------------------------------------------
// 6. Main entry point (`getTimeline`)
// ---------------------------------------------------------------------------

function compareRankedEvents(a: RankedEvent, b: RankedEvent): number {
  return (
    asciiCompare(a.event.date, b.event.date) ||
    asciiCompare(a.event.type, b.event.type) ||
    asciiCompare(a.event.ref, b.event.ref) ||
    a.order - b.order
  )
}

export function getTimeline(db: Database, options: TimelineOptions): TimelineResponse | null {
  const anchorId = options.anchor.id.trim()
  if (!anchorId) return null
  const anchor: TimelineAnchor = { type: options.anchor.type, id: anchorId }
  const asOf = options.asOf ?? activityTimestamp()
  const asOfDate = asOf.slice(0, 10)
  const includeLedger = options.includeLedger === true
  const includeDesktopMeta = options.includeDesktopMeta === true
  const allowedModules = options.allowedModules
  const since = options.since?.trim() || undefined

  const startedTx = !db.inTransaction
  if (startedTx) db.run('BEGIN DEFERRED')

  try {
    const present = existingTables(db)
    const { donnees_erp_au: erpDataAsOf, tables_absentes: missingTables } = readErpFreshness(
      db,
      present
    )

    const bauxCols = present.has('baux') ? tableColumns(db, 'baux') : new Set<string>()
    const patCols = present.has('patrimoine') ? tableColumns(db, 'patrimoine') : new Set<string>()
    const communesCols = present.has('communes') ? tableColumns(db, 'communes') : new Set<string>()
    const candCols = present.has('candidatures')
      ? tableColumns(db, 'candidatures')
      : new Set<string>()
    const recCols = present.has('reclamations')
      ? tableColumns(db, 'reclamations')
      : new Set<string>()
    const hasModelQuals = present.has('model_qualifications')
    const travauxCols = present.has('prestations_travaux')
      ? tableColumns(db, 'prestations_travaux')
      : new Set<string>()
    const ecrituresCols =
      includeLedger && present.has('ecritures_locataires')
        ? tableColumns(db, 'ecritures_locataires')
        : new Set<string>()
    const activitesCols = present.has('activites')
      ? tableColumns(db, 'activites')
      : new Set<string>()

    const bauxLeCols = [...bauxCols].filter((col) => col.endsWith('_le') && !isPiiColumn(col))
    const bauxSelectCols = selectExistingColumns(bauxCols, [
      'id_bail',
      'id_client',
      'id_lot_principal',
      'id_candidature',
      'type_titulaire',
      'motif_fin_bail',
      ...bauxLeCols
    ])

    // -----------------------------------------------------------------------
    // Step A — Resolve anchor target (`bail` | `reclamation` | `lot`)
    // -----------------------------------------------------------------------
    let leaseRow: SqlRow | null = null
    let relatedLeaseRows: SqlRow[] = []
    let lotAllLeases: SqlRow[] = []
    const currentRotationLeaseIds = new Set<string>()
    let targetLotId: string | null = null
    let targetClaimRow: SqlRow | null = null
    let lotModel: TimelineLot | null = null

    function fetchLeaseById(id: string): SqlRow | null {
      if (!bauxCols.has('id_bail')) return null
      return (
        db
          .query<SqlRow, [string]>(
            `SELECT ${bauxSelectCols.map(quoteIdentifier).join(', ')} FROM "baux" WHERE "id_bail" = ? LIMIT 1`
          )
          .get(id) ?? null
      )
    }

    function fetchRelatedLeasesByClient(idClient: string, excludeBail: string): SqlRow[] {
      if (!bauxCols.has('id_client')) return []
      const relCols = selectExistingColumns(bauxCols, [
        'id_bail',
        'id_lot_principal',
        'debut_bail_le',
        'conge_recu_le',
        'fin_juridique_bail_le',
        'liberation_physique_le',
        'motif_fin_bail'
      ])
      return db
        .query<SqlRow, [string, string]>(
          `SELECT ${relCols.map(quoteIdentifier).join(', ')}
           FROM "baux"
           WHERE "id_client" = ? AND "id_bail" != ?`
        )
        .all(idClient, excludeBail)
    }

    function fetchClaimById(id: string): SqlRow | null {
      if (!recCols.has('id_reclamation')) return null
      const baseCols = selectExistingColumns(recCols, [
        'id_reclamation',
        'id_bail',
        'id_lot',
        'id_client_declarant',
        'date_heure_creation',
        'date_heure_cloture',
        'canal_entree',
        'service_en_charge_hierarchie',
        'message_initial',
        ...(hasModelQuals ? [] : CARL_RECLAMATION_FIELDS)
      ])
      const selectSql = [
        ...baseCols.map((col) => `r.${quoteIdentifier(col)}`),
        ...(hasModelQuals ? ['q."output" AS "_carl_output"'] : [])
      ].join(', ')
      const carlJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."table_name" = \'reclamations\' AND q."item_id" = r."id_reclamation"'
        : ''
      return (
        db
          .query<SqlRow, [string]>(
            `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_reclamation" = ? LIMIT 1`
          )
          .get(id) ?? null
      )
    }

    if (anchor.type === 'bail') {
      leaseRow = fetchLeaseById(anchor.id)
      if (!leaseRow) return null
      targetLotId = asText(leaseRow['id_lot_principal']) ?? null
      const idClient = asText(leaseRow['id_client'])
      if (idClient) relatedLeaseRows = fetchRelatedLeasesByClient(idClient, anchor.id)
    } else if (anchor.type === 'reclamation') {
      targetClaimRow = fetchClaimById(anchor.id)
      if (!targetClaimRow) return null
      const claimBail = asText(targetClaimRow['id_bail'])
      if (claimBail) {
        leaseRow = fetchLeaseById(claimBail)
        if (leaseRow) {
          targetLotId =
            asText(leaseRow['id_lot_principal']) ?? asText(targetClaimRow['id_lot']) ?? null
          const idClient = asText(leaseRow['id_client'])
          if (idClient) relatedLeaseRows = fetchRelatedLeasesByClient(idClient, claimBail)
        }
      }
      if (!targetLotId) targetLotId = asText(targetClaimRow['id_lot']) ?? null
    } else {
      // anchor.type === 'lot'
      lotModel = queryLotContext(db, patCols, communesCols, anchor.id)
      if (!lotModel) return null
      targetLotId = anchor.id

      // Find occupant lease via patrimoine.id_bail_occupant or baux.id_lot_principal
      const patOccupant = patCols.has('id_bail_occupant')
        ? db
            .query<{ id_bail_occupant: string | null }, [string]>(
              'SELECT "id_bail_occupant" FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1'
            )
            .get(anchor.id)?.id_bail_occupant
        : null
      const lotLeases = bauxCols.has('id_lot_principal')
        ? db
            .query<SqlRow, [string]>(
              `SELECT ${bauxSelectCols.map(quoteIdentifier).join(', ')} FROM "baux" WHERE "id_lot_principal" = ?`
            )
            .all(anchor.id)
        : []
      const occupantSet = new Set<string>(patOccupant ? [patOccupant] : [])
      const sortedLotLeases = [...lotLeases].toSorted((a, b) => {
        const idA = asText(a['id_bail']) ?? ''
        const idB = asText(b['id_bail']) ?? ''
        const statusA = computeLeaseStatus(
          {
            debut_bail_le: asText(a['debut_bail_le']),
            conge_recu_le: asText(a['conge_recu_le']),
            fin_juridique_bail_le: asText(a['fin_juridique_bail_le']),
            liberation_physique_le: asText(a['liberation_physique_le'])
          },
          asOfDate,
          occupantSet.has(idA)
        )
        const statusB = computeLeaseStatus(
          {
            debut_bail_le: asText(b['debut_bail_le']),
            conge_recu_le: asText(b['conge_recu_le']),
            fin_juridique_bail_le: asText(b['fin_juridique_bail_le']),
            liberation_physique_le: asText(b['liberation_physique_le'])
          },
          asOfDate,
          occupantSet.has(idB)
        )
        return (
          leasePriority(statusA) - leasePriority(statusB) ||
          asciiCompare(asText(b['debut_bail_le']) ?? '', asText(a['debut_bail_le']) ?? '') ||
          asciiCompare(idA, idB)
        )
      })

      if (patOccupant) {
        const found =
          sortedLotLeases.find((r) => asText(r['id_bail']) === patOccupant) ??
          fetchLeaseById(patOccupant)
        if (found) leaseRow = found
      }
      if (!leaseRow && sortedLotLeases.length > 0) {
        const best = sortedLotLeases[0]!
        const bestStatus = computeLeaseStatus(
          {
            debut_bail_le: asText(best['debut_bail_le']),
            conge_recu_le: asText(best['conge_recu_le']),
            fin_juridique_bail_le: asText(best['fin_juridique_bail_le']),
            liberation_physique_le: asText(best['liberation_physique_le'])
          },
          asOfDate,
          false
        )
        if (bestStatus !== 'termine') leaseRow = best
      }
      const primaryId = leaseRow ? asText(leaseRow['id_bail']) : null
      relatedLeaseRows = sortedLotLeases.filter((r) => asText(r['id_bail']) !== primaryId)
      lotAllLeases = sortedLotLeases
      if (leaseRow && primaryId && !lotAllLeases.some((r) => asText(r['id_bail']) === primaryId)) {
        lotAllLeases = [leaseRow, ...lotAllLeases]
      }
      const rotationSelection = queryLotRotationLeaseIds(db, anchor.id, asOfDate)
      if (rotationSelection.inScope) {
        if (rotationSelection.b_out_id) currentRotationLeaseIds.add(rotationSelection.b_out_id)
        if (rotationSelection.b_in_id) currentRotationLeaseIds.add(rotationSelection.b_in_id)
      }
    }

    if (!lotModel && targetLotId) {
      lotModel = queryLotContext(db, patCols, communesCols, targetLotId)
    }

    const leaseId = leaseRow ? (asText(leaseRow['id_bail']) ?? null) : null
    const allLeaseIds = [
      ...(leaseId ? [leaseId] : []),
      ...relatedLeaseRows.map((r) => asText(r['id_bail'])).filter((v): v is string => Boolean(v))
    ]
    const occupantLeases = findOccupantLeaseIds(db, patCols, allLeaseIds)

    const allEvents: RankedEvent[] = []
    const deadlines: TimelineDeadline[] = []
    const openClaimsRaw: SqlRow[] = []
    const openWorkOrders: TimelineOpenWorkOrder[] = []
    const openApplications: TimelineOpenApplication[] = []
    const workOrderIdsByClaim = new Map<string, string[]>()

    // -----------------------------------------------------------------------
    // Step B — Lease events, status & scheduled deadlines
    // -----------------------------------------------------------------------
    function projectLeaseRow(
      row: SqlRow,
      id: string,
      opts: { emitDeadlines: boolean; maskCols: ReadonlySet<string> }
    ): LeaseStatus {
      const debut = asText(row['debut_bail_le'])
      const conge = asText(row['conge_recu_le'])
      const finJuridique = asText(row['fin_juridique_bail_le'])
      const liberation = asText(row['liberation_physique_le'])
      const assurance = asText(row['echeance_assurance_habitation_le'])

      const status = computeLeaseStatus(
        {
          debut_bail_le: debut,
          conge_recu_le: conge,
          fin_juridique_bail_le: finJuridique,
          liberation_physique_le: liberation
        },
        asOfDate,
        occupantLeases.has(id)
      )

      // Observed lease events (<= asOfDate)
      for (const [col, type, payloadFields] of LEASE_OBSERVED_DATES) {
        if (opts.maskCols.has(col)) continue
        const val = asText(row[col])
        if (!val) continue
        if (val.slice(0, 10) <= asOfDate) {
          const extra = payloadFields ? pickErpFields(row, payloadFields) : {}
          allEvents.push({
            order: 0,
            event: {
              date: val,
              type,
              acteur: 'erp',
              ref: id,
              ...extra
            }
          })
        } else if (
          opts.emitDeadlines &&
          (col === 'debut_bail_le' || col === 'fin_juridique_bail_le')
        ) {
          deadlines.push({ date: val, type: col, ref: id })
        }
      }

      // Scheduled pairs (*_prevu_le without realized counterpart)
      const handledScheduledCols = new Set<string>([
        'echeance_assurance_habitation_le',
        ...LEASE_OBSERVED_DATES.map(([col]) => col)
      ])
      for (const [scheduledCol, observedCol] of LEASE_SCHEDULED_PAIRS) {
        handledScheduledCols.add(scheduledCol)
        if (!opts.emitDeadlines || opts.maskCols.has(scheduledCol)) continue
        const scheduledVal = asText(row[scheduledCol])
        const observedVal = opts.maskCols.has(observedCol) ? undefined : asText(row[observedCol])
        if (scheduledVal && (!observedVal || observedVal.slice(0, 10) > asOfDate)) {
          deadlines.push({
            date: scheduledVal,
            type: scheduledCol,
            ref: id,
            ...(scheduledVal.slice(0, 10) < asOfDate ? { en_retard: true } : {})
          })
        }
      }

      // Insurance deadline on active / en_preavis leases within 60-day horizon
      if (
        opts.emitDeadlines &&
        assurance &&
        (status === 'actif' || status === 'en_preavis') &&
        assurance.slice(0, 10) <= addDays(asOfDate, INSURANCE_HORIZON_DAYS)
      ) {
        deadlines.push({
          date: assurance,
          type: 'echeance_assurance_habitation_le',
          ref: id,
          ...(assurance.slice(0, 10) < asOfDate ? { en_retard: true } : {})
        })
      }

      // Any extra *_prevu_le / *_prevue_le / echeance_*_le columns on baux
      for (const col of bauxLeCols) {
        if (handledScheduledCols.has(col) || opts.maskCols.has(col)) continue
        const val = asText(row[col])
        if (!val) continue
        if (col.includes('_prevu') || col.startsWith('echeance_') || val.slice(0, 10) > asOfDate) {
          if (opts.emitDeadlines) {
            deadlines.push({
              date: val,
              type: col,
              ref: id,
              ...(val.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
        } else {
          allEvents.push({
            order: 0,
            event: {
              date: val,
              type: `bail.${col.replace(/_le$/, '')}`,
              acteur: 'erp',
              ref: id
            }
          })
        }
      }

      return status
    }

    let leaseStatusValue: LeaseStatus | null = null
    if (anchor.type === 'lot') {
      const manualDateSet = readManualRelocationDateSet(db, present)
      for (const row of lotAllLeases) {
        const id = asText(row['id_bail'])
        if (!id) continue
        const statusPre = computeLeaseStatus(
          {
            debut_bail_le: asText(row['debut_bail_le']),
            conge_recu_le: asText(row['conge_recu_le']),
            fin_juridique_bail_le: asText(row['fin_juridique_bail_le']),
            liberation_physique_le: asText(row['liberation_physique_le'])
          },
          asOfDate,
          occupantLeases.has(id)
        )
        const isCurrentPair = currentRotationLeaseIds.has(id)
        const status = projectLeaseRow(row, id, {
          emitDeadlines: statusPre !== 'termine' || isCurrentPair,
          maskCols: isCurrentPair ? manualDateSet : EMPTY_MASK_SET
        })
        if (id === leaseId) leaseStatusValue = status
      }
    } else if (leaseRow && leaseId) {
      leaseStatusValue = projectLeaseRow(leaseRow, leaseId, {
        emitDeadlines: true,
        maskCols: EMPTY_MASK_SET
      })
    }

    // -----------------------------------------------------------------------
    // Step C — Candidatures
    // -----------------------------------------------------------------------
    const candidatureRows: SqlRow[] = []
    if (candCols.has('id_candidature')) {
      const candSelectCols = selectExistingColumns(candCols, [
        'id_candidature',
        'id_lot',
        'contingent_reservataire',
        'proposition_emise_le',
        'proposition_expire_le',
        'visite_logement_prevue_le',
        'visite_logement_realisee_le',
        'acceptation_candidat_le',
        'refus_candidat_le',
        'motifs_refus_candidat',
        'inscription_caleol_le',
        'seance_caleol_prevue_le',
        'seance_caleol_tenue_le',
        'decision_caleol',
        'rang_caleol'
      ])
      const seenCand = new Set<string>()
      function addCandRows(rows: SqlRow[]) {
        for (const r of rows) {
          const id = asText(r['id_candidature'])
          if (!id || seenCand.has(id)) continue
          seenCand.add(id)
          candidatureRows.push(r)
        }
      }
      const leaseCandId = leaseRow ? asText(leaseRow['id_candidature']) : undefined
      if (leaseCandId) {
        addCandRows(
          db
            .query<SqlRow, [string]>(
              `SELECT ${candSelectCols.map(quoteIdentifier).join(', ')} FROM "candidatures" WHERE "id_candidature" = ?`
            )
            .all(leaseCandId)
        )
      }
      if (anchor.type === 'lot' && candCols.has('id_lot')) {
        addCandRows(
          db
            .query<SqlRow, [string]>(
              `SELECT ${candSelectCols.map(quoteIdentifier).join(', ')} FROM "candidatures" WHERE "id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      for (const row of candidatureRows) {
        const ref = asText(row['id_candidature'])
        if (!ref) continue
        const idLot = asText(row['id_lot'])
        const baseLot = idLot ? { id_lot: idLot } : {}

        const propEmise = asText(row['proposition_emise_le'])
        const visiteReal = asText(row['visite_logement_realisee_le'])
        const accepte = asText(row['acceptation_candidat_le'])
        const refuse = asText(row['refus_candidat_le'])
        const inscritCaleol = asText(row['inscription_caleol_le'])
        const seanceTenue = asText(row['seance_caleol_tenue_le'])
        const decision = asText(row['decision_caleol'])

        if (propEmise && propEmise.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: propEmise,
              type: 'candidature.proposition_emise',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire'])
            }
          })
        }
        if (visiteReal && visiteReal.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: visiteReal,
              type: 'candidature.visite_realisee',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (accepte && accepte.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: accepte,
              type: 'candidature.acceptee_candidat',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (refuse && refuse.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: refuse,
              type: 'candidature.refusee_candidat',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire', 'motifs_refus_candidat'])
            }
          })
        }
        if (inscritCaleol && inscritCaleol.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: inscritCaleol,
              type: 'candidature.inscrite_caleol',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (seanceTenue && seanceTenue.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: seanceTenue,
              type: 'candidature.decision_caleol',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire', 'decision_caleol', 'rang_caleol'])
            }
          })
        }

        const isClosed =
          Boolean(refuse && refuse.slice(0, 10) <= asOfDate) ||
          Boolean(seanceTenue && seanceTenue.slice(0, 10) <= asOfDate && decision)
        if (!isClosed && anchor.type === 'lot' && idLot) {
          const propExpire = asText(row['proposition_expire_le'])
          const visitePrevue = asText(row['visite_logement_prevue_le'])
          const seancePrevue = asText(row['seance_caleol_prevue_le'])
          const rang = asNumber(row['rang_caleol'])
          const contingent = asText(row['contingent_reservataire'])
          openApplications.push({
            id_candidature: ref,
            id_lot: idLot,
            ...(contingent ? { contingent_reservataire: contingent } : {}),
            ...(propEmise ? { proposition_emise_le: propEmise } : {}),
            ...(propExpire ? { proposition_expire_le: propExpire } : {}),
            ...(visitePrevue ? { visite_logement_prevue_le: visitePrevue } : {}),
            ...(visiteReal ? { visite_logement_realisee_le: visiteReal } : {}),
            ...(seancePrevue ? { seance_caleol_prevue_le: seancePrevue } : {}),
            ...(decision ? { decision_caleol: decision } : {}),
            ...(rang !== undefined ? { rang_caleol: rang } : {})
          })
          if (propExpire) {
            deadlines.push({
              date: propExpire,
              type: 'proposition_expire_le',
              ref,
              ...(propExpire.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
          if (visitePrevue && !visiteReal) {
            deadlines.push({
              date: visitePrevue,
              type: 'visite_logement_prevue_le',
              ref,
              ...(visitePrevue.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
          if (seancePrevue && !seanceTenue) {
            deadlines.push({
              date: seancePrevue,
              type: 'seance_caleol_prevue_le',
              ref,
              ...(seancePrevue.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step D — Prestations travaux (agrégées par id_commande)
    // -----------------------------------------------------------------------
    if (travauxCols.has('id_prestation') && travauxCols.has('id_commande')) {
      const workCols = selectExistingColumns(travauxCols, [
        'id_prestation',
        'id_commande',
        'id_reclamation',
        'id_bail',
        'id_lot',
        'contexte_intervention',
        'nom_prestataire',
        'montant_engage_ht_en_euros',
        'montant_facture_ht_en_euros',
        'montant_facture_ttc_en_euros',
        'libelle_prestation',
        'commande_emise_le',
        'debut_travaux_prevu_le',
        'debut_travaux_reel_le',
        'fin_travaux_prevue_le',
        'fin_travaux_reelle_le',
        'facturation_soldee_le',
        ...(hasModelQuals ? [] : CARL_TRAVAUX_FIELDS)
      ])
      const workSelectSql = [
        ...workCols.map((col) => `p.${quoteIdentifier(col)}`),
        ...(hasModelQuals ? ['q."output" AS "_carl_output"'] : [])
      ].join(', ')
      const carlWorkJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."table_name" = \'prestations_travaux\' AND q."item_id" = p."id_prestation"'
        : ''
      const seenPrestations = new Set<string>()
      const workRows: SqlRow[] = []
      function addWork(rows: SqlRow[]) {
        for (const r of rows) {
          const id = asText(r['id_prestation'])
          if (!id || seenPrestations.has(id)) continue
          seenPrestations.add(id)
          workRows.push(r)
        }
      }
      if (leaseId && travauxCols.has('id_bail')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "prestations_travaux" p ${carlWorkJoin} WHERE p."id_bail" = ?`
            )
            .all(leaseId)
        )
      }
      if (anchor.type === 'reclamation' && !leaseId && travauxCols.has('id_reclamation')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "prestations_travaux" p ${carlWorkJoin} WHERE p."id_reclamation" = ?`
            )
            .all(anchor.id)
        )
      }
      if (anchor.type === 'lot' && travauxCols.has('id_lot')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "prestations_travaux" p ${carlWorkJoin} WHERE p."id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      const aggregatedOrders = aggregateWorkOrders(
        workRows,
        hasModelQuals ? undefined : { inlineQualificationFields: CARL_TRAVAUX_FIELDS }
      )

      for (const order of aggregatedOrders) {
        const ref = order.id_commande
        for (const recRef of order.id_reclamations) {
          const list = workOrderIdsByClaim.get(recRef) ?? []
          list.push(ref)
          workOrderIdsByClaim.set(recRef, list)
        }

        const recRef = order.id_reclamation
        const emisLe = order.commande_emise_le
        const debutReel = order.debut_travaux_reel_le
        const finReelle = order.fin_travaux_reelle_le
        const soldeLe = order.facturation_soldee_le

        if (emisLe && emisLe.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: emisLe,
              type: 'commande.emise',
              acteur: 'erp',
              ref,
              ...(recRef ? { id_reclamation: recRef } : {}),
              ...(order.contexte_intervention
                ? { contexte_intervention: order.contexte_intervention }
                : {}),
              ...(order.nom_prestataire ? { nom_prestataire: order.nom_prestataire } : {}),
              ...(order.montant_engage_ht_en_euros !== null
                ? { montant_engage_ht_en_euros: order.montant_engage_ht_en_euros }
                : {}),
              ...(order.prestations.length > 0 ? { prestations: order.prestations } : {}),
              ...order.qualification
            }
          })
        }
        if (debutReel && debutReel.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: debutReel,
              type: 'commande.demarree',
              acteur: 'erp',
              ref,
              ...(recRef ? { id_reclamation: recRef } : {})
            }
          })
        }
        if (finReelle && finReelle.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: finReelle,
              type: 'commande.terminee',
              acteur: 'erp',
              ref,
              ...(recRef ? { id_reclamation: recRef } : {}),
              ...(order.montant_facture_ht_en_euros !== null
                ? { montant_facture_ht_en_euros: order.montant_facture_ht_en_euros }
                : {}),
              ...(order.montant_facture_ttc_en_euros !== null
                ? { montant_facture_ttc_en_euros: order.montant_facture_ttc_en_euros }
                : {})
            }
          })
        }
        if (soldeLe && soldeLe.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: soldeLe,
              type: 'commande.soldee',
              acteur: 'erp',
              ref,
              ...(recRef ? { id_reclamation: recRef } : {}),
              ...(order.montant_facture_ht_en_euros !== null
                ? { montant_facture_ht_en_euros: order.montant_facture_ht_en_euros }
                : {}),
              ...(order.montant_facture_ttc_en_euros !== null
                ? { montant_facture_ttc_en_euros: order.montant_facture_ttc_en_euros }
                : {})
            }
          })
        }

        const isCompleted = Boolean(finReelle && finReelle.slice(0, 10) <= asOfDate)
        const isSettled = Boolean(soldeLe && soldeLe.slice(0, 10) <= asOfDate)
        if (!isCompleted && !isSettled && (!emisLe || emisLe.slice(0, 10) <= asOfDate)) {
          const finPrevue = order.fin_travaux_prevue_le
          const overdue = Boolean(finPrevue && finPrevue.slice(0, 10) < asOfDate)
          const debutPrevu = order.debut_travaux_prevu_le
          openWorkOrders.push({
            id_commande: ref,
            ...(recRef ? { id_reclamation: recRef } : {}),
            ...(order.contexte_intervention
              ? { contexte_intervention: order.contexte_intervention }
              : {}),
            ...(order.nom_prestataire ? { nom_prestataire: order.nom_prestataire } : {}),
            ...(order.montant_engage_ht_en_euros !== null
              ? { montant_engage_ht_en_euros: order.montant_engage_ht_en_euros }
              : {}),
            ...(order.montant_facture_ht_en_euros !== null
              ? { montant_facture_ht_en_euros: order.montant_facture_ht_en_euros }
              : {}),
            ...(order.montant_facture_ttc_en_euros !== null
              ? { montant_facture_ttc_en_euros: order.montant_facture_ttc_en_euros }
              : {}),
            ...(order.prestations.length > 0 ? { prestations: order.prestations } : {}),
            ...order.qualification,
            ...(emisLe ? { commande_emise_le: emisLe } : {}),
            ...(debutPrevu ? { debut_travaux_prevu_le: debutPrevu } : {}),
            ...(debutReel && debutReel.slice(0, 10) <= asOfDate
              ? { debut_travaux_reel_le: debutReel }
              : {}),
            ...(finPrevue ? { fin_travaux_prevue_le: finPrevue } : {}),
            ...(overdue ? { en_retard: true } : {})
          })
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step E — Réclamations (+ CARL)
    // -----------------------------------------------------------------------
    if (recCols.has('id_reclamation')) {
      const baseCols = selectExistingColumns(recCols, [
        'id_reclamation',
        'date_heure_creation',
        'date_heure_cloture',
        'canal_entree',
        'service_en_charge_hierarchie',
        'message_initial',
        ...(hasModelQuals ? [] : CARL_RECLAMATION_FIELDS)
      ])
      const selectSql = [
        ...baseCols.map((col) => `r.${quoteIdentifier(col)}`),
        ...(hasModelQuals ? ['q."output" AS "_carl_output"'] : [])
      ].join(', ')
      const carlJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."table_name" = \'reclamations\' AND q."item_id" = r."id_reclamation"'
        : ''

      const seenClaims = new Set<string>()
      const claimRows: SqlRow[] = []
      function addClaims(rows: SqlRow[]) {
        for (const r of rows) {
          const id = asText(r['id_reclamation'])
          if (!id || seenClaims.has(id)) continue
          seenClaims.add(id)
          claimRows.push(r)
        }
      }
      if (targetClaimRow) addClaims([targetClaimRow])
      if (leaseId && recCols.has('id_bail')) {
        addClaims(
          db
            .query<SqlRow, [string]>(
              `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_bail" = ?`
            )
            .all(leaseId)
        )
      }
      if (anchor.type === 'lot' && recCols.has('id_lot')) {
        addClaims(
          db
            .query<SqlRow, [string]>(
              `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      for (const row of claimRows) {
        const ref = asText(row['id_reclamation'])
        if (!ref) continue
        const createdAt = asText(row['date_heure_creation'])
        const closedAt = asText(row['date_heure_cloture'])

        if (createdAt && createdAt <= asOf) {
          allEvents.push({
            order: 0,
            event: {
              date: createdAt,
              type: 'reclamation.creee',
              acteur: 'erp',
              ref,
              ...pickErpFields(row, CLAIM_EVENT_FIELDS),
              ...parseQualificationOutput(row['_carl_output'])
            }
          })
        }
        if (closedAt && closedAt <= asOf) {
          allEvents.push({
            order: 0,
            event: {
              date: closedAt,
              type: 'reclamation.cloturee',
              acteur: 'erp',
              ref
            }
          })
        } else if (!createdAt || createdAt <= asOf) {
          openClaimsRaw.push(row)
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step F — Activites (17 public columns ONLY — ZERO PII, ZERO technique)
    // -----------------------------------------------------------------------
    const allowedList = allowedModules ? [...allowedModules] : null
    const canReadActivities =
      activitesCols.has('id_activite') && (allowedList === null || allowedList.length > 0)
    const activityRows: ActivityTimelineRow[] = []
    let activeCaseFileRow: ActivityTimelineRow | null = null

    if (canReadActivities) {
      const moduleFilter =
        allowedList !== null ? ` AND module IN (${allowedList.map(() => '?').join(', ')})` : ''
      const modParams = allowedList ?? []
      const seenAct = new Set<number>()
      function addAct(rows: ActivityTimelineRow[]) {
        for (const r of rows) {
          if (seenAct.has(r.id_activite)) continue
          seenAct.add(r.id_activite)
          activityRows.push(r)
        }
      }
      const colsSql = `id_activite, id_fil, module, type, id_dossier, id_bail, id_lot, id_reclamation, id_client,
                       date_heure, echeance_le, auteur, canal, statut, objet, contenu, details`

      // (a) Active dossier_impayes on idx_activites_dossier_impayes_actif (never truncated)
      const canReadImpayes = allowedList === null || allowedList.includes('impayes')
      if (leaseId && canReadImpayes) {
        activeCaseFileRow =
          db
            .query<ActivityTimelineRow, [string, string]>(
              `SELECT ${colsSql}
               FROM activites
               WHERE id_bail = ?
                 AND type = 'dossier_impayes'
                 AND statut IN ('brouillon', 'finalise')
                 AND date_heure <= ?
               LIMIT 1`
            )
            .get(leaseId, asOf) ?? null
      }

      // (b) Main anchor activity query (bounded at MAX_TIMELINE_EVENTS + 1)
      const limit = MAX_TIMELINE_EVENTS + 1
      let hitActivityCap = false
      if (leaseId) {
        const fetched = db
          .query<ActivityTimelineRow, Array<string | number>>(
            `SELECT ${colsSql}
             FROM activites
             WHERE id_bail = ?
               AND date_heure <= ?
               AND type != 'brouillon_ia'${moduleFilter}
             ORDER BY date_heure DESC, id_activite DESC
             LIMIT ?`
          )
          .all(leaseId, asOf, ...modParams, limit)
        if (fetched.length >= limit) hitActivityCap = true
        addAct(fetched)
      } else if (anchor.type === 'reclamation') {
        const canReadRec = allowedList === null || allowedList.includes('reclamations')
        if (canReadRec) {
          const fetched = db
            .query<ActivityTimelineRow, Array<string | number>>(
              `SELECT ${colsSql}
               FROM activites
               WHERE module = 'reclamations'
                 AND id_dossier = ?
                 AND date_heure <= ?
                 AND type != 'brouillon_ia'
               ORDER BY date_heure DESC, id_activite DESC
               LIMIT ?`
            )
            .all(anchor.id, asOf, limit)
          if (fetched.length >= limit) hitActivityCap = true
          addAct(fetched)
        }
      }
      if (anchor.type === 'lot') {
        const fetched = db
          .query<ActivityTimelineRow, Array<string | number>>(
            `SELECT ${colsSql}
             FROM activites
             WHERE id_lot = ?
               AND date_heure <= ?
               AND type != 'brouillon_ia'${moduleFilter}
             ORDER BY date_heure DESC, id_activite DESC
             LIMIT ?`
          )
          .all(anchor.id, asOf, ...modParams, limit)
        if (fetched.length >= limit) hitActivityCap = true
        addAct(fetched)
      }

      // (c) Open-task safety net only if the cap was hit
      if (hitActivityCap && leaseId) {
        addAct(
          db
            .query<ActivityTimelineRow, string[]>(
              `SELECT ${colsSql}
               FROM activites
               WHERE type = 'tache'
                 AND statut = 'ouvert'
                 AND id_bail = ?
                 AND date_heure <= ?${moduleFilter}`
            )
            .all(leaseId, asOf, ...modParams)
        )
      }
    }

    const {
      events: activityEvents,
      openTasks,
      openComms,
      caseTrackingByKey,
      moratoriumEndDate
    } = projectActivityRows({
      rows: activityRows,
      activeCaseFileRow,
      asOf,
      asOfDate,
      includeDesktopMeta
    })
    allEvents.push(...activityEvents)

    if (moratoriumEndDate && leaseId) {
      deadlines.push({
        date: moratoriumEndDate,
        type: 'date_fin_moratoire',
        ref: leaseId,
        ...(moratoriumEndDate.slice(0, 10) < asOfDate ? { en_retard: true } : {})
      })
    }

    // -----------------------------------------------------------------------
    // Step G — Finances (`ecritures_locataires`, only when includeLedger)
    // -----------------------------------------------------------------------
    let finances: TimelineFinances | null | undefined
    let relatedBalances: Map<string, number | null> | undefined
    let recentPaymentReject: { ref: string; date: string } | null = null
    let extraOmittedLedger = 0

    if (
      includeLedger &&
      leaseId &&
      ecrituresCols.has('id_bail') &&
      ecrituresCols.has('exigible_le')
    ) {
      const loyerHc = lotModel?.loyer_mensuel_hors_charges_en_euros ?? null
      const charges = lotModel?.charges_mensuelles_en_euros ?? 0
      const monthlyRentCc = loyerHc !== null ? loyerHc + charges : null
      finances = queryLeaseFinances(db, ecrituresCols, leaseId, asOfDate, monthlyRentCc)

      const relatedIds = relatedLeaseRows
        .map((r) => asText(r['id_bail']))
        .filter((v): v is string => Boolean(v))
      relatedBalances = queryRelatedBalances(db, relatedIds, asOfDate)

      if (ecrituresCols.has('categorie_ecriture')) {
        const selectCols = selectExistingColumns(ecrituresCols, [
          'id_ecriture',
          'exigible_le',
          'categorie_ecriture',
          'variation_dette_ttc_en_euros',
          ...LEDGER_EVENT_FIELDS
        ])
        const catPlaceholders = LEDGER_JOURNAL_CATEGORIES.map(() => '?').join(', ')
        const ledgerLimit = MAX_TIMELINE_EVENTS + 1
        const ledgerRows = db
          .query<SqlRow, Array<string | number>>(
            `SELECT ${selectCols.map(quoteIdentifier).join(', ')}
             FROM "ecritures_locataires"
             WHERE "id_bail" = ?
               AND "exigible_le" >= '0'
               AND "exigible_le" <= ?
               AND "categorie_ecriture" IN (${catPlaceholders})
             ORDER BY "exigible_le" DESC
             LIMIT ?`
          )
          .all(leaseId, asOfDate, ...LEDGER_JOURNAL_CATEGORIES, ledgerLimit)

        if (ledgerRows.length > MAX_TIMELINE_EVENTS) {
          extraOmittedLedger = ledgerRows.length - MAX_TIMELINE_EVENTS
        }
        const recentRejectCutoff = addDays(asOfDate, -RECENT_REJECT_DAYS)
        for (const row of ledgerRows.slice(0, MAX_TIMELINE_EVENTS)) {
          const cat = asText(row['categorie_ecriture'])
          const date = asText(row['exigible_le'])
          const type = cat ? LEDGER_CATEGORY_EVENT_TYPES[cat] : undefined
          if (!type || !date) continue
          const ref = asText(row['id_ecriture']) ?? leaseId
          const variation = asNumber(row['variation_dette_ttc_en_euros'])
          if (
            cat === 'rejet_paiement' &&
            date.slice(0, 10) >= recentRejectCutoff &&
            (!recentPaymentReject || date > recentPaymentReject.date)
          ) {
            recentPaymentReject = { ref, date }
          }
          allEvents.push({
            order: 0,
            event: {
              date,
              type,
              acteur: 'erp',
              ref,
              ...(variation !== undefined ? { variation_dette_ttc_en_euros: variation } : {}),
              ...pickErpFields(row, LEDGER_EVENT_FIELDS)
            }
          })
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step H — Assemble Layer 2 (`bail`, `autres_baux`, `en_cours`)
    // -----------------------------------------------------------------------
    let bail: TimelineLease | undefined
    if (leaseRow && leaseId && leaseStatusValue) {
      const suivi: Record<string, TimelineCaseTracking> = {}
      const leaseModules: ActivityModule[] = ['impayes', 'relocation', 'assurances', 'bail']
      for (const mod of leaseModules) {
        if (allowedModules && !allowedModules.has(mod)) continue
        const entry = caseTrackingByKey.get(`${mod}\0${leaseId}`)
        if (entry && Object.keys(entry).length > 0) suivi[mod] = entry
      }

      const idClient = asText(leaseRow['id_client'])
      const idLotPrincipal = asText(leaseRow['id_lot_principal'])
      const idCandidature = asText(leaseRow['id_candidature'])
      const typeTitulaire = asText(leaseRow['type_titulaire'])
      const debut = asText(leaseRow['debut_bail_le'])
      const assurance = asText(leaseRow['echeance_assurance_habitation_le'])
      const conge = asText(leaseRow['conge_recu_le'])
      const finJuridique = asText(leaseRow['fin_juridique_bail_le'])
      const liberation = asText(leaseRow['liberation_physique_le'])
      const motifFin = asText(leaseRow['motif_fin_bail'])

      bail = {
        id_bail: leaseId,
        ...(idClient ? { id_client: idClient } : {}),
        ...(idLotPrincipal ? { id_lot_principal: idLotPrincipal } : {}),
        ...(idCandidature ? { id_candidature: idCandidature } : {}),
        ...(typeTitulaire ? { type_titulaire: typeTitulaire } : {}),
        statut: leaseStatusValue,
        ...(debut ? { debut_bail_le: debut } : {}),
        ...(assurance ? { echeance_assurance_habitation_le: assurance } : {}),
        ...(conge ? { conge_recu_le: conge } : {}),
        ...(finJuridique ? { fin_juridique_bail_le: finJuridique } : {}),
        ...(liberation ? { liberation_physique_le: liberation } : {}),
        ...(motifFin ? { motif_fin_bail: motifFin } : {}),
        ...(includeLedger && finances !== undefined ? { finances } : {}),
        ...(Object.keys(suivi).length > 0 ? { suivi } : {})
      }
    }

    const otherLeases: RelatedLease[] = relatedLeaseRows
      .map((row): RelatedLease | null => {
        const id = asText(row['id_bail'])
        if (!id) return null
        const debut = asText(row['debut_bail_le'])
        const conge = asText(row['conge_recu_le'])
        const finJuridique = asText(row['fin_juridique_bail_le'])
        const liberation = asText(row['liberation_physique_le'])
        const idLot = asText(row['id_lot_principal'])
        const motifFin = asText(row['motif_fin_bail'])
        const statut = computeLeaseStatus(
          {
            debut_bail_le: debut,
            conge_recu_le: conge,
            fin_juridique_bail_le: finJuridique,
            liberation_physique_le: liberation
          },
          asOfDate,
          occupantLeases.has(id)
        )
        return {
          id_bail: id,
          ...(idLot ? { id_lot_principal: idLot } : {}),
          statut,
          ...(debut ? { debut_bail_le: debut } : {}),
          ...(finJuridique ? { fin_juridique_bail_le: finJuridique } : {}),
          ...(liberation ? { liberation_physique_le: liberation } : {}),
          ...(motifFin ? { motif_fin_bail: motifFin } : {}),
          ...(includeLedger && relatedBalances
            ? { solde_exigible_en_euros: relatedBalances.get(id) ?? null }
            : {})
        }
      })
      .filter((r): r is RelatedLease => r !== null)
      .toSorted(
        (a, b) =>
          asciiCompare(b.debut_bail_le ?? '', a.debut_bail_le ?? '') ||
          asciiCompare(a.id_bail, b.id_bail)
      )

    const canReadRecSuivi = !allowedModules || allowedModules.has('reclamations')
    const openClaims: TimelineOpenClaim[] = openClaimsRaw
      .toSorted((a, b) => {
        if (anchor.type === 'reclamation') {
          const aIsTarget = asText(a['id_reclamation']) === anchor.id ? 0 : 1
          const bIsTarget = asText(b['id_reclamation']) === anchor.id ? 0 : 1
          if (aIsTarget !== bIsTarget) return aIsTarget - bIsTarget
        }
        return (
          asciiCompare(
            asText(a['date_heure_creation']) ?? '',
            asText(b['date_heure_creation']) ?? ''
          ) || asciiCompare(asText(a['id_reclamation']) ?? '', asText(b['id_reclamation']) ?? '')
        )
      })
      .map((row) => {
        const id = asText(row['id_reclamation'])!
        const createdAt = asText(row['date_heure_creation']) ?? ''
        const linkedWork = workOrderIdsByClaim.get(id)
        const tracking = canReadRecSuivi ? caseTrackingByKey.get(`reclamations\0${id}`) : undefined
        const claimSuivi = tracking
          ? {
              ...(tracking.etape ? { etape: tracking.etape } : {}),
              ...(tracking.referents ? { referents: tracking.referents } : {}),
              ...(tracking.etiquettes ? { etiquettes: tracking.etiquettes } : {})
            }
          : undefined
        return {
          id_reclamation: id,
          date_heure_creation: createdAt,
          ...pickErpFields(row, CLAIM_EVENT_FIELDS),
          ...parseQualificationOutput(row['_carl_output']),
          ...(linkedWork && linkedWork.length > 0
            ? { commandes_liees: [...linkedWork].toSorted(asciiCompare) }
            : {}),
          ...(claimSuivi && Object.keys(claimSuivi).length > 0 ? { suivi: claimSuivi } : {})
        }
      })

    openWorkOrders.sort(
      (a, b) =>
        asciiCompare(
          a.fin_travaux_prevue_le ?? '9999-12-31',
          b.fin_travaux_prevue_le ?? '9999-12-31'
        ) || asciiCompare(a.id_commande, b.id_commande)
    )
    deadlines.sort(
      (a, b) =>
        asciiCompare(a.date, b.date) || asciiCompare(a.type, b.type) || asciiCompare(a.ref, b.ref)
    )

    // -----------------------------------------------------------------------
    // Step I — Layer 1 deterministic `alertes[]` (zero extra SQL)
    // -----------------------------------------------------------------------
    const alertes: TimelineAlert[] = []

    if (bail && leaseStatusValue === 'occupant_sans_droit_ni_titre') {
      alertes.push({
        code: 'occupant_sans_droit_ni_titre',
        ref: bail.id_bail,
        ...(bail.fin_juridique_bail_le ? { depuis_le: bail.fin_juridique_bail_le } : {})
      })
    }
    if (
      bail?.echeance_assurance_habitation_le &&
      (leaseStatusValue === 'actif' || leaseStatusValue === 'en_preavis')
    ) {
      const insDate = bail.echeance_assurance_habitation_le.slice(0, 10)
      if (insDate < asOfDate) {
        alertes.push({
          code: 'assurance_expiree',
          ref: bail.id_bail,
          depuis_le: bail.echeance_assurance_habitation_le
        })
      } else if (
        leaseStatusValue === 'actif' &&
        insDate <= addDays(asOfDate, INSURANCE_ALERT_DAYS)
      ) {
        alertes.push({
          code: 'assurance_a_renouveler',
          ref: bail.id_bail,
          echeance_le: bail.echeance_assurance_habitation_le
        })
      }
    }
    for (const claim of openClaims) {
      if (claim.integrite === 'menacee' || claim.integrite === 'atteinte') {
        alertes.push({
          code: 'integrite_menacee',
          ref: claim.id_reclamation,
          depuis_le: claim.date_heure_creation
        })
      }
    }
    for (const dl of deadlines) {
      if (dl.en_retard && dl.type !== 'echeance_assurance_habitation_le') {
        alertes.push({
          code: 'jalon_depasse',
          ref: dl.ref,
          depuis_le: dl.date,
          detail: dl.type
        })
      }
    }
    for (const wo of openWorkOrders) {
      if (wo.en_retard && wo.fin_travaux_prevue_le) {
        alertes.push({
          code: 'commande_en_retard',
          ref: wo.id_commande,
          depuis_le: wo.fin_travaux_prevue_le
        })
      }
    }
    for (const task of openTasks) {
      if (task.en_retard && task.echeance_le) {
        alertes.push({
          code: 'tache_en_retard',
          ref: task.ref,
          depuis_le: task.echeance_le
        })
      }
    }
    for (const comm of openComms) {
      if (comm.etat === 'echoue_non_resolu') {
        alertes.push({
          code: 'communication_echouee',
          ref: comm.ref,
          depuis_le: comm.date,
          detail: comm.canal
        })
      } else if (comm.etat === 'entrant_sans_reponse') {
        alertes.push({
          code: 'message_locataire_sans_reponse',
          ref: comm.ref,
          depuis_le: comm.date,
          detail: comm.canal
        })
      }
    }
    if (bail && finances && finances.evolution_mensuelle.length === 6) {
      const evo = finances.evolution_mensuelle
      const m4 = evo[4]!
      const m5 = evo[5]!
      if (m4.dont_apl_en_euros === 0 && m5.dont_apl_en_euros === 0) {
        let lastAplIndex = -1
        for (let i = 0; i <= 3; i += 1) {
          if ((evo[i]!.dont_apl_en_euros ?? 0) < 0) lastAplIndex = i
        }
        if (lastAplIndex >= 0) {
          alertes.push({
            code: 'apl_non_percue_recemment',
            ref: bail.id_bail,
            depuis_le: `${evo[lastAplIndex + 1]!.mois}-01`
          })
        }
      }
    }
    if (recentPaymentReject) {
      alertes.push({
        code: 'rejet_paiement_recent',
        ref: recentPaymentReject.ref,
        depuis_le: recentPaymentReject.date
      })
    }
    if (
      bail &&
      moratoriumEndDate &&
      moratoriumEndDate.slice(0, 10) <= addDays(asOfDate, MORATORIUM_ALERT_DAYS)
    ) {
      alertes.push({
        code: 'moratoire_bdf_proche_ou_echu',
        ref: bail.id_bail,
        echeance_le: moratoriumEndDate
      })
    }

    // -----------------------------------------------------------------------
    // Step J — Sort, `?depuis=` filter & cap `evenements[]` at 2 000
    // -----------------------------------------------------------------------
    allEvents.sort(compareRankedEvents)
    let omitted = extraOmittedLedger
    let filtered = allEvents
    if (since) {
      const before = filtered.length
      filtered = filtered.filter((entry) => entry.event.date.slice(0, 10) >= since)
      omitted += before - filtered.length
    }
    if (filtered.length > MAX_TIMELINE_EVENTS) {
      omitted += filtered.length - MAX_TIMELINE_EVENTS
      filtered = filtered.slice(-MAX_TIMELINE_EVENTS)
    }

    const evenements = filtered.map((entry) => entry.event)
    const couverture =
      since || omitted > 0
        ? {
            depuis: evenements[0]?.date ?? since ?? asOfDate,
            evenements_omis: omitted
          }
        : undefined

    return {
      a_la_date: asOf,
      cible: anchor,
      ...(erpDataAsOf ? { donnees_erp_au: erpDataAsOf } : {}),
      ...(missingTables ? { tables_absentes: missingTables } : {}),
      ...(couverture ? { couverture } : {}),
      ...(alertes.length > 0 ? { alertes } : {}),
      ...(lotModel ? { lot: lotModel } : {}),
      ...(bail ? { bail } : {}),
      ...(otherLeases.length > 0 ? { autres_baux: otherLeases } : {}),
      en_cours: {
        echeances: deadlines,
        communications: openComms,
        reclamations: openClaims,
        commandes_travaux: openWorkOrders,
        taches: openTasks,
        ...(openApplications.length > 0 ? { candidatures: openApplications } : {})
      },
      evenements
    }
  } finally {
    if (startedTx && db.inTransaction) db.run('ROLLBACK')
  }
}
