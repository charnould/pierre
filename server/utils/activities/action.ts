import { Database } from 'bun:sqlite'

import {
  type Activity,
  type ActivityModule,
  activityTimestamp,
  isHumanActor,
  type TaskActivity
} from '../../../shared/activities'
import {
  type ActiviteDbRow,
  type ActivityFacets,
  appendStatusHistory,
  buildInteractions,
  insertActiviteRow,
  orgLoginIndex,
  parseDetails,
  parseTechnique,
  resolveActorHandle,
  rowToActivity,
  serializeTechnique
} from './rows'
import { ActivitiesError, type ActivityPatchInput } from './schema'

function resolveTaskAssignees(db: Database, rawAssignees: readonly string[]): string[] {
  const index = orgLoginIndex(db)
  const seen = new Set<string>()
  const resolved: string[] = []
  for (const raw of rawAssignees) {
    const handle = resolveActorHandle(raw, index)
    if (!handle || !isHumanActor(handle)) {
      throw new ActivitiesError(`Assigné inconnu : ${raw}`)
    }
    if (seen.has(handle)) continue
    seen.add(handle)
    resolved.push(handle)
  }
  if (resolved.length === 0) throw new ActivitiesError('Une tâche requiert au moins un assigné')
  return resolved
}

export function createTaskActivity(
  db: Database,
  input: {
    module: ActivityModule
    targetRef: string
    author: string
    facets: ActivityFacets
    status?: 'ouvert' | 'termine'
    subject: string
    dueOn?: string | null
    assignees?: string[]
    content?: string | null
    result?: string | null
    recipients?: string[]
    createdAt: string
    idempotencyKey?: string | null
    conversationId?: string
    invokedBy?: string
    automationId?: string
  }
): TaskActivity {
  const status = input.status ?? 'ouvert'
  const assignees =
    status === 'ouvert'
      ? resolveTaskAssignees(db, input.assignees ?? [])
      : input.assignees && input.assignees.length > 0
        ? resolveTaskAssignees(db, input.assignees)
        : []
  const content = input.content?.trim() || null
  const result = input.result?.trim() || undefined
  const interactions = buildInteractions(
    db,
    `${input.subject} ${content ?? ''} ${result ?? ''}`,
    input.recipients ?? [],
    assignees
  )
  const technique = {
    ...(Object.keys(interactions).length > 0 ? { interactions } : {}),
    ...(input.conversationId ? { id_conversation: input.conversationId } : {}),
    ...(input.invokedBy ? { invoque_par: input.invokedBy } : {}),
    ...(input.automationId ? { id_automatisation: input.automationId } : {})
  }
  const row = insertActiviteRow(db, {
    module: input.module,
    type: 'tache',
    id_dossier: input.targetRef,
    facets: input.facets,
    date_heure: input.createdAt,
    echeance_le: input.dueOn ?? null,
    auteur: input.author,
    statut: status,
    objet: input.subject.trim(),
    contenu: content,
    details: {
      assignes: assignees,
      ...(status === 'termine' && result ? { resultat: result } : {})
    },
    cle_idempotence: input.idempotencyKey ?? null,
    technique: Object.keys(technique).length > 0 ? technique : undefined
  })
  return rowToActivity(row) as TaskActivity
}

export function patchTaskActivity(
  db: Database,
  actorHandle: string,
  row: ActiviteDbRow,
  patch: ActivityPatchInput
): Activity | null {
  if (
    patch.operation !== 'updateTask' &&
    patch.operation !== 'completeTask' &&
    patch.operation !== 'reopenTask' &&
    patch.operation !== 'ignoreTask'
  ) {
    return null
  }
  if (row.type !== 'tache') {
    throw new ActivitiesError('Cette activité n’est pas une tâche', 'invalid_body')
  }

  const currentDetails = parseDetails('tache', row.details)
  const technique = parseTechnique(row.technique)
  const now = activityTimestamp()

  let nextStatus = row.statut as 'ouvert' | 'termine' | 'ignore'
  let nextDate = row.date_heure
  let nextDueOn = row.echeance_le
  let nextSubject = row.objet ?? ''
  let nextContent = row.contenu
  let nextDetails: typeof currentDetails
  let nextInteractions = technique.interactions ?? {}

  if (patch.operation === 'updateTask') {
    if (row.statut !== 'ouvert') {
      throw new ActivitiesError('Seule une tâche ouverte peut être modifiée', 'forbidden')
    }
    const isAllowed = row.auteur === actorHandle || currentDetails.assignes.includes(actorHandle)
    if (!isAllowed) throw new ActivitiesError('Forbidden', 'forbidden')

    const nextAssignees = resolveTaskAssignees(db, patch.assignees)
    nextSubject = patch.subject.trim()
    nextDueOn = patch.dueOn
    nextContent = patch.content?.trim() || null
    nextDetails = { ...currentDetails, assignes: nextAssignees }
    nextInteractions = buildInteractions(
      db,
      `${nextSubject} ${nextContent ?? ''}`,
      [],
      nextAssignees,
      technique.interactions
    )
    // Reset read status only on newly added assignees
    for (const assignee of nextAssignees) {
      if (!currentDetails.assignes.includes(assignee) && nextInteractions[assignee]) {
        nextInteractions[assignee] = {
          ...nextInteractions[assignee],
          role: 'assignation',
          date_heure_lecture: null
        }
      }
    }
  } else if (patch.operation === 'completeTask') {
    if (row.statut !== 'ouvert') {
      throw new ActivitiesError('Seule une tâche ouverte peut être terminée', 'forbidden')
    }
    nextStatus = 'termine'
    nextDate = now
    const result = patch.result?.trim() || undefined
    const { motif: _removed, ...rest } = currentDetails
    nextDetails = {
      ...rest,
      ...(result ? { resultat: result } : {}),
      historique_statuts: appendStatusHistory(
        currentDetails.historique_statuts,
        'ouvert',
        row.date_heure,
        'termine',
        now
      )
    }
  } else if (patch.operation === 'ignoreTask') {
    if (row.statut !== 'ouvert') {
      throw new ActivitiesError('Seule une tâche ouverte peut être ignorée', 'forbidden')
    }
    nextStatus = 'ignore'
    nextDate = now
    const reason = patch.reason?.trim() || undefined
    const { resultat: _removed, ...rest } = currentDetails
    nextDetails = {
      ...rest,
      ...(reason ? { motif: reason } : {}),
      historique_statuts: appendStatusHistory(
        currentDetails.historique_statuts,
        'ouvert',
        row.date_heure,
        'ignore',
        now
      )
    }
  } else {
    // reopenTask
    if (row.statut !== 'termine' && row.statut !== 'ignore') {
      throw new ActivitiesError(
        'Seule une tâche terminée ou ignorée peut être rouverte',
        'forbidden'
      )
    }
    const nextAssignees = resolveTaskAssignees(db, patch.assignees)
    nextStatus = 'ouvert'
    nextDueOn = patch.dueOn
    nextContent = patch.content !== undefined ? patch.content?.trim() || null : row.contenu
    const originalDate = currentDetails.historique_statuts?.[0]?.date_heure ?? row.date_heure
    nextDate = originalDate
    const { resultat: _r, motif: _m, ...rest } = currentDetails
    nextDetails = {
      ...rest,
      assignes: nextAssignees,
      historique_statuts: appendStatusHistory(
        currentDetails.historique_statuts,
        row.statut,
        row.date_heure,
        'ouvert',
        now
      )
    }
    nextInteractions = buildInteractions(
      db,
      `${nextSubject} ${nextContent ?? ''}`,
      [],
      nextAssignees,
      technique.interactions
    )
    for (const assignee of nextAssignees) {
      if (nextInteractions[assignee]) {
        nextInteractions[assignee] = {
          ...nextInteractions[assignee],
          role: 'assignation',
          date_heure_lecture: null
        }
      }
    }
  }

  const nextTechniqueJson = serializeTechnique({
    ...technique,
    interactions: nextInteractions,
    modifie_par: actorHandle
  })

  const updated = db
    .query<ActiviteDbRow, Array<string | number | null>>(
      `UPDATE activites
       SET date_heure = ?, modifie_le = ?, echeance_le = ?, statut = ?, objet = ?, contenu = ?, details = ?, technique = ?
       WHERE id_activite = ?
       RETURNING *`
    )
    .get(
      nextDate,
      now,
      nextDueOn,
      nextStatus,
      nextSubject,
      nextContent,
      JSON.stringify(nextDetails),
      nextTechniqueJson,
      row.id_activite
    )
  if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
  return rowToActivity(updated)
}
