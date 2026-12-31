import type { Database } from 'bun:sqlite'

import { firstListLine } from '../../../shared/core-data'
import {
  compareInsuranceCases,
  type InsuranceAttestationSnapshot,
  type InsuranceAttestationStatus,
  type InsuranceCaseDetail,
  type InsuranceCaseRow,
  type InsuranceConfig,
  type InsuranceResponse,
  type InsuranceStatus,
  resolveWorkflowProgress
} from '../../../shared/insurance'
import { differenceInCalendarDays } from '../../../shared/relocation'
import { parseDetails, parseTechnique } from '../activities/rows'
import { readDatastore } from '../datastore-db'
import { currentCivilDate } from '../relocation/change-policy'
import { quoteId, tableColumns } from '../relocation/sql'
import { insuranceConfig, timezone } from '../setup-store'
import { asText } from '../sql-helpers'

type RawLeaseRow = Record<string, unknown>

type AssuranceActivityRow = {
  id_activite: number
  type: string
  id_dossier: string
  date_heure: string
  auteur: string
  statut: string | null
  objet: string | null
  details: string | null
  technique: string | null
}

type CaseActivityAggregate = {
  referents: string[]
  etiquettes: string[]
  en_pause: boolean
  derniere_activite: string | null
  sentDatesByAction: Map<string, string>
  latestAttestation: InsuranceAttestationSnapshot | null
}

function addCivilDays(isoDate: string, days: number): string {
  const y = Number(isoDate.slice(0, 4))
  const m = Number(isoDate.slice(5, 7))
  const d = Number(isoDate.slice(8, 10))
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function hasUsableContact(emails: string | null, phones: string | null): boolean {
  if (firstListLine(emails)) return true
  if (phones && /\+33[67]/.test(phones)) return true
  return false
}

function extraColumnsOf(columns: ReadonlySet<string>): string[] {
  return [...columns].filter((name) => name.startsWith('extra_')).toSorted()
}

function loadCaseAggregates(
  db: Database,
  leaseIds: readonly string[]
): Map<string, CaseActivityAggregate> {
  const result = new Map<string, CaseActivityAggregate>()
  if (leaseIds.length === 0) return result

  const activitesCols = tableColumns(db, 'activites')
  if (!activitesCols.has('id_activite')) return result

  const chunkSize = 400
  const rows: AssuranceActivityRow[] = []
  for (let i = 0; i < leaseIds.length; i += chunkSize) {
    const chunk = leaseIds.slice(i, i + chunkSize)
    const placeholders = chunk.map(() => '?').join(', ')
    const part = db
      .query<AssuranceActivityRow, string[]>(
        `SELECT id_activite, type, id_dossier, date_heure, auteur, statut, objet, details, technique
         FROM activites
         WHERE module = 'assurances'
           AND id_dossier IN (${placeholders})
         ORDER BY date_heure ASC, id_activite ASC`
      )
      .all(...chunk)
    rows.push(...part)
  }

  for (const row of rows) {
    let agg = result.get(row.id_dossier)
    if (!agg) {
      agg = {
        referents: [],
        etiquettes: [],
        en_pause: false,
        derniere_activite: null,
        sentDatesByAction: new Map<string, string>(),
        latestAttestation: null
      }
      result.set(row.id_dossier, agg)
    }

    if (!agg.derniere_activite || row.date_heure > agg.derniere_activite) {
      agg.derniere_activite = row.date_heure
    }

    if (row.type === 'changement' && row.details) {
      try {
        const parsed = parseDetails('changement', row.details)
        if (row.objet === 'referents' && Array.isArray(parsed.apres)) {
          agg.referents = parsed.apres
        } else if (row.objet === 'etiquettes' && Array.isArray(parsed.apres)) {
          agg.etiquettes = parsed.apres
        } else if (row.objet === 'pause') {
          agg.en_pause = parsed.apres === 'oui'
        }
      } catch {
        // ignore malformed row
      }
    } else if (row.type === 'message_sortant' && row.details) {
      try {
        const parsed = parseDetails('message_sortant', row.details)
        if (parsed.action) agg.sentDatesByAction.set(parsed.action, row.date_heure.slice(0, 10))
      } catch {
        // ignore malformed row
      }
    } else if (row.type === 'attestation_assurance' && row.details && row.statut) {
      try {
        const details = parseDetails('attestation_assurance', row.details)
        const technique = parseTechnique(row.technique)
        agg.latestAttestation = {
          id_activite: row.id_activite,
          date_heure: row.date_heure,
          auteur: row.auteur,
          statut: row.statut as InsuranceAttestationStatus,
          details,
          technique: technique.attestation ?? null
        }
      } catch {
        // ignore malformed row
      }
    }
  }

  return result
}

function classifyInsuranceStatus(input: {
  emails: string | null
  phones: string | null
  latestAttestation: InsuranceAttestationSnapshot | null
}): InsuranceStatus {
  const { emails, phones, latestAttestation } = input
  if (latestAttestation?.statut === 'a_valider' || latestAttestation?.statut === 'rouvert') {
    return 'a_valider'
  }
  if (latestAttestation?.statut === 'valide') {
    return latestAttestation.details.source === 'pepin' ? 'renouvele_auto' : 'renouvele_humain'
  }
  if (!hasUsableContact(emails, phones)) {
    return 'coordonnees_a_corriger'
  }
  return 'en_cours'
}

function assembleCaseDetail(
  raw: RawLeaseRow,
  extraCols: readonly string[],
  agg: CaseActivityAggregate | undefined,
  config: InsuranceConfig,
  today: string
): InsuranceCaseDetail {
  const leaseId = asText(raw['id_bail']) ?? ''
  const dueDate = asText(raw['echeance_assurance_habitation_le'])
  const emails = asText(raw['emails_titulaires'])
  const phones = asText(raw['telephones_titulaires'])
  const isPaused = agg?.en_pause ?? false
  const latestAttestation = agg?.latestAttestation ?? null

  const statut = classifyInsuranceStatus({
    emails,
    phones,
    latestAttestation
  })

  const workflow = resolveWorkflowProgress({
    workflow: config.workflow,
    sentDatesByAction: agg?.sentDatesByAction ?? new Map<string, string>(),
    statut,
    en_pause: isPaused,
    echeance_assurance_habitation_le: dueDate
  })

  const daysToExpiry = dueDate ? differenceInCalendarDays(today, dueDate) : null

  const extras: Record<`extra_${string}`, string | number | boolean | null | undefined> = {}
  for (const col of extraCols) {
    const val = raw[col]
    if (
      val === null ||
      val === undefined ||
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
    ) {
      extras[col as `extra_${string}`] = val
    }
  }

  return {
    id_bail: leaseId,
    id_client: asText(raw['id_client']),
    id_lot_principal: asText(raw['id_lot_principal']) ?? '',
    noms_titulaires: asText(raw['noms_titulaires']),
    adresse_voie: asText(raw['adresse_voie']),
    nom_commune: asText(raw['nom_commune']),
    gestion_hierarchie: asText(raw['gestion_hierarchie']),
    echeance_assurance_habitation_le: dueDate,
    jours_expiration: daysToExpiry,
    statut,
    workflow,
    assureur: latestAttestation?.details.assureur ?? null,
    couverture_fin_le: latestAttestation?.details.couverture_fin_le ?? null,
    derniere_activite: agg?.derniere_activite ?? null,
    referents: agg?.referents ?? [],
    etiquettes: agg?.etiquettes ?? [],
    ...extras,
    en_pause: isPaused,
    emails_titulaires: emails,
    telephones_titulaires: phones,
    id_document: latestAttestation?.details.id_document ?? null,
    attestation: latestAttestation
  }
}

function stripDetailFields(detail: InsuranceCaseDetail): InsuranceCaseRow {
  const {
    en_pause: _enPause,
    emails_titulaires: _emails,
    telephones_titulaires: _phones,
    id_document: _idDocument,
    attestation: _attestation,
    ...row
  } = detail
  return row
}

let insuranceCache: { key: string; response: InsuranceResponse } | null = null

export function listInsuranceCases(options: { today?: string } = {}): InsuranceResponse {
  const today = options.today ?? currentCivilDate(timezone())
  const { db, version } = readDatastore()
  const cacheKey = `${version}|${today}`
  if (insuranceCache?.key === cacheKey) {
    return insuranceCache.response
  }
  const config = insuranceConfig()
  const bauxCols = tableColumns(db, 'baux')
  const patCols = tableColumns(db, 'patrimoine')
  if (!bauxCols.has('id_bail') || !patCols.has('id_lot')) {
    return {
      today,
      windowDays: config.window_days,
      enabled: config.enabled,
      cases: []
    }
  }

  const hasCommunes = tableColumns(db, 'communes').has('code_commune_insee')
  const hasActivites = tableColumns(db, 'activites').has('id_activite')
  const extraCols = extraColumnsOf(bauxCols)
  const extraSelect = extraCols.map((col) => `, b.${quoteId(col)}`).join('')

  const windowCutoff = addCivilDays(today, config.window_days)
  const renewedCutoff = `${addCivilDays(today, -30)}T00:00:00Z`

  const rows = db
    .query<RawLeaseRow, string[]>(
      `SELECT
         b.id_bail,
         ${bauxCols.has('id_client') ? 'b.id_client' : 'NULL AS id_client'},
         b.id_lot_principal,
         ${bauxCols.has('noms_titulaires') ? 'b.noms_titulaires' : 'NULL AS noms_titulaires'},
         ${bauxCols.has('emails_titulaires') ? 'b.emails_titulaires' : 'NULL AS emails_titulaires'},
         ${bauxCols.has('telephones_titulaires') ? 'b.telephones_titulaires' : 'NULL AS telephones_titulaires'},
         ${bauxCols.has('echeance_assurance_habitation_le') ? 'b.echeance_assurance_habitation_le' : 'NULL AS echeance_assurance_habitation_le'},
         ${patCols.has('adresse_voie') ? 'p.adresse_voie' : 'NULL AS adresse_voie'},
         ${patCols.has('gestion_hierarchie') ? 'p.gestion_hierarchie' : 'NULL AS gestion_hierarchie'},
         ${hasCommunes && patCols.has('code_commune_insee') ? 'c.nom_commune' : 'NULL AS nom_commune'}
         ${extraSelect}
       FROM baux b
       JOIN patrimoine p ON p.id_lot = b.id_lot_principal
       ${hasCommunes && patCols.has('code_commune_insee') ? 'LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee' : ''}
       WHERE p.id_bail_occupant = b.id_bail
         AND p.nature_du_lot = 'logement'
         AND b.liberation_physique_le IS NULL
         AND (
           b.echeance_assurance_habitation_le IS NULL
           OR b.echeance_assurance_habitation_le <= ?
           ${
             hasActivites
               ? `OR b.id_bail IN (
                    SELECT DISTINCT id_bail FROM activites
                    WHERE module = 'assurances'
                      AND type = 'attestation_assurance'
                      AND (
                        statut = 'a_valider'
                        OR statut = 'rouvert'
                        OR (statut = 'valide' AND date_heure >= ?)
                      )
                  )`
               : ''
           }
         )`
    )
    .all(...(hasActivites ? [windowCutoff, renewedCutoff] : [windowCutoff]))

  const leaseIds = rows
    .map((row) => asText(row['id_bail']))
    .filter((id): id is string => id !== null)
  const aggregates = loadCaseAggregates(db, leaseIds)

  const cases = rows
    .map((row) =>
      stripDetailFields(
        assembleCaseDetail(
          row,
          extraCols,
          aggregates.get(asText(row['id_bail']) ?? ''),
          config,
          today
        )
      )
    )
    .toSorted(compareInsuranceCases)

  const response: InsuranceResponse = {
    today,
    windowDays: config.window_days,
    enabled: config.enabled,
    cases
  }
  insuranceCache = { key: cacheKey, response }
  return response
}

export function getInsuranceCaseDetail(
  idBail: string,
  options: { today?: string } = {}
): InsuranceCaseDetail | null {
  const cleanId = idBail.trim()
  if (!cleanId) return null

  const config = insuranceConfig()
  const today = options.today ?? currentCivilDate(timezone())
  const { db } = readDatastore()
  const bauxCols = tableColumns(db, 'baux')
  const patCols = tableColumns(db, 'patrimoine')
  if (!bauxCols.has('id_bail') || !patCols.has('id_lot')) return null

  const hasCommunes = tableColumns(db, 'communes').has('code_commune_insee')
  const extraCols = extraColumnsOf(bauxCols)
  const extraSelect = extraCols.map((col) => `, b.${quoteId(col)}`).join('')

  const row = db
    .query<RawLeaseRow, [string]>(
      `SELECT
         b.id_bail,
         ${bauxCols.has('id_client') ? 'b.id_client' : 'NULL AS id_client'},
         b.id_lot_principal,
         ${bauxCols.has('noms_titulaires') ? 'b.noms_titulaires' : 'NULL AS noms_titulaires'},
         ${bauxCols.has('emails_titulaires') ? 'b.emails_titulaires' : 'NULL AS emails_titulaires'},
         ${bauxCols.has('telephones_titulaires') ? 'b.telephones_titulaires' : 'NULL AS telephones_titulaires'},
         ${bauxCols.has('echeance_assurance_habitation_le') ? 'b.echeance_assurance_habitation_le' : 'NULL AS echeance_assurance_habitation_le'},
         ${patCols.has('adresse_voie') ? 'p.adresse_voie' : 'NULL AS adresse_voie'},
         ${patCols.has('gestion_hierarchie') ? 'p.gestion_hierarchie' : 'NULL AS gestion_hierarchie'},
         ${hasCommunes && patCols.has('code_commune_insee') ? 'c.nom_commune' : 'NULL AS nom_commune'}
         ${extraSelect}
       FROM baux b
       LEFT JOIN patrimoine p ON p.id_lot = b.id_lot_principal
       ${hasCommunes && patCols.has('code_commune_insee') ? 'LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee' : ''}
       WHERE b.id_bail = ?
       LIMIT 1`
    )
    .get(cleanId)

  if (!row) return null
  const aggregates = loadCaseAggregates(db, [cleanId])
  return assembleCaseDetail(row, extraCols, aggregates.get(cleanId), config, today)
}
