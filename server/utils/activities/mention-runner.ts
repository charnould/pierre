import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { type Activity, type ActivityModule, actorToken } from '../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../shared/agent-identity'
import type { User } from '../_schema'
import { activityModulesForUser, userCanAccessModule } from '../authorize-role'
import { streamCopilot } from '../copilot-agent'
import { readDatastore } from '../datastore-db'
import { appendMentionReply, initMentionConversation } from '../handle-conversation'
import { datastorePaths } from '../paths'
import { moduleActions, moduleInstructions } from '../setup-store'
import { providerFingerprint } from '../smolvm'
import {
  destroyVm,
  type TimelineGrantSpec,
  vmActivityGrantCounts,
  type VmGrantSpec
} from '../vm-registry'
import { parseTechnique } from './rows'
import { ActivitiesError } from './schema'
import { createActivity } from './write'

const MAX_CONCURRENT_MENTIONS = 4
const MAX_NOTES_PER_MENTION = 1
const MAX_TASKS_PER_MENTION = 5
const RECENT_ACTIVITIES_FALLBACK_LIMIT = 10

export type MentionRunnerDeps = {
  stream: typeof streamCopilot
  destroyVm: typeof destroyVm
  providerFingerprint: typeof providerFingerprint
  getActivityCounts: typeof vmActivityGrantCounts
}

const defaultDeps: MentionRunnerDeps = {
  stream: streamCopilot,
  destroyVm,
  providerFingerprint,
  getActivityCounts: vmActivityGrantCounts
}

const inFlightIds = new Set<number>()
const runningByDossier = new Map<string, number>()
const dossierChains = new Map<string, Promise<void>>()

let activeSlots = 0
const slotWaiters: Array<() => void> = []

const acquireSlot = async (): Promise<void> => {
  if (activeSlots < MAX_CONCURRENT_MENTIONS) {
    activeSlots += 1
    return
  }
  await new Promise<void>((resolve) => {
    slotWaiters.push(resolve)
  })
  activeSlots += 1
}

const releaseSlot = (): void => {
  activeSlots = Math.max(0, activeSlots - 1)
  slotWaiters.shift()?.()
}

const dossierKey = (module: ActivityModule, targetRef: string): string => `${module}:${targetRef}`

export const hasAgentMention = (activity: Activity): boolean =>
  activity.mentions.some((mention) => mention.actor === DESKTOP_AGENT_ACTOR)

export const isMentionRunning = (module: ActivityModule, targetRef: string): boolean =>
  (runningByDossier.get(dossierKey(module, targetRef)) ?? 0) > 0

const resolveClientLeaseIds = (idClient: string): string[] => {
  const { db } = readDatastore()
  const cols = new Set(
    db
      .query<{ name: string }, []>('PRAGMA table_info("baux")')
      .all()
      .map((row) => row.name)
  )
  if (!cols.has('id_bail') || !cols.has('id_client')) return []
  return db
    .query<{ id_bail: string | null }, [string]>(
      'SELECT DISTINCT id_bail FROM baux WHERE id_client = ? AND id_bail IS NOT NULL'
    )
    .all(idClient)
    .map((row) => row.id_bail?.trim() ?? '')
    .filter((id) => id.length > 0)
}

const buildTimelineGrant = (user: User, activity: Activity): TimelineGrantSpec | undefined => {
  const allowedLeaseIds = new Set<string>()
  const allowedReclamationIds = new Set<string>()
  const allowedLotIds = new Set<string>()

  if (activity.id_reclamation) allowedReclamationIds.add(activity.id_reclamation)
  if (activity.id_lot) allowedLotIds.add(activity.id_lot)
  if (activity.id_bail) allowedLeaseIds.add(activity.id_bail)
  if (activity.id_client) {
    for (const id of resolveClientLeaseIds(activity.id_client)) allowedLeaseIds.add(id)
  }

  if (allowedLeaseIds.size === 0 && allowedReclamationIds.size === 0 && allowedLotIds.size === 0) {
    return undefined
  }
  return {
    ...(allowedLeaseIds.size > 0 ? { allowedLeaseIds } : {}),
    ...(allowedReclamationIds.size > 0 ? { allowedReclamationIds } : {}),
    ...(allowedLotIds.size > 0 ? { allowedLotIds } : {}),
    allowLedger: userCanAccessModule(user, 'repayment'),
    allowedContexts: new Set(activityModulesForUser(user))
  }
}

const recentDossierActivitiesExcerpt = (module: ActivityModule, targetRef: string): string => {
  const { db } = readDatastore()
  const rows = db
    .query<
      {
        type: string
        date_heure: string
        auteur: string
        statut: string | null
        objet: string | null
        contenu: string | null
        echeance_le: string | null
      },
      [string, string, number]
    >(
      `SELECT type, date_heure, auteur, statut, objet, contenu, echeance_le
       FROM activites
       WHERE module = ? AND id_dossier = ?
         AND type IN ('note', 'tache')
         AND COALESCE(statut, '') != 'signale'
       ORDER BY date_heure DESC, id_activite DESC
       LIMIT ?`
    )
    .all(module, targetRef, RECENT_ACTIVITIES_FALLBACK_LIMIT)
  if (rows.length === 0) return 'Aucune activité récente sur ce dossier.'
  return rows
    .reverse()
    .map((row) => {
      const meta = [
        row.date_heure,
        row.type,
        row.auteur,
        row.statut ? `statut=${row.statut}` : null,
        row.echeance_le ? `echeance=${row.echeance_le}` : null
      ]
        .filter(Boolean)
        .join(' · ')
      const body = [row.objet, row.contenu].filter(Boolean).join(' — ')
      return `- [${meta}] ${body}`
    })
    .join('\n')
}

const timelineCommandsFor = (activity: Activity, grant: TimelineGrantSpec): string[] => {
  const commands: string[] = []
  if (activity.module === 'relocation' && activity.id_lot) {
    commands.push(`timeline lot ${activity.id_lot}`)
  }
  if (activity.id_reclamation) {
    commands.push(`timeline reclamation ${activity.id_reclamation}`)
  }
  if (activity.id_bail) {
    commands.push(`timeline bail ${activity.id_bail}${grant.allowLedger ? ' --comptes' : ''}`)
  } else if (activity.module !== 'relocation' && !activity.id_reclamation && activity.id_lot) {
    commands.push(`timeline lot ${activity.id_lot}`)
  } else if (commands.length === 0 && grant.allowedLeaseIds?.size) {
    const firstLease = [...grant.allowedLeaseIds][0]
    if (firstLease) {
      commands.push(`timeline bail ${firstLease}${grant.allowLedger ? ' --comptes' : ''}`)
    }
  }
  return commands
}

const buildMentionUserPrompt = (input: {
  activity: Activity
  invoker: string
  timelineGrant: TimelineGrantSpec | undefined
  allowedTaskActions: readonly string[]
}): string => {
  const { activity, invoker, timelineGrant, allowedTaskActions } = input
  const triggerBody = [
    activity.subject ? `Objet : ${activity.subject}` : null,
    activity.content ? `Contenu : ${activity.content}` : null
  ]
    .filter(Boolean)
    .join('\n')

  const contextSection = timelineGrant
    ? [
        '## Contexte dossier (`timeline`)',
        'Exécute en priorité :',
        ...timelineCommandsFor(activity, timelineGrant).map((cmd) => `- \`${cmd}\``)
      ].join('\n')
    : [
        '## Activités récentes du dossier',
        recentDossierActivitiesExcerpt(activity.module, activity.targetRef)
      ].join('\n')

  const actionsSection =
    allowedTaskActions.length > 0
      ? [
          '## Actions de tâche autorisées (`activite tache --action`)',
          ...allowedTaskActions.map((action) => `- ${action}`)
        ].join('\n')
      : '## Actions de tâche autorisées\nAucune action de tâche n’est configurée pour ce module : publie uniquement une note via `activite note`.'

  return [
    `Module : ${activity.module}`,
    `Dossier : ${activity.targetRef}`,
    `Collaborateur : ${invoker}`,
    `Activité déclencheuse (${activity.type}, #${activity.id}) :`,
    triggerBody || '(vide)',
    '',
    contextSection,
    '',
    actionsSection
  ].join('\n')
}

const countMentionOutputs = (
  module: ActivityModule,
  targetRef: string,
  convId: string
): { notes: number; tasks: number } => {
  const { db } = readDatastore()
  const rows = db
    .query<{ type: string; technique: string | null }, [string, string]>(
      `SELECT type, technique
       FROM activites
       WHERE module = ? AND id_dossier = ? AND auteur = '@agent' AND type IN ('note', 'tache')
       ORDER BY date_heure DESC, id_activite DESC
       LIMIT 20`
    )
    .all(module, targetRef)
  let notes = 0
  let tasks = 0
  for (const row of rows) {
    try {
      if (parseTechnique(row.technique).id_conversation !== convId) continue
      if (row.type === 'note') notes += 1
      else if (row.type === 'tache') tasks += 1
    } catch {
      // ignore malformed row
    }
  }
  return { notes, tasks }
}

const ensureInvokerMention = (text: string, invoker: string): string => {
  const trimmed = text.trim()
  if (trimmed.toLowerCase().includes(invoker.toLowerCase())) return trimmed
  return `${invoker} ${trimmed}`
}

const publishFallbackNote = (
  activity: Activity,
  invoker: string,
  convId: string,
  text: string
): void => {
  try {
    createActivity(
      DESKTOP_AGENT_ACTOR,
      {
        module: activity.module,
        targetRef: activity.targetRef,
        type: 'note',
        content: ensureInvokerMention(text, invoker),
        idempotencyKey: `mention:${activity.id}:note`
      },
      { conversationId: convId }
    )
  } catch (error) {
    if (error instanceof ActivitiesError && error.code === 'conflict') return
    console.warn('[MENTION_RUNNER] Failed to publish fallback note:', error)
  }
}

const resolveMentionBrain = (
  module: ActivityModule
): { knowledgeProfileId: string; moduleInstructions: string | null } => {
  const preferredProfile =
    module === 'reclamations'
      ? 'replies'
      : module === 'impayes'
        ? 'repayment'
        : module === 'relocation'
          ? 'relocation'
          : module === 'assurances'
            ? 'insurance'
            : module === 'automatisations'
              ? 'report'
              : '_base'
  const knowledgeRoot = datastorePaths().knowledge
  const hasPreferred = existsSync(join(knowledgeRoot, preferredProfile, 'db.sqlite'))
  const hasBase = existsSync(join(knowledgeRoot, '_base', 'db.sqlite'))
  const knowledgeProfileId = hasPreferred || !hasBase ? preferredProfile : '_base'
  return {
    knowledgeProfileId,
    moduleInstructions: moduleInstructions(module)
  }
}

export const enqueueMentionReply = (
  user: User,
  activity: Activity,
  deps: Partial<MentionRunnerDeps> = {}
): Promise<void> => {
  const resolvedDeps: MentionRunnerDeps = { ...defaultDeps, ...deps }

  if (activity.author === DESKTOP_AGENT_ACTOR) return Promise.resolve()
  if (resolvedDeps.providerFingerprint() === null) {
    console.log(
      `[MENTION_RUNNER] Skipped activity=${activity.id} (${activity.module}:${activity.targetRef}): no LLM provider configured`
    )
    return Promise.resolve()
  }
  if (inFlightIds.has(activity.id)) return Promise.resolve()

  inFlightIds.add(activity.id)
  const key = dossierKey(activity.module, activity.targetRef)
  runningByDossier.set(key, (runningByDossier.get(key) ?? 0) + 1)

  const prev = dossierChains.get(key) ?? Promise.resolve()
  const run = prev
    .catch(() => {})
    .then(async () => {
      await acquireSlot()
      const convId = Bun.randomUUIDv7()
      const invoker = actorToken(user.email)
      const brain = resolveMentionBrain(activity.module)
      console.log(
        `[MENTION_RUNNER] Enqueue activity=${activity.id} module=${activity.module} target=${activity.targetRef} profile=${brain.knowledgeProfileId}`
      )
      const timelineGrant = buildTimelineGrant(user, activity)
      const allowedTaskActions = [...moduleActions(activity.module).dossier]
      const vmGrant: VmGrantSpec = {
        ...(timelineGrant ? { timeline: timelineGrant } : {}),
        activity: {
          module: activity.module,
          targetRef: activity.targetRef,
          invoker,
          sourceActivityId: activity.id,
          convId,
          allowedTaskActions,
          maxNotes: MAX_NOTES_PER_MENTION,
          maxTasks: MAX_TASKS_PER_MENTION
        }
      }
      const userMessage = buildMentionUserPrompt({
        activity,
        invoker,
        timelineGrant,
        allowedTaskActions
      })

      initMentionConversation({
        convId,
        userEmail: user.email,
        userMessage
      })

      let finalText = ''
      let assistantSummary = '(réponse publiée dans la frise)'
      try {
        for await (const chunk of resolvedDeps.stream(
          convId,
          'mention',
          userMessage,
          undefined,
          undefined,
          undefined,
          undefined,
          {
            knowledgeProfileId: brain.knowledgeProfileId,
            moduleInstructions: brain.moduleInstructions,
            vmGrant,
            usage: {
              operation: 'mention',
              userEmail: user.email,
              module: activity.module
            }
          }
        )) {
          if (chunk.type === 'done') finalText = chunk.fullContent
        }

        const counts =
          resolvedDeps.getActivityCounts(convId) ??
          countMentionOutputs(activity.module, activity.targetRef, convId)

        if (counts.notes === 0 && counts.tasks === 0) {
          const fallback =
            finalText.trim() || 'Je n’ai pas pu formuler de réponse exploitable pour cette demande.'
          publishFallbackNote(activity, invoker, convId, fallback)
        }
        assistantSummary = finalText.trim() || '(réponse publiée dans la frise)'
      } catch (error) {
        console.warn(`[MENTION_RUNNER] Mention run failed (activity=${activity.id}):`, error)
        const counts =
          resolvedDeps.getActivityCounts(convId) ??
          countMentionOutputs(activity.module, activity.targetRef, convId)
        if (counts.notes === 0) {
          publishFallbackNote(
            activity,
            invoker,
            convId,
            'Je n’ai pas pu traiter votre demande pour le moment.'
          )
        }
        assistantSummary = 'Erreur lors du traitement de la mention.'
      } finally {
        try {
          appendMentionReply({ convId, assistantMessage: assistantSummary })
        } catch (error) {
          console.warn('[MENTION_RUNNER] Failed to append mention reply:', error)
        }
        await resolvedDeps.destroyVm(convId).catch((error) => {
          console.warn('[MENTION_RUNNER] Failed to destroy VM:', error)
        })
        releaseSlot()
      }
    })
    .finally(() => {
      inFlightIds.delete(activity.id)
      const remaining = (runningByDossier.get(key) ?? 1) - 1
      if (remaining <= 0) runningByDossier.delete(key)
      else runningByDossier.set(key, remaining)
      if (dossierChains.get(key) === run) dossierChains.delete(key)
    })

  dossierChains.set(key, run)
  return run
}
