import { type Activity, type ActivityModule, actorToken } from '../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../shared/agent-identity'
import type { User } from '../_schema'
import { prepareAiSession } from '../ai-access'
import { streamCopilot } from '../copilot-agent'
import { readDatastore } from '../datastore-db'
import { appendMentionReply, initMentionConversation } from '../handle-conversation'
import { moduleActions, moduleInstructions } from '../setup-store'
import { providerFingerprint } from '../smolvm'
import { destroyVm, vmActivityGrantCounts } from '../vm-registry'
import { parseTechnique } from './rows'
import { ActivitiesError } from './schema'
import { createActivity } from './write'

const MAX_CONCURRENT_MENTIONS = 4
const RECENT_ACTIVITIES_FALLBACK_LIMIT = 10

export type MentionRunnerDeps = {
  stream: typeof streamCopilot
  destroyVm: typeof destroyVm
  providerFingerprint: typeof providerFingerprint
  getActivityCounts: typeof vmActivityGrantCounts
  prepareSession: typeof prepareAiSession
}

const defaultDeps: MentionRunnerDeps = {
  stream: streamCopilot,
  destroyVm,
  providerFingerprint,
  getActivityCounts: vmActivityGrantCounts,
  prepareSession: prepareAiSession
}

const inFlightIds = new Set<number>()
const runningByDossier = new Map<string, number>()
const dossierChains = new Map<string, Promise<void>>()

let activeSlots = 0
const slotWaiters: Array<() => void> = []

async function acquireSlot(): Promise<void> {
  if (activeSlots < MAX_CONCURRENT_MENTIONS) {
    activeSlots += 1
    return
  }
  await new Promise<void>((resolve) => {
    slotWaiters.push(resolve)
  })
}

function releaseSlot(): void {
  const next = slotWaiters.shift()
  if (next) {
    next()
    return
  }
  activeSlots = Math.max(0, activeSlots - 1)
}

function dossierKey(module: ActivityModule, targetRef: string): string {
  return `${module}:${targetRef}`
}

export function hasAgentMention(activity: Activity): boolean {
  return activity.mentions.some((mention) => mention.actor === DESKTOP_AGENT_ACTOR)
}

export function isMentionRunning(module: ActivityModule, targetRef: string): boolean {
  return (runningByDossier.get(dossierKey(module, targetRef)) ?? 0) > 0
}

function recentDossierActivitiesExcerpt(module: ActivityModule, targetRef: string): string {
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
    .toReversed()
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

function buildMentionUserPrompt(input: {
  activity: Activity
  invoker: string
  hasPreloadedDossier: boolean
  inlineDossier: boolean
  allowedTaskActions: readonly string[]
}): string {
  const { activity, invoker, hasPreloadedDossier, inlineDossier, allowedTaskActions } = input
  const triggerBody = [
    activity.subject ? `Objet : ${activity.subject}` : null,
    activity.content ? `Contenu : ${activity.content}` : null
  ]
    .filter(Boolean)
    .join('\n')

  const contextSection = hasPreloadedDossier
    ? inlineDossier
      ? '## Contexte dossier\nLa chronologie du dossier courant est préchargée dans `<dossier>` ci-dessus. Utilise `timeline` uniquement pour consulter d’autres dossiers liés.'
      : '## Contexte dossier\nLa chronologie du dossier courant est préchargée dans `/work/dossier.json` (lis-la avec `read` ou `jq`). Utilise `timeline` uniquement pour consulter d’autres dossiers liés.'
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

function countMentionOutputs(
  module: ActivityModule,
  targetRef: string,
  convId: string
): { notes: number; tasks: number } {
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

function ensureInvokerMention(text: string, invoker: string): string {
  const trimmed = text.trim()
  if (trimmed.toLowerCase().includes(invoker.toLowerCase())) return trimmed
  return `${invoker} ${trimmed}`
}

function publishFallbackNote(
  activity: Activity,
  invoker: string,
  convId: string,
  text: string
): void {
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
      { conversationId: convId, invokedBy: invoker }
    )
  } catch (error) {
    if (error instanceof ActivitiesError && error.code === 'conflict') return
    console.warn('[MENTION_RUNNER] Failed to publish fallback note:', error)
  }
}

export function enqueueMentionReply(
  user: User,
  activity: Activity,
  deps: Partial<MentionRunnerDeps> = {}
): Promise<void> {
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
      let conversationInitialized = false
      let finalText = ''
      let assistantSummary = '(réponse publiée dans la frise)'
      try {
        const session = resolvedDeps.prepareSession({
          convId,
          surface: { kind: 'mention', activity },
          caller: { kind: 'staff', user }
        })
        console.log(
          `[MENTION_RUNNER] Enqueue activity=${activity.id} module=${activity.module} target=${activity.targetRef} projection=${session.projection.projectionKey}`
        )
        const allowedTaskActions = [...moduleActions(activity.module).dossier]
        const userMessage = buildMentionUserPrompt({
          activity,
          invoker,
          hasPreloadedDossier: session.dossierJson !== null,
          inlineDossier: session.inlineDossier,
          allowedTaskActions
        })

        initMentionConversation({
          convId,
          userEmail: user.email,
          userMessage
        })
        conversationInitialized = true

        for await (const chunk of resolvedDeps.stream(convId, 'mention', userMessage, {
          session,
          moduleInstructions: moduleInstructions(activity.module),
          usage: {
            operation: 'mention',
            userEmail: user.email,
            module: activity.module
          }
        })) {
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
        if (conversationInitialized) {
          try {
            appendMentionReply({ convId, assistantMessage: assistantSummary })
          } catch (error) {
            console.warn('[MENTION_RUNNER] Failed to append mention reply:', error)
          }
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
