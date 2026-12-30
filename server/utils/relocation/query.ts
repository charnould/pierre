import type { Database } from 'bun:sqlite'

import { firstListLine } from '../../../shared/core-data'
import {
  classifyRotationStatus,
  compareRelocationRotations,
  computeRelocationFacets,
  computeRelocationIndicators,
  computeRelocationMilestones,
  isInCurrentRotation,
  RELOCATION_DATE_COLUMNS,
  type RelocationApplication,
  type RelocationConfig,
  type RelocationDateColumn,
  type RelocationIncomingLease,
  type RelocationOutgoingLease,
  type RelocationResponse,
  type RelocationRotation,
  type RelocationWorkOrder,
  resolveRelocationDate,
  rotationIdFor,
  sortApplications,
  sortWorkOrders
} from '../../../shared/relocation'
import { readDatastore } from '../datastore-db'
import { existingTables } from '../datastore-schema'
import { relocationConfig, timezone } from '../setup-store'
import { asNumber, asText } from '../sql-helpers'
import { aggregateWorkOrders } from '../work-orders'
import { currentCivilDate } from './change-policy'
import {
  queryChunked,
  queryFutureLeases,
  queryLastOutgoingLeases,
  queryPreavisLots,
  queryVacantLots,
  quoteId,
  type RelocationFullLeaseRow,
  type RelocationSqlRow,
  tableColumns
} from './sql'

type SqlRow = RelocationSqlRow

function asBool(value: unknown): boolean | null {
  if (value == null) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === '1' || lower === 'true' || lower === 'oui') return true
    if (lower === '0' || lower === 'false' || lower === 'non') return false
  }
  return null
}

const PATRIMOINE_CANONICAL_COLUMNS = [
  'id_lot',
  'id_bail_occupant',
  'statut_patrimonial',
  'nature_du_lot',
  'code_commune_insee',
  'batiment',
  'residence',
  'entree',
  'numero_etage',
  'adresse_voie',
  'gestion_hierarchie',
  'nombre_de_pieces',
  'surface_en_m2',
  'mode_financement',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'classe_dpe',
  'dpe_realise_le',
  'annee_construction',
  'est_en_qpv',
  'est_avec_ascenseur',
  'accessibilite',
  'id_rpls'
] as const

const CANDIDATURES_COLUMNS = [
  'id_candidature',
  'id_lot',
  'noms_candidats',
  'emails_candidats',
  'telephones_candidats',
  'contingent_reservataire',
  'proposition_emise_le',
  'proposition_expire_le',
  'visite_logement_prevue_le',
  'visite_logement_realisee_le',
  'acceptation_candidat_le',
  'refus_candidat_le',
  'inscription_caleol_le',
  'seance_caleol_prevue_le',
  'seance_caleol_tenue_le',
  'decision_caleol',
  'rang_caleol'
] as const

const PRESTATIONS_TRAVAUX_COLUMNS = [
  'id_prestation',
  'id_commande',
  'id_lot',
  'id_bail',
  'nom_prestataire',
  'libelle_prestation',
  'montant_engage_ht_en_euros',
  'montant_facture_ht_en_euros',
  'commande_emise_le',
  'debut_travaux_prevu_le',
  'fin_travaux_prevue_le',
  'debut_travaux_reel_le',
  'fin_travaux_reelle_le',
  'facturation_soldee_le'
] as const

const RELOCATION_CHANGE_OBJECTS = [
  'etape',
  'referents',
  'etiquettes',
  'disponibilite_du_logement_le',
  ...RELOCATION_DATE_COLUMNS
] as const

type DossierActivityState = {
  etape: string | null
  referents: string[]
  etiquettes: string[]
  disponibilite_manuelle_le: string | null
  pierreDates: Partial<Record<RelocationDateColumn, string | null>>
  derniere_activite: string | null
}

function emptyActivityState(): DossierActivityState {
  return {
    etape: null,
    referents: [],
    etiquettes: [],
    disponibilite_manuelle_le: null,
    pierreDates: {},
    derniere_activite: null
  }
}

function parseStringList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : []
}

export type RelocationQueryOptions = {
  db?: Database
  today?: string
  config?: RelocationConfig
}

let relocationCache: { key: string; response: RelocationResponse } | null = null

export function listRelocationRotations(options: RelocationQueryOptions = {}): RelocationResponse {
  const today = options.today ?? currentCivilDate(timezone())
  const useCache = !options.db && !options.config
  const opened = options.db ? { db: options.db, version: '' } : readDatastore()
  const db = opened.db
  const cacheKey = useCache ? `${opened.version}|${today}` : ''
  if (useCache && relocationCache?.key === cacheKey) {
    return relocationCache.response
  }
  const config = options.config ?? relocationConfig()

  const tables = existingTables(db)
  const missingTables: Array<'patrimoine' | 'baux'> = []
  if (!tables.has('patrimoine')) missingTables.push('patrimoine')
  if (!tables.has('baux')) missingTables.push('baux')
  if (missingTables.length > 0) {
    return { today, missingTables, rotations: [] }
  }

  const patCols = tableColumns(db, 'patrimoine')
  const bauxCols = tableColumns(db, 'baux')
  if (
    !patCols.has('id_lot') ||
    !patCols.has('statut_patrimonial') ||
    !bauxCols.has('id_bail') ||
    !bauxCols.has('id_lot_principal') ||
    !bauxCols.has('debut_bail_le')
  ) {
    return { today, missingTables: [], rotations: [] }
  }

  const communesCols = tables.has('communes') ? tableColumns(db, 'communes') : new Set<string>()
  const hasCommunesJoin =
    patCols.has('code_commune_insee') &&
    communesCols.has('code_commune_insee') &&
    communesCols.has('nom_commune')

  const extraCols = [...patCols].filter((col) => col.startsWith('extra_')).toSorted()
  const patSelect = [
    ...PATRIMOINE_CANONICAL_COLUMNS.filter((col) => patCols.has(col)).map(
      (col) => `p.${quoteId(col)}`
    ),
    ...extraCols.map((col) => `p.${quoteId(col)}`),
    ...(hasCommunesJoin ? ['c."nom_commune" AS "nom_commune"'] : [])
  ]
  const communesJoin = hasCommunesJoin
    ? 'LEFT JOIN "communes" c ON c."code_commune_insee" = p."code_commune_insee"'
    : ''

  // 1. Lots vacants (`en_exploitation` & `id_bail_occupant IS NULL`) + dernier bail sortant
  const vacantRows = queryVacantLots(db, patCols, patSelect, communesJoin)
  const vacantEntries: Array<{ id_lot: string; lotRow: SqlRow }> = []
  for (const lotRow of vacantRows) {
    const idLot = asText(lotRow['id_lot'])
    if (idLot) vacantEntries.push({ id_lot: idLot, lotRow })
  }
  const vacantOutgoingByLot = queryLastOutgoingLeases(
    db,
    vacantEntries.map((entry) => entry.id_lot),
    today,
    bauxCols
  )

  // 2. Lots occupés en préavis (`en_exploitation`, `fin_juridique_bail_le >= :today`)
  const preavisEntries = queryPreavisLots(db, today, patCols, bauxCols, patSelect, communesJoin)

  const lotIds = [
    ...vacantEntries.map((entry) => entry.id_lot),
    ...preavisEntries.map((entry) => entry.b_out.id_lot_principal)
  ]
  if (lotIds.length === 0) {
    return { today, missingTables: [], rotations: [] }
  }

  // 3. Bail futur le plus proche (`debut_bail_le > :today`) rattaché aux vacants et préavis
  const futureByLot = queryFutureLeases(db, lotIds, today, bauxCols)

  type DetectedLot = {
    lotRow: SqlRow
    id_lot: string
    id_dossier: string
    occupantLeaseId: string | null
    b_out: RelocationFullLeaseRow | null
    b_in: RelocationFullLeaseRow | null
  }

  const detected: DetectedLot[] = []
  for (const { id_lot: unitId, lotRow } of vacantEntries) {
    const outgoingLease = vacantOutgoingByLot.get(unitId) ?? null
    const incomingLease = futureByLot.get(unitId) ?? null
    detected.push({
      lotRow,
      id_lot: unitId,
      id_dossier: rotationIdFor(unitId, outgoingLease?.id_bail ?? null),
      occupantLeaseId: null,
      b_out: outgoingLease,
      b_in: incomingLease
    })
  }
  for (const { lotRow, b_out: outgoingLease } of preavisEntries) {
    const unitId = outgoingLease.id_lot_principal
    const incomingLease = futureByLot.get(unitId) ?? null
    detected.push({
      lotRow,
      id_lot: unitId,
      id_dossier: rotationIdFor(unitId, outgoingLease.id_bail),
      occupantLeaseId: outgoingLease.id_bail,
      b_out: outgoingLease,
      b_in: incomingLease
    })
  }

  const dossierIds = detected.map((d) => d.id_dossier)

  // Optional table: candidatures
  const appsByLot = new Map<string, RelocationApplication[]>()
  if (tables.has('candidatures')) {
    const candCols = tableColumns(db, 'candidatures')
    if (
      candCols.has('id_candidature') &&
      candCols.has('id_lot') &&
      candCols.has('proposition_emise_le')
    ) {
      const selectSql = CANDIDATURES_COLUMNS.filter((c) => candCols.has(c))
        .map(quoteId)
        .join(', ')
      const rows = queryChunked(lotIds, (chunk) =>
        db
          .query<SqlRow, string[]>(
            `SELECT ${selectSql} FROM "candidatures" WHERE "id_lot" IN (${chunk.map(() => '?').join(', ')})`
          )
          .all(...chunk)
      )
      for (const row of rows) {
        const idLot = asText(row['id_lot'])
        const idCand = asText(row['id_candidature'])
        const propEmise = asText(row['proposition_emise_le'])
        if (!idLot || !idCand || !propEmise) continue
        const app: RelocationApplication = {
          id_candidature: idCand,
          noms_candidats: asText(row['noms_candidats']),
          emails_candidats: asText(row['emails_candidats']),
          telephones_candidats: asText(row['telephones_candidats']),
          contingent_reservataire: asText(row['contingent_reservataire']),
          proposition_emise_le: propEmise,
          proposition_expire_le: asText(row['proposition_expire_le']),
          visite_logement_prevue_le: asText(row['visite_logement_prevue_le']),
          visite_logement_realisee_le: asText(row['visite_logement_realisee_le']),
          acceptation_candidat_le: asText(row['acceptation_candidat_le']),
          refus_candidat_le: asText(row['refus_candidat_le']),
          inscription_caleol_le: asText(row['inscription_caleol_le']),
          seance_caleol_prevue_le: asText(row['seance_caleol_prevue_le']),
          seance_caleol_tenue_le: asText(row['seance_caleol_tenue_le']),
          decision_caleol: asText(row['decision_caleol']),
          rang_caleol: asNumber(row['rang_caleol'])
        }
        const list = appsByLot.get(idLot)
        if (list) list.push(app)
        else appsByLot.set(idLot, [app])
      }
    }
  }

  // Optional table: prestations_travaux (contexte_intervention = 'relocation') + CARL qualifications
  const hasModelQuals = tables.has('model_qualifications')
  const workByLot = new Map<string, Array<{ work: RelocationWorkOrder; id_bail: string | null }>>()
  if (tables.has('prestations_travaux')) {
    const workCols = tableColumns(db, 'prestations_travaux')
    if (
      workCols.has('id_prestation') &&
      workCols.has('id_commande') &&
      workCols.has('id_lot') &&
      workCols.has('contexte_intervention') &&
      workCols.has('commande_emise_le')
    ) {
      const selectSql = [
        ...PRESTATIONS_TRAVAUX_COLUMNS.filter((c) => workCols.has(c)).map((c) => `p.${quoteId(c)}`),
        ...(hasModelQuals ? ['q.output AS "_carl_output"'] : [])
      ].join(', ')
      const carlJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."table_name" = \'prestations_travaux\' AND q."item_id" = p."id_prestation"'
        : ''
      const rows = queryChunked(lotIds, (chunk) =>
        db
          .query<SqlRow, string[]>(
            `SELECT ${selectSql}
             FROM "prestations_travaux" p
             ${carlJoin}
             WHERE p."contexte_intervention" = 'relocation'
               AND p."id_lot" IN (${chunk.map(() => '?').join(', ')})`
          )
          .all(...chunk)
      )
      const rowsByLot = new Map<string, SqlRow[]>()
      for (const row of rows) {
        const idLot = asText(row['id_lot'])
        if (!idLot) continue
        const list = rowsByLot.get(idLot)
        if (list) list.push(row)
        else rowsByLot.set(idLot, [row])
      }
      for (const [idLot, lotRows] of rowsByLot) {
        const entries: Array<{ work: RelocationWorkOrder; id_bail: string | null }> = []
        for (const agg of aggregateWorkOrders(lotRows)) {
          if (!agg.commande_emise_le) continue
          entries.push({
            id_bail: agg.id_bail,
            work: {
              id_commande: agg.id_commande,
              nom_prestataire: agg.nom_prestataire,
              prestations: agg.prestations,
              montant_engage_ht_en_euros: agg.montant_engage_ht_en_euros,
              montant_facture_ht_en_euros: agg.montant_facture_ht_en_euros,
              commande_emise_le: agg.commande_emise_le,
              debut_travaux_prevu_le: agg.debut_travaux_prevu_le,
              fin_travaux_prevue_le: agg.fin_travaux_prevue_le,
              debut_travaux_reel_le: agg.debut_travaux_reel_le,
              fin_travaux_reelle_le: agg.fin_travaux_reelle_le,
              facturation_soldee_le: agg.facturation_soldee_le,
              ...agg.qualification
            }
          })
        }
        if (entries.length > 0) workByLot.set(idLot, entries)
      }
    }
  }

  // Optional table: activites (strictly scoped by module = 'relocation' & id_dossier)
  const activityStates = new Map<string, DossierActivityState>()
  if (tables.has('activites')) {
    const objectPlaceholders = RELOCATION_CHANGE_OBJECTS.map(() => '?').join(', ')
    const changeRows = queryChunked(dossierIds, (chunk) =>
      db
        .query<
          {
            id_dossier: string
            objet: string
            details: string | null
            date_heure: string
          },
          string[]
        >(
          `SELECT id_dossier, objet, details, date_heure
           FROM (
             SELECT
               id_dossier,
               objet,
               details,
               date_heure,
               ROW_NUMBER() OVER (
                 PARTITION BY id_dossier, objet
                 ORDER BY date_heure DESC, id_activite DESC
               ) AS rn
             FROM activites
             WHERE module = 'relocation'
               AND type = 'changement'
               AND id_dossier IN (${chunk.map(() => '?').join(', ')})
               AND objet IN (${objectPlaceholders})
           )
           WHERE rn = 1`
        )
        .all(...chunk, ...RELOCATION_CHANGE_OBJECTS)
    )

    for (const row of changeRows) {
      let state = activityStates.get(row.id_dossier)
      if (!state) {
        state = emptyActivityState()
        activityStates.set(row.id_dossier, state)
      }
      if (!row.details) continue
      let apres: unknown
      try {
        const parsed = JSON.parse(row.details) as { apres?: unknown }
        apres = parsed?.apres ?? null
      } catch {
        continue
      }
      if (row.objet === 'etape') {
        state.etape = asText(apres)
      } else if (row.objet === 'referents') {
        state.referents = parseStringList(apres)
      } else if (row.objet === 'etiquettes') {
        state.etiquettes = parseStringList(apres)
      } else if (row.objet === 'disponibilite_du_logement_le') {
        state.disponibilite_manuelle_le = asText(apres)
      } else {
        state.pierreDates[row.objet as RelocationDateColumn] = asText(apres)
      }
    }

    const lastActivityRows = queryChunked(dossierIds, (chunk) =>
      db
        .query<{ id_dossier: string; last_at: string | null }, string[]>(
          `SELECT id_dossier, MAX(date_heure) AS last_at
           FROM activites
           WHERE module = 'relocation'
             AND type != 'brouillon_ia'
             AND id_dossier IN (${chunk.map(() => '?').join(', ')})
           GROUP BY id_dossier`
        )
        .all(...chunk)
    )
    for (const row of lastActivityRows) {
      let state = activityStates.get(row.id_dossier)
      if (!state) {
        state = emptyActivityState()
        activityStates.set(row.id_dossier, state)
      }
      state.derniere_activite = row.last_at
    }
  }

  // Assemble rotations
  const rotations: RelocationRotation[] = []

  for (const item of detected) {
    const {
      lotRow,
      id_lot: lotId,
      id_dossier: caseId,
      occupantLeaseId,
      b_out: outgoingRow,
      b_in: incomingRow
    } = item
    const act = activityStates.get(caseId) ?? emptyActivityState()

    const outgoingLease: RelocationOutgoingLease | null = outgoingRow
      ? {
          id_bail: outgoingRow.id_bail,
          id_client: outgoingRow.id_client ?? '',
          noms_titulaires: outgoingRow.noms_titulaires ?? null,
          emails_titulaires: outgoingRow.emails_titulaires ?? null,
          telephones_titulaires: outgoingRow.telephones_titulaires ?? null,
          fin_juridique_bail_le: outgoingRow.fin_juridique_bail_le ?? null,
          liberation_physique_le: outgoingRow.liberation_physique_le ?? null
        }
      : null

    const incomingLease: RelocationIncomingLease | null = incomingRow
      ? {
          id_bail: incomingRow.id_bail,
          id_client: incomingRow.id_client ?? '',
          id_candidature: incomingRow.id_candidature ?? null,
          noms_titulaires: incomingRow.noms_titulaires ?? null,
          emails_titulaires: incomingRow.emails_titulaires ?? null,
          telephones_titulaires: incomingRow.telephones_titulaires ?? null,
          debut_bail_le: incomingRow.debut_bail_le
        }
      : null

    const rawApps = appsByLot.get(lotId) ?? []
    const matchedApps = rawApps.filter(
      (c) =>
        (incomingRow != null &&
          incomingRow.id_candidature != null &&
          incomingRow.id_candidature === c.id_candidature) ||
        isInCurrentRotation(c.proposition_emise_le, outgoingRow, incomingRow)
    )
    const candidatures = sortApplications(matchedApps, today, incomingRow?.id_candidature ?? null)

    const rawWork = workByLot.get(lotId) ?? []
    const matchedWork = rawWork
      .filter(
        (entry) =>
          (outgoingRow != null && entry.id_bail === outgoingRow.id_bail) ||
          (entry.id_bail == null &&
            isInCurrentRotation(entry.work.commande_emise_le, outgoingRow, incomingRow))
      )
      .map((entry) => entry.work)
    const travaux = sortWorkOrders(matchedWork)

    const resolvedDates: Record<RelocationDateColumn, string | null> = {
      pre_etat_des_lieux_sortie_prevu_le: resolveRelocationDate(
        'pre_etat_des_lieux_sortie_prevu_le',
        config,
        outgoingRow?.pre_etat_des_lieux_sortie_prevu_le ?? null,
        act.pierreDates.pre_etat_des_lieux_sortie_prevu_le ?? null
      ),
      pre_etat_des_lieux_sortie_realise_le: resolveRelocationDate(
        'pre_etat_des_lieux_sortie_realise_le',
        config,
        outgoingRow?.pre_etat_des_lieux_sortie_realise_le ?? null,
        act.pierreDates.pre_etat_des_lieux_sortie_realise_le ?? null
      ),
      etat_des_lieux_sortie_prevu_le: resolveRelocationDate(
        'etat_des_lieux_sortie_prevu_le',
        config,
        outgoingRow?.etat_des_lieux_sortie_prevu_le ?? null,
        act.pierreDates.etat_des_lieux_sortie_prevu_le ?? null
      ),
      etat_des_lieux_sortie_realise_le: resolveRelocationDate(
        'etat_des_lieux_sortie_realise_le',
        config,
        outgoingRow?.etat_des_lieux_sortie_realise_le ?? null,
        act.pierreDates.etat_des_lieux_sortie_realise_le ?? null
      ),
      signature_bail_le: resolveRelocationDate(
        'signature_bail_le',
        config,
        incomingRow?.signature_bail_le ?? null,
        act.pierreDates.signature_bail_le ?? null
      ),
      etat_des_lieux_entree_prevu_le: resolveRelocationDate(
        'etat_des_lieux_entree_prevu_le',
        config,
        incomingRow?.etat_des_lieux_entree_prevu_le ?? null,
        act.pierreDates.etat_des_lieux_entree_prevu_le ?? null
      ),
      etat_des_lieux_entree_realise_le: resolveRelocationDate(
        'etat_des_lieux_entree_realise_le',
        config,
        incomingRow?.etat_des_lieux_entree_realise_le ?? null,
        act.pierreDates.etat_des_lieux_entree_realise_le ?? null
      )
    }

    const jalons = computeRelocationMilestones({
      resolvedDates,
      candidatures,
      b_in: incomingLease,
      today
    })

    const loyerHc = asNumber(lotRow['loyer_mensuel_hors_charges_en_euros'])
    const charges = asNumber(lotRow['charges_mensuelles_en_euros'])
    const surface = asNumber(lotRow['surface_en_m2'])

    const indicators = computeRelocationIndicators({
      today,
      b_out: outgoingLease,
      b_in: incomingLease,
      loyer_mensuel_hors_charges_en_euros: loyerHc,
      charges_mensuelles_en_euros: charges,
      surface_en_m2: surface,
      travaux,
      disponibilite_manuelle_le: act.disponibilite_manuelle_le
    })

    const facettes = computeRelocationFacets({
      candidatures,
      travaux,
      jalons,
      disponibilite_du_logement_le: indicators.disponibilite_du_logement_le,
      disponibilite_manuelle_le: act.disponibilite_manuelle_le,
      jours_conflit_entree: indicators.jours_conflit_entree,
      today,
      incomingLeaseCandidatureId: incomingRow?.id_candidature ?? null
    })

    const statut = classifyRotationStatus({
      hasIncomingLease: incomingRow != null,
      hasOccupantLease: occupantLeaseId != null
    })

    const extras: Record<`extra_${string}`, unknown> = {}
    for (const col of extraCols) {
      extras[col as `extra_${string}`] = lotRow[col] ?? null
    }

    const rotation: RelocationRotation = {
      id_dossier: caseId,
      id_lot: lotId,
      id_bail_occupant: occupantLeaseId,
      statut_patrimonial: asText(lotRow['statut_patrimonial']),
      statut,
      etape: act.etape,
      derniere_activite: act.derniere_activite,
      referents: act.referents,
      etiquettes: act.etiquettes,
      code_commune_insee: asText(lotRow['code_commune_insee']),
      nom_commune: asText(lotRow['nom_commune']),
      batiment: asText(lotRow['batiment']),
      residence: asText(lotRow['residence']),
      entree: asText(lotRow['entree']),
      numero_etage: asNumber(lotRow['numero_etage']),
      adresse_voie: asText(lotRow['adresse_voie']),
      gestion_hierarchie: asText(lotRow['gestion_hierarchie']),
      nature_du_lot: asText(lotRow['nature_du_lot']) ?? 'logement',
      nombre_de_pieces: asNumber(lotRow['nombre_de_pieces']),
      surface_en_m2: surface,
      mode_financement: asText(lotRow['mode_financement']),
      loyer_mensuel_hors_charges_en_euros: loyerHc,
      charges_mensuelles_en_euros: charges,
      classe_dpe: asText(lotRow['classe_dpe']),
      dpe_realise_le: asText(lotRow['dpe_realise_le']),
      annee_construction: asNumber(lotRow['annee_construction']),
      est_en_qpv: asBool(lotRow['est_en_qpv']),
      est_avec_ascenseur: asBool(lotRow['est_avec_ascenseur']),
      accessibilite: asText(lotRow['accessibilite']),
      id_rpls: asText(lotRow['id_rpls']),
      id_bail: outgoingRow?.id_bail ?? incomingRow?.id_bail ?? null,
      locataire_sortant: firstListLine(outgoingRow?.noms_titulaires),
      locataire_entrant: firstListLine(incomingRow?.noms_titulaires),
      debut_bail_le: incomingRow?.debut_bail_le ?? null,
      bail_sortant: outgoingLease,
      bail_entrant: incomingLease,
      ...indicators,
      disponibilite_manuelle_le: act.disponibilite_manuelle_le,
      candidatures,
      travaux,
      jalons,
      facettes,
      ...extras
    }

    rotations.push(rotation)
  }

  rotations.sort(compareRelocationRotations)

  const response: RelocationResponse = {
    today,
    missingTables: [],
    rotations
  }
  if (useCache) relocationCache = { key: cacheKey, response }
  return response
}
