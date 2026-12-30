import { Database } from 'bun:sqlite'

import {
  type Activity,
  type ActivityChangeField,
  type ActivityModule,
  type ActivityPatch,
  activityTimestamp,
  actorToken,
  type CommunicationChannel,
  isHumanActor,
  isMessageType,
  type TeamInteractions
} from '../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../shared/agent-identity'
import { openDatastore } from '../datastore-db'
import { flagConversationActionRequired } from '../handle-conversation'
import {
  currentCivilDate,
  isRelocationOnlyChangeField,
  resolveRelocationChange,
  validateRelocationTargetRef
} from '../relocation/change-policy'
import { relocationConfig, timezone } from '../setup-store'
import { createTaskActivity, patchTaskActivity } from './action'
import {
  createRepaymentCaseFile,
  saveRepaymentCaseFile,
  transitionRepaymentCaseFile
} from './repayment-case-file-write'
import {
  type ActiviteDbRow,
  buildInteractions,
  currentCaseFieldValue,
  getActiviteRowWithDb,
  insertActiviteRow,
  normalizeOccurredAt,
  orgLoginIndex,
  parseDetails,
  parseTechnique,
  resolveActivityFacets,
  resolveActorHandle,
  rowToActivity,
  serializeTechnique
} from './rows'
import {
  ActivitiesError,
  ActivityPatchInputSchema,
  type CreateActivityInput,
  CreateActivityInputSchema,
  TrustedAuthorSchema
} from './schema'

function toActorHandle(actor: string): string {
  return actor.startsWith('@') ? actor.trim().toLowerCase() : actorToken(actor)
}

function insertOrConflict(
  db: Database,
  values: Parameters<typeof insertActiviteRow>[1]
): ActiviteDbRow {
  try {
    return insertActiviteRow(db, values)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('UNIQUE') && values.cle_idempotence) {
      throw new ActivitiesError('Activity already exists for this treatment', 'conflict')
    }
    throw error
  }
}

export function createActivity(
  actor: string,
  input: CreateActivityInput,
  options?: {
    existingDb?: Database
    conversationId?: string
    invokedBy?: string
    automationId?: string
  }
): Activity {
  const parsed = CreateActivityInputSchema.parse(input)
  const actorHandle = toActorHandle(actor)
  const existingDb = options?.existingDb
  const conversationId = options?.conversationId
  const invokedBy = options?.invokedBy
  const automationId = options?.automationId
  const db = existingDb ?? openDatastore()

  try {
    function perform(): Activity {
      const targetRef = parsed.targetRef.trim()
      if (parsed.module === 'relocation') validateRelocationTargetRef(targetRef)
      const facets = resolveActivityFacets(db, parsed.module, targetRef)
      const now = activityTimestamp()

      if (parsed.type === 'note') {
        const occurredAt = parsed.occurredAt ? normalizeOccurredAt(parsed.occurredAt) : now
        if (occurredAt > now) {
          throw new ActivitiesError('La date d’une note ne peut pas être dans le futur')
        }
        const interactions = buildInteractions(db, parsed.content, parsed.recipients ?? [])
        const technique = {
          ...(Object.keys(interactions).length > 0 ? { interactions } : {}),
          ...(conversationId ? { id_conversation: conversationId } : {}),
          ...(invokedBy ? { invoque_par: invokedBy } : {}),
          ...(automationId ? { id_automatisation: automationId } : {})
        }
        const row = insertOrConflict(db, {
          module: parsed.module,
          type: 'note',
          id_dossier: targetRef,
          facets,
          date_heure: occurredAt,
          auteur: actorHandle,
          contenu: parsed.content.trim(),
          details: null,
          cle_idempotence: parsed.idempotencyKey ?? null,
          technique: Object.keys(technique).length > 0 ? technique : undefined
        })
        return rowToActivity(row)
      }

      if (parsed.type === 'tache') {
        return createTaskActivity(db, {
          module: parsed.module,
          targetRef,
          author: actorHandle,
          facets,
          status: parsed.status,
          subject: parsed.subject,
          dueOn: parsed.dueOn,
          assignees: parsed.assignees,
          content: parsed.content,
          result: parsed.result,
          recipients: parsed.recipients,
          createdAt: now,
          idempotencyKey: parsed.idempotencyKey ?? null,
          conversationId,
          invokedBy,
          automationId
        })
      }

      if (parsed.type === 'dossier_impayes') {
        return createRepaymentCaseFile(db, {
          createdAt: now,
          targetRef,
          author: actorHandle,
          facets,
          recipients: parsed.recipients ?? [],
          caseFile: parsed.caseFile,
          historicalStages: parsed.historicalStages,
          idempotencyKey: parsed.idempotencyKey ?? null
        })
      }

      if (parsed.type === 'brouillon_ia') {
        const row = insertOrConflict(db, {
          module: parsed.module,
          type: 'brouillon_ia',
          id_dossier: targetRef,
          facets,
          date_heure: now,
          auteur: actorHandle,
          canal: parsed.channel ?? null,
          statut: 'brouillon',
          objet: parsed.subject.trim(),
          contenu: parsed.content,
          details: {
            competence: parsed.competence.trim(),
            mission: parsed.mission
          },
          cle_idempotence: parsed.idempotencyKey ?? null
        })
        return rowToActivity(row)
      }

      // type === 'changement'
      const occurredAt = parsed.occurredAt ? normalizeOccurredAt(parsed.occurredAt) : now
      if (occurredAt > now) {
        throw new ActivitiesError('La date d’un changement ne peut pas être dans le futur')
      }
      if (parsed.module !== 'relocation' && isRelocationOnlyChangeField(parsed.field)) {
        throw new ActivitiesError(`Le champ ${parsed.field} est réservé au module relocation`)
      }
      const before = currentCaseFieldValue(db, parsed.module, targetRef, parsed.field, occurredAt)
      let after: string | string[] | null = parsed.after
      let effectiveFacets = facets
      const newAssignees: string[] = []

      if (parsed.field === 'referents') {
        if (!Array.isArray(after)) {
          throw new ActivitiesError('Les référents doivent être un tableau')
        }
        const index = orgLoginIndex(db)
        const resolved: string[] = []
        for (const entry of after) {
          const handle = resolveActorHandle(entry, index)
          if (!handle || !isHumanActor(handle)) {
            throw new ActivitiesError(`Référent inconnu : ${entry}`)
          }
          if (!resolved.includes(handle)) resolved.push(handle)
        }
        after = resolved
        const previousList = Array.isArray(before) ? before : []
        for (const handle of resolved) {
          if (!previousList.includes(handle) && handle !== actorHandle) {
            newAssignees.push(handle)
          }
        }
      } else if (parsed.field === 'etiquettes') {
        if (!Array.isArray(after)) {
          throw new ActivitiesError('Les étiquettes doivent être un tableau')
        }
        after = [...new Set(after.map((entry) => entry.trim()).filter(Boolean))]
      } else if (parsed.module === 'relocation') {
        const resolution = resolveRelocationChange(db, {
          targetRef,
          field: parsed.field,
          after,
          config: relocationConfig(),
          today: currentCivilDate(timezone())
        })
        after = resolution.normalizedAfter
        if (resolution.facetOverride) {
          effectiveFacets = { ...facets, ...resolution.facetOverride }
        }
      } else if (parsed.field === 'etape') {
        if (Array.isArray(after)) {
          throw new ActivitiesError('Une étape doit être une chaîne ou null')
        }
        after = typeof after === 'string' && after.trim() ? after.trim() : null
      } else if (parsed.field === 'pause') {
        if (parsed.module !== 'assurances') {
          throw new ActivitiesError('Le champ pause est réservé au module assurances')
        }
        if (after !== 'oui' && after !== 'non' && after !== null) {
          throw new ActivitiesError('La valeur de pause doit être oui, non ou null')
        }
      } else {
        throw new ActivitiesError(`Champ de changement non pris en charge : ${parsed.field}`)
      }

      const content = parsed.content?.trim() || null
      const interactions = buildInteractions(db, content ?? '', [], newAssignees)
      const row = insertOrConflict(db, {
        module: parsed.module,
        type: 'changement',
        id_dossier: targetRef,
        facets: effectiveFacets,
        date_heure: occurredAt,
        auteur: actorHandle,
        objet: parsed.field,
        contenu: content,
        details: { avant: before, apres: after },
        cle_idempotence: parsed.idempotencyKey ?? null,
        technique: Object.keys(interactions).length > 0 ? { interactions } : undefined
      })
      return rowToActivity(row)
    }

    return existingDb ? perform() : db.transaction(perform).immediate()
  } finally {
    if (!existingDb) db.close()
  }
}

export type TrustedActivityInput =
  | {
      module: ActivityModule
      targetRef: string
      type: 'automatisation'
      subject: string
      content: string
      author?: string
      recipients?: string[]
      occurredAt?: string
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'collecte'
      subject: string
      content?: string | null
      details: {
        id_soumission?: string
        valeurs?: Record<string, null | string | number | boolean | string[]>
        fichiers?: Array<{
          champ: string
          nom_fichier: string
          type_mime: string
          taille_octets: number
        }>
      } | null
      author?: string
      recipients?: string[]
      occurredAt?: string
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'brouillon_ia'
      subject: string
      content: string
      competence: string
      mission: 'reponse' | 'synthese' | 'autre'
      channel?: CommunicationChannel | null
      author?: string
      occurredAt?: string
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'changement'
      field: ActivityChangeField
      after: string | string[] | null
      content?: string | null
      author: string
      occurredAt?: string
      idempotencyKey?: string | null
    }

export function createTrustedActivity(
  input: TrustedActivityInput,
  existingDb?: Database
): Activity {
  const db = existingDb ?? openDatastore()
  try {
    function perform(): Activity {
      const targetRef = input.targetRef.trim()
      if (input.module === 'relocation') validateRelocationTargetRef(targetRef)
      const facets = resolveActivityFacets(db, input.module, targetRef)
      const now = activityTimestamp()
      const occurredAt = input.occurredAt ? normalizeOccurredAt(input.occurredAt) : now

      if (input.type === 'automatisation') {
        const author = TrustedAuthorSchema.parse(input.author ?? 'automatisation')
        const interactions = buildInteractions(db, input.content, input.recipients ?? [])
        const row = insertOrConflict(db, {
          module: input.module,
          type: 'automatisation',
          id_dossier: targetRef,
          facets,
          date_heure: occurredAt,
          auteur: author,
          objet: input.subject.trim(),
          contenu: input.content,
          details: null,
          cle_idempotence: input.idempotencyKey ?? null,
          technique: Object.keys(interactions).length > 0 ? { interactions } : undefined
        })
        return rowToActivity(row)
      }

      if (input.type === 'collecte') {
        const author = TrustedAuthorSchema.parse(input.author ?? 'systeme')
        const interactions = buildInteractions(db, input.content ?? '', input.recipients ?? [])
        const row = insertOrConflict(db, {
          module: input.module,
          type: 'collecte',
          id_dossier: targetRef,
          facets,
          date_heure: occurredAt,
          auteur: author,
          objet: input.subject.trim(),
          contenu: input.content?.trim() || null,
          details: input.details,
          cle_idempotence: input.idempotencyKey ?? null,
          technique: Object.keys(interactions).length > 0 ? { interactions } : undefined
        })
        return rowToActivity(row)
      }

      if (input.type === 'brouillon_ia') {
        const author = TrustedAuthorSchema.parse(input.author ?? '@agent')
        const row = insertOrConflict(db, {
          module: input.module,
          type: 'brouillon_ia',
          id_dossier: targetRef,
          facets,
          date_heure: occurredAt,
          auteur: author,
          canal: input.channel ?? null,
          statut: 'brouillon',
          objet: input.subject.trim(),
          contenu: input.content,
          details: {
            competence: input.competence.trim(),
            mission: input.mission
          },
          cle_idempotence: input.idempotencyKey ?? null
        })
        return rowToActivity(row)
      }

      // trusted changement (e.g. bulk stage change or relocation update)
      const author = TrustedAuthorSchema.parse(input.author)
      if (input.module !== 'relocation' && isRelocationOnlyChangeField(input.field)) {
        throw new ActivitiesError(`Le champ ${input.field} est réservé au module relocation`)
      }
      const before = currentCaseFieldValue(db, input.module, targetRef, input.field, occurredAt)
      let after: string | string[] | null = input.after
      let effectiveFacets = facets
      if (
        input.module === 'relocation' &&
        input.field !== 'referents' &&
        input.field !== 'etiquettes'
      ) {
        const resolution = resolveRelocationChange(db, {
          targetRef,
          field: input.field,
          after: input.after,
          config: relocationConfig(),
          today: currentCivilDate(timezone())
        })
        after = resolution.normalizedAfter
        if (resolution.facetOverride) {
          effectiveFacets = { ...facets, ...resolution.facetOverride }
        }
      }
      const row = insertOrConflict(db, {
        module: input.module,
        type: 'changement',
        id_dossier: targetRef,
        facets: effectiveFacets,
        date_heure: occurredAt,
        auteur: author,
        objet: input.field,
        contenu: input.content?.trim() || null,
        details: { avant: before, apres: after },
        cle_idempotence: input.idempotencyKey ?? null
      })
      return rowToActivity(row)
    }

    return existingDb ? perform() : db.transaction(perform).immediate()
  } finally {
    if (!existingDb) db.close()
  }
}

function saveTechniqueOnly(
  db: Database,
  id: number,
  technique: ReturnType<typeof parseTechnique>
): ActiviteDbRow {
  const updated = db
    .query<ActiviteDbRow, [string | null, number]>(
      'UPDATE activites SET technique = ? WHERE id_activite = ? RETURNING *'
    )
    .get(serializeTechnique(technique), id)
  if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
  return updated
}

export function patchActivity(
  actor: string,
  id: number,
  patch: ActivityPatch,
  options?: { isAdministrator?: boolean }
): Activity {
  const parsed = ActivityPatchInputSchema.parse(patch)
  const actorHandle = toActorHandle(actor)
  const db = openDatastore()

  try {
    function apply(): Activity {
      const row = getActiviteRowWithDb(db, id)
      if (!row) throw new ActivitiesError('Activity not found', 'not_found')

      const technique = parseTechnique(row.technique)
      const interactions: TeamInteractions = { ...technique.interactions }

      if (parsed.operation === 'setBoost') {
        if (row.auteur === actorHandle) {
          throw new ActivitiesError('Cannot boost own activity', 'forbidden')
        }
        if (!isHumanActor(row.auteur)) {
          throw new ActivitiesError('Only collaborator actions can be boosted', 'forbidden')
        }
        const emoji = parsed.emoji?.trim() ? parsed.emoji.trim() : null
        const prev = interactions[actorHandle]
        if (emoji) {
          const now = activityTimestamp()
          const unchanged = prev?.reaction === emoji
          interactions[actorHandle] = {
            ...(prev?.role
              ? {
                  role: prev.role,
                  date_heure_lecture: prev.date_heure_lecture ?? null
                }
              : {}),
            reaction: emoji,
            date_heure_reaction: unchanged ? (prev?.date_heure_reaction ?? now) : now,
            date_heure_lecture_reaction: unchanged
              ? (prev?.date_heure_lecture_reaction ?? null)
              : null
          }
        } else if (prev) {
          if (prev.role) {
            interactions[actorHandle] = {
              role: prev.role,
              date_heure_lecture: prev.date_heure_lecture ?? null
            }
          } else {
            delete interactions[actorHandle]
          }
        }
        return rowToActivity(
          saveTechniqueOnly(db, row.id_activite, {
            ...technique,
            interactions
          })
        )
      }

      if (parsed.operation === 'setBoostRead') {
        if (row.auteur !== actorHandle) {
          throw new ActivitiesError('Actor is not the boost recipient', 'forbidden')
        }
        const prev = interactions[parsed.reactor]
        if (!prev?.reaction) {
          throw new ActivitiesError('Boost not found', 'not_found')
        }
        interactions[parsed.reactor] = {
          ...prev,
          date_heure_lecture_reaction: parsed.read ? activityTimestamp() : null
        }
        return rowToActivity(
          saveTechniqueOnly(db, row.id_activite, {
            ...technique,
            interactions
          })
        )
      }

      if (parsed.operation === 'setMentionRead') {
        const prev = interactions[actorHandle]
        if (!prev?.role) {
          throw new ActivitiesError('Actor is not mentioned', 'forbidden')
        }
        interactions[actorHandle] = {
          ...prev,
          date_heure_lecture: parsed.read ? activityTimestamp() : null
        }
        return rowToActivity(
          saveTechniqueOnly(db, row.id_activite, {
            ...technique,
            interactions
          })
        )
      }

      if (isMessageType(row.type)) {
        throw new ActivitiesError('Communications are immutable', 'forbidden')
      }

      const taskResult = patchTaskActivity(db, actorHandle, row, parsed)
      if (taskResult) return taskResult

      if (row.type === 'dossier_impayes') {
        if (parsed.operation === 'saveRepaymentCaseFile') {
          return saveRepaymentCaseFile(db, {
            row,
            actorHandle,
            caseFile: parsed.caseFile,
            historicalStages: parsed.historicalStages
          })
        }
        if (parsed.operation === 'transitionRepaymentCaseFile') {
          return transitionRepaymentCaseFile(db, {
            row,
            actorHandle,
            status: parsed.status
          })
        }
        throw new ActivitiesError('Invalid repayment case file operation', 'forbidden')
      }

      if (row.type === 'note' && parsed.operation === 'editNote') {
        if (row.auteur !== actorHandle) throw new ActivitiesError('Forbidden', 'forbidden')
        const now = activityTimestamp()
        const nextInteractions = buildInteractions(
          db,
          parsed.content,
          [],
          [],
          technique.interactions
        )
        const nextTechniqueJson = serializeTechnique({
          ...technique,
          interactions: nextInteractions,
          modifie_par: actorHandle
        })
        const updated = db
          .query<ActiviteDbRow, [string, string, string | null, number]>(
            'UPDATE activites SET contenu = ?, modifie_le = ?, technique = ? WHERE id_activite = ? RETURNING *'
          )
          .get(parsed.content.trim(), now, nextTechniqueJson, row.id_activite)
        if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
        return rowToActivity(updated)
      }

      if (row.type === 'note' && parsed.operation === 'reportAiNote') {
        if (row.auteur !== DESKTOP_AGENT_ACTOR) {
          throw new ActivitiesError('Seule une note de l’assistant peut être signalée', 'forbidden')
        }
        if (row.statut === 'signale') {
          throw new ActivitiesError('Cette note est déjà signalée', 'conflict')
        }
        const now = activityTimestamp()
        const reason = parsed.reason?.trim() || undefined
        const nextTechniqueJson = serializeTechnique({
          ...technique,
          signalement: {
            par: actorHandle,
            le: now,
            ...(reason ? { motif: reason } : {})
          }
        })
        const updated = db
          .query<ActiviteDbRow, [string, string | null, number]>(
            `UPDATE activites SET statut = 'signale', modifie_le = ?, technique = ? WHERE id_activite = ? RETURNING *`
          )
          .get(now, nextTechniqueJson, row.id_activite)
        if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
        if (technique.id_conversation) {
          flagConversationActionRequired(db, technique.id_conversation, actorHandle, reason)
        }
        return rowToActivity(updated)
      }

      if (row.type === 'note' && parsed.operation === 'unreportAiNote') {
        if (!options?.isAdministrator) {
          throw new ActivitiesError('Réservé aux administrateurs', 'forbidden')
        }
        if (row.auteur !== DESKTOP_AGENT_ACTOR) {
          throw new ActivitiesError('Seule une note de l’assistant peut être rétablie', 'forbidden')
        }
        const now = activityTimestamp()
        const { signalement: _, ...restTechnique } = technique
        const nextTechniqueJson = serializeTechnique(restTechnique)
        const updated = db
          .query<ActiviteDbRow, [string, string | null, number]>(
            `UPDATE activites SET statut = NULL, modifie_le = ?, technique = ? WHERE id_activite = ? RETURNING *`
          )
          .get(now, nextTechniqueJson, row.id_activite)
        if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
        return rowToActivity(updated)
      }

      if (row.type === 'brouillon_ia') {
        const currentDetails = parseDetails('brouillon_ia', row.details)
        const now = activityTimestamp()
        if (parsed.operation === 'updateAiDraft') {
          if (row.statut === 'finalise') {
            throw new ActivitiesError('AI draft is finalized', 'conflict')
          }
          const nextContent = parsed.content !== undefined ? parsed.content : (row.contenu ?? '')
          const nextStatus = parsed.status ?? (row.statut as 'brouillon' | 'finalise')
          const originalContent =
            parsed.content !== undefined && currentDetails.contenu_original === undefined
              ? (row.contenu ?? '')
              : currentDetails.contenu_original
          const nextDetails = {
            ...currentDetails,
            ...(originalContent !== undefined ? { contenu_original: originalContent } : {})
          }
          const nextTechniqueJson = serializeTechnique({
            ...technique,
            modifie_par: actorHandle
          })
          const updated = db
            .query<ActiviteDbRow, [string, string, string, string, string | null, number]>(
              `UPDATE activites
               SET statut = ?, contenu = ?, details = ?, modifie_le = ?, technique = ?
               WHERE id_activite = ?
               RETURNING *`
            )
            .get(
              nextStatus,
              nextContent,
              JSON.stringify(nextDetails),
              now,
              nextTechniqueJson,
              row.id_activite
            )
          if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
          return rowToActivity(updated)
        }
        if (parsed.operation === 'evaluateAiDraft') {
          const nextDetails = {
            ...currentDetails,
            evaluation: {
              note: parsed.score,
              commentaire: parsed.comment ?? null,
              par: actorHandle,
              le: now
            }
          }
          const nextTechniqueJson = serializeTechnique({
            ...technique,
            modifie_par: actorHandle
          })
          const updated = db
            .query<ActiviteDbRow, [string, string, string | null, number]>(
              'UPDATE activites SET details = ?, modifie_le = ?, technique = ? WHERE id_activite = ? RETURNING *'
            )
            .get(JSON.stringify(nextDetails), now, nextTechniqueJson, row.id_activite)
          if (!updated) throw new ActivitiesError('Activity not found', 'not_found')
          return rowToActivity(updated)
        }
      }

      throw new ActivitiesError('Invalid patch operation', 'forbidden')
    }

    return db.transaction(apply).immediate()
  } finally {
    db.close()
  }
}

export function deleteActivity(
  actor: string,
  id: number,
  options?: { isAdministrator?: boolean }
): void {
  const actorHandle = toActorHandle(actor)
  const db = openDatastore()
  try {
    function remove() {
      const row = getActiviteRowWithDb(db, id)
      if (!row) throw new ActivitiesError('Activity not found', 'not_found')
      if (row.type === 'note' && row.auteur === DESKTOP_AGENT_ACTOR) {
        if (!options?.isAdministrator) throw new ActivitiesError('Forbidden', 'forbidden')
        db.run('DELETE FROM activites WHERE id_activite = ?', [row.id_activite])
        return
      }
      if (row.type === 'note' || row.type === 'tache') {
        if (row.auteur !== actorHandle) throw new ActivitiesError('Forbidden', 'forbidden')
        db.run('DELETE FROM activites WHERE id_activite = ?', [row.id_activite])
        return
      }
      if (row.type === 'brouillon_ia') {
        if (row.statut === 'finalise') {
          throw new ActivitiesError('AI draft is finalized', 'conflict')
        }
        db.run('DELETE FROM activites WHERE id_activite = ?', [row.id_activite])
        return
      }
      throw new ActivitiesError('Forbidden', 'forbidden')
    }
    db.transaction(remove).immediate()
  } finally {
    db.close()
  }
}
