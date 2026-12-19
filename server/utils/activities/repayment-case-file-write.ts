import { Database } from 'bun:sqlite'

import {
  type Activity,
  activityTimestamp,
  type CaseFileStatus,
  type HistoricalStageChange
} from '../../../shared/activities'
import { type RepaymentCaseFile, splitRepaymentCaseFile } from '../../../shared/repayment-case-file'
import { send_telemetry } from '../send-telemetry'
import {
  type ActiviteDbRow,
  type ActivityFacets,
  append_status_history,
  build_interactions,
  current_case_field_value,
  insert_activite_row,
  parse_details,
  parse_technique,
  row_to_activity,
  serialize_technique
} from './rows'
import { ActivitiesError } from './schema'

const baux_present = (db: Database): boolean =>
  db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get('baux') != null

const require_case_file_identity = (caseFile: RepaymentCaseFile, targetRef: string): void => {
  const { id_client, id_bail } = caseFile.donnees_communes.identification
  if (!id_client?.trim() || !id_bail?.trim()) {
    throw new ActivitiesError('Les identifiants client et bail sont requis')
  }
  if (id_bail.trim() !== targetRef) {
    throw new ActivitiesError('L’identifiant bail ne correspond pas au dossier')
  }
}

const case_file_facets = (
  db: Database,
  facets: ActivityFacets,
  caseFile: RepaymentCaseFile
): ActivityFacets => {
  const { id_client, id_bail, id_lot } = caseFile.donnees_communes.identification
  const fromForm: ActivityFacets = {
    id_bail: id_bail?.trim() || facets.id_bail,
    id_lot: id_lot?.trim() || null,
    id_reclamation: null,
    id_client: id_client?.trim() || null
  }
  if (!baux_present(db)) return fromForm
  return {
    id_bail: facets.id_bail ?? fromForm.id_bail,
    id_lot: facets.id_lot ?? fromForm.id_lot,
    id_reclamation: null,
    id_client: facets.id_client ?? fromForm.id_client
  }
}

const record_historical_stages = (
  db: Database,
  targetRef: string,
  author: string,
  facets: ActivityFacets,
  stages: readonly HistoricalStageChange[] | undefined
): void => {
  if (!stages || stages.length === 0) return
  const sorted = [...stages].sort((a, b) => a.date.localeCompare(b.date))
  for (const stage of sorted) {
    const dateHeure = `${stage.date}T00:00:00Z`
    const avant = current_case_field_value(db, 'impayes', targetRef, 'etape', dateHeure)
    insert_activite_row(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: targetRef,
      facets,
      date_heure: dateHeure,
      auteur: author,
      objet: 'etape',
      contenu: stage.note?.trim() || null,
      details: { avant, apres: stage.etape.trim() }
    })
  }
}

export const create_repayment_case_file = (
  db: Database,
  values: {
    createdAt: string
    targetRef: string
    author: string
    facets: ActivityFacets
    recipients: string[]
    caseFile: RepaymentCaseFile
    historicalStages?: HistoricalStageChange[]
    idempotencyKey?: string | null
  }
): Activity => {
  require_case_file_identity(values.caseFile, values.targetRef)
  const facets = case_file_facets(db, values.facets, values.caseFile)
  const { details, contenu, formulaire } = splitRepaymentCaseFile(values.caseFile)
  const interactions = build_interactions(db, contenu ?? '', values.recipients)

  let created: ActiviteDbRow
  try {
    created = insert_activite_row(db, {
      module: 'impayes',
      type: 'dossier_impayes',
      id_dossier: values.targetRef,
      facets,
      date_heure: values.createdAt,
      auteur: values.author,
      statut: 'brouillon',
      objet: 'Dossier impayés',
      contenu,
      details,
      cle_idempotence: values.idempotencyKey ?? null,
      technique: {
        formulaire,
        ...(Object.keys(interactions).length > 0 ? { interactions } : {})
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('UNIQUE') && values.idempotencyKey) {
      throw new ActivitiesError('Activity already exists for this treatment', 'conflict')
    }
    if (message.includes('UNIQUE')) {
      throw new ActivitiesError('Un dossier impayés actif existe déjà pour ce bail', 'conflict')
    }
    throw error
  }

  record_historical_stages(db, values.targetRef, values.author, facets, values.historicalStages)
  return row_to_activity(created)
}

export const save_repayment_case_file = (
  db: Database,
  input: {
    row: ActiviteDbRow
    actorHandle: string
    caseFile: RepaymentCaseFile
    historicalStages?: HistoricalStageChange[]
  }
): Activity => {
  if (input.row.statut !== 'brouillon') {
    throw new ActivitiesError('Seul un dossier impayés en brouillon peut être modifié', 'conflict')
  }
  require_case_file_identity(input.caseFile, input.row.id_dossier)

  const existingTechnique = parse_technique(input.row.technique)
  const existingId = existingTechnique.formulaire?.identification
  const incomingId = input.caseFile.donnees_communes.identification
  if (
    existingId &&
    (incomingId.id_client !== existingId.id_client ||
      incomingId.id_bail !== existingId.id_bail ||
      incomingId.id_lot !== existingId.id_lot)
  ) {
    throw new ActivitiesError('Les identifiants du dossier ne peuvent pas être modifiés')
  }

  const currentDetails = parse_details('dossier_impayes', input.row.details)
  const { details, contenu, formulaire } = splitRepaymentCaseFile(input.caseFile)
  const now = activityTimestamp()
  const nextDetails = {
    ...details,
    ...(currentDetails.historique_statuts
      ? { historique_statuts: currentDetails.historique_statuts }
      : {})
  }
  const nextTechniqueJson = serialize_technique({
    ...existingTechnique,
    formulaire,
    date_heure_modification: now,
    modifie_par: input.actorHandle
  })

  const updated = db
    .query<ActiviteDbRow, [string | null, string, string | null, number]>(
      `UPDATE activites
       SET contenu = ?, details = ?, technique = ?
       WHERE id_activite = ?
       RETURNING *`
    )
    .get(contenu, JSON.stringify(nextDetails), nextTechniqueJson, input.row.id_activite)
  if (!updated) throw new ActivitiesError('Activity not found', 'not_found')

  const facets: ActivityFacets = {
    id_bail: updated.id_bail,
    id_lot: updated.id_lot,
    id_reclamation: updated.id_reclamation,
    id_client: updated.id_client
  }
  record_historical_stages(
    db,
    updated.id_dossier,
    input.actorHandle,
    facets,
    input.historicalStages
  )
  return row_to_activity(updated)
}

export const transition_repayment_case_file = (
  db: Database,
  input: {
    row: ActiviteDbRow
    actorHandle: string
    status: Extract<CaseFileStatus, 'finalise' | 'cloture'>
  }
): Activity => {
  const currentStatus = input.row.statut as CaseFileStatus
  if (currentStatus === 'cloture') {
    throw new ActivitiesError('Un dossier impayés clôturé est immuable', 'conflict')
  }
  if (currentStatus === 'finalise' && input.status !== 'cloture') {
    throw new ActivitiesError('Un dossier finalisé ne peut passer qu’à clôturé', 'conflict')
  }

  const now = activityTimestamp()
  const currentDetails = parse_details('dossier_impayes', input.row.details)
  const nextDetails = {
    ...currentDetails,
    historique_statuts: append_status_history(
      currentDetails.historique_statuts,
      currentStatus,
      input.row.date_heure,
      input.status,
      now
    )
  }
  const existingTechnique = parse_technique(input.row.technique)
  const nextTechniqueJson = serialize_technique({
    ...existingTechnique,
    date_heure_modification: now,
    modifie_par: input.actorHandle
  })
  const nextDate = input.status === 'cloture' ? now : input.row.date_heure

  const updated = db
    .query<ActiviteDbRow, [string, string, string, string | null, number]>(
      `UPDATE activites
       SET date_heure = ?, statut = ?, details = ?, technique = ?
       WHERE id_activite = ?
       RETURNING *`
    )
    .get(
      nextDate,
      input.status,
      JSON.stringify(nextDetails),
      nextTechniqueJson,
      input.row.id_activite
    )
  if (!updated) throw new ActivitiesError('Activity not found', 'not_found')

  send_telemetry(`dossier_impayes.${input.status}`, db)
  return row_to_activity(updated)
}
