import { type Context, Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { isAiWritableModule } from '../../shared/access'
import {
  ACTIVITY_MODULES,
  ACTIVITY_TYPES,
  type ActivityFeedSyncData,
  type ActivityModule,
  ACTOR_HANDLE_RE,
  actorToken,
  TASK_STATUSES
} from '../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../shared/agent-identity'
import {
  enqueueMentionReply,
  hasAgentMention,
  isMentionRunning
} from '../utils/activities/mention-runner'
import { listActivities as queryActivities, queryActivityFeed } from '../utils/activities/query'
import { assertTargetRefExists, getActivity } from '../utils/activities/rows'
import {
  ActivitiesError,
  ActivityPatchInputSchema,
  CreateActivityInputSchema,
  VmCreateActivityInputSchema
} from '../utils/activities/schema'
import {
  createActivity as insertActivity,
  deleteActivity as removeActivity,
  patchActivity as updateActivity
} from '../utils/activities/write'
import { type AuthContext, authenticate, type AuthEnv } from '../utils/authenticate-user'
import { activityModulesForUser, userCanWriteActivityModule } from '../utils/authorize-role'
import {
  canAccessCollaboratorActivityTarget,
  visibleCollaboratorResourceIds
} from '../utils/collaborator-access'
import { readDatastore } from '../utils/datastore-db'
import { jsonDomainError, parseJsonBody } from '../utils/http-body'
import { moduleActions } from '../utils/setup-store'
import {
  authorizeActivityGrantCall,
  extractBearerToken,
  resolveVmBearerGrant
} from '../utils/vm-registry'

const AuthorHandleListSchema = z
  .string()
  .default('')
  .transform((value) => [
    ...new Set(
      value
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
    )
  ])
  .pipe(z.array(z.string().regex(ACTOR_HANDLE_RE)))

export const ActivityFeedQuerySchema = z.object({
  authors: AuthorHandleListSchema,
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  inboxLimit: z.coerce.number().int().positive().max(500).default(50),
  authoredLimit: z.coerce.number().int().positive().max(500).default(50),
  tasksLimit: z.coerce.number().int().positive().max(500).default(50)
})

export const ListActivitiesQuerySchema = z
  .object({
    module: z.enum(ACTIVITY_MODULES).optional(),
    targetRef: z.string().trim().min(1).optional(),
    inbox: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    unreadOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    authors: z
      .string()
      .trim()
      .min(1)
      .transform((value) => [
        ...new Set(value.split(',').map((entry) => entry.trim().toLowerCase()))
      ])
      .pipe(z.array(z.string().regex(ACTOR_HANDLE_RE)).min(1))
      .optional(),
    id_client: z.string().trim().min(1).optional(),
    id_bail: z.string().trim().min(1).optional(),
    id_lot: z.string().trim().min(1).optional(),
    id_reclamation: z.string().trim().min(1).optional(),
    type: z.enum(ACTIVITY_TYPES).optional(),
    taskStatus: z.enum(TASK_STATUSES).optional(),
    assignee: z.enum(['me', 'other']).optional(),
    createdBy: z.enum(['me']).optional(),
    order: z.enum(['due_asc']).optional(),
    limit: z.coerce.number().int().positive().max(500).optional(),
    offset: z.coerce.number().int().nonnegative().optional()
  })
  .refine((value) => Boolean(value.module) === Boolean(value.targetRef), {
    message: 'module and targetRef must be provided together'
  })

export function etagForActivityFeed(data: ActivityFeedSyncData): string {
  return `"activity-feed-${Bun.hash(JSON.stringify(data)).toString(36)}"`
}

type FeedEtagCache = {
  version: string
  etags: Map<string, string>
}

let feedEtagCache: FeedEtagCache | null = null

function currentFeedEtags(version: string): Map<string, string> {
  if (!feedEtagCache || feedEtagCache.version !== version) {
    feedEtagCache = { version, etags: new Map() }
  }
  return feedEtagCache.etags
}

function resolveCollaboratorVisibility(
  db: ReturnType<typeof readDatastore>['db'],
  user: AuthContext['var']['user'],
  modules: readonly string[]
): Partial<Record<'collectes' | 'automatisations', string[]>> | undefined {
  if (user.isAdministrator) return undefined
  const scoped: Partial<Record<'collectes' | 'automatisations', string[]>> = {}
  if (modules.includes('collectes')) {
    scoped.collectes = visibleCollaboratorResourceIds(db, 'collectes', user)
  }
  if (modules.includes('automatisations')) {
    scoped.automatisations = visibleCollaboratorResourceIds(db, 'automatisations', user)
  }
  return Object.keys(scoped).length > 0 ? scoped : undefined
}

function syncActivityFeed(c: AuthContext) {
  const user = c.get('user')
  const actor = actorToken(user.email)

  const searchParams = new URL(c.req.url).searchParams
  const parsed = ActivityFeedQuerySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_query',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }

  const modules = activityModulesForUser(user)
  const { db, version } = readDatastore()
  const visibleTargetRefs = resolveCollaboratorVisibility(db, user, modules)
  const etags = currentFeedEtags(version)
  const feedKey = `${actor}|${user.isAdministrator ? 1 : 0}|${modules.join(',')}|${parsed.data.unreadOnly ? 1 : 0}|${parsed.data.inboxLimit}|${parsed.data.authoredLimit}|${parsed.data.tasksLimit}|${parsed.data.authors.join(',')}`
  const ifNoneMatch = c.req.header('If-None-Match')
  const cachedEtag = etags.get(feedKey)
  if (cachedEtag && ifNoneMatch === cachedEtag) {
    c.header('ETag', cachedEtag)
    c.header('Cache-Control', 'private, no-cache')
    return c.body(null, 304)
  }

  const data = queryActivityFeed(db, actor, {
    modules,
    visibleTargetRefs,
    authors: parsed.data.authors,
    unreadOnly: parsed.data.unreadOnly,
    inboxLimit: parsed.data.inboxLimit,
    authoredLimit: parsed.data.authoredLimit,
    tasksLimit: parsed.data.tasksLimit
  })
  const etag = etagForActivityFeed(data)
  if (etags.size >= 256) etags.clear()
  etags.set(feedKey, etag)
  c.header('ETag', etag)
  c.header('Cache-Control', 'private, no-cache')
  if (ifNoneMatch === etag) return c.body(null, 304)
  return c.json({ data })
}

function listActivities(c: AuthContext) {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const searchParams = new URL(c.req.url).searchParams
  const parsed = ListActivitiesQuerySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_query',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }
  const modules = activityModulesForUser(user)
  const { module, targetRef, unreadOnly, createdBy, ...options } = parsed.data
  if (module && !modules.includes(module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  const { db } = readDatastore()
  if (module && targetRef && !canAccessCollaboratorActivityTarget(db, module, targetRef, user)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  const visibleTargetRefs = resolveCollaboratorVisibility(db, user, modules)
  const data = queryActivities(actor, {
    ...options,
    module,
    targetRef,
    unreadOnly,
    createdBy,
    modules,
    visibleTargetRefs
  })
  const agentBusy = Boolean(module && targetRef && isMentionRunning(module, targetRef))
  return c.json({ data, agentBusy })
}

async function createVmActivity(c: Context) {
  const resolved = resolveVmBearerGrant(c)
  if (!resolved.ok) {
    return c.json({ error: { code: resolved.code, message: resolved.message } }, resolved.status)
  }
  const grant = resolved.grant.activity
  if (!grant) {
    return c.json(
      {
        error: {
          code: 'forbidden',
          message: 'Activity creation not authorized'
        }
      },
      403
    )
  }
  const parsed = await parseJsonBody(c, VmCreateActivityInputSchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  let module: ActivityModule
  let targetRef: string
  let noteIdempotencyKey: string | undefined

  if (grant.anchor) {
    if (
      (body.module !== undefined && body.module !== grant.anchor.module) ||
      (body.targetRef !== undefined && body.targetRef !== grant.anchor.targetRef)
    ) {
      return c.json(
        {
          error: {
            code: 'forbidden',
            message: 'Target not authorized for this anchored session'
          }
        },
        403
      )
    }
    module = grant.anchor.module
    targetRef = grant.anchor.targetRef
    noteIdempotencyKey = grant.anchor.noteIdempotencyKey
  } else {
    if (!body.module || !body.targetRef) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'module et targetRef requis'
          }
        },
        400
      )
    }
    if (!grant.allowedModules.has(body.module) || !isAiWritableModule(body.module)) {
      return c.json(
        {
          error: {
            code: 'forbidden',
            message: 'Module non autorisé pour la publication d’activités'
          }
        },
        403
      )
    }
    try {
      assertTargetRefExists(readDatastore().db, body.module, body.targetRef)
    } catch (error) {
      if (error instanceof ActivitiesError) return jsonDomainError(c, error)
      throw error
    }
    module = body.module
    targetRef = body.targetRef
  }

  if (body.type === 'tache') {
    const allowedTaskActions = moduleActions(module).dossier
    if (allowedTaskActions.length === 0) {
      return c.json(
        {
          error: {
            code: 'forbidden',
            message: 'Aucune action de tâche configurée pour ce module'
          }
        },
        403
      )
    }
    if (!allowedTaskActions.includes(body.subject)) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: `Action non autorisée : « ${body.subject} ». Actions autorisées : ${allowedTaskActions.join(', ')}`
          }
        },
        400
      )
    }
  }
  const quota = authorizeActivityGrantCall(grant, body.type)
  if (!quota.ok) {
    return c.json({ error: { code: quota.code, message: quota.message } }, quota.status)
  }
  const writeOptions = {
    conversationId: grant.provenance.convId,
    invokedBy: grant.invoker,
    ...(grant.provenance.automationId ? { automationId: grant.provenance.automationId } : {})
  }
  try {
    const created =
      body.type === 'note'
        ? insertActivity(
            DESKTOP_AGENT_ACTOR,
            {
              module,
              targetRef,
              type: 'note',
              content: body.content,
              ...(noteIdempotencyKey ? { idempotencyKey: noteIdempotencyKey } : {})
            },
            writeOptions
          )
        : insertActivity(
            DESKTOP_AGENT_ACTOR,
            {
              module,
              targetRef,
              type: 'tache',
              status: 'ouvert',
              subject: body.subject,
              dueOn: body.dueOn,
              assignees: body.assignees?.length ? body.assignees : [grant.invoker],
              content: body.content ?? null
            },
            writeOptions
          )
    return c.json({ data: { id: created.id, type: created.type } }, 201)
  } catch (error) {
    if (body.type === 'note') grant.notes = Math.max(0, grant.notes - 1)
    else grant.tasks = Math.max(0, grant.tasks - 1)
    if (error instanceof ActivitiesError) return jsonDomainError(c, error)
    if (error instanceof z.ZodError) {
      return c.json({ error: { code: 'invalid_body', message: error.message } }, 400)
    }
    throw error
  }
}

export async function createActivity(c: AuthContext) {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const parsed = await parseJsonBody(c, CreateActivityInputSchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  if (!userCanWriteActivityModule(user, parsed.data.module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  if (
    !canAccessCollaboratorActivityTarget(
      readDatastore().db,
      parsed.data.module,
      parsed.data.targetRef,
      user
    )
  ) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  try {
    const created = insertActivity(actor, parsed.data)
    if ((created.type === 'note' || created.type === 'tache') && hasAgentMention(created)) {
      void enqueueMentionReply(user, created).catch((error) => {
        console.error('[MENTION_RUNNER] Unexpected error:', error)
      })
    }
    return c.json({ data: created }, 201)
  } catch (error) {
    if (error instanceof ActivitiesError) return jsonDomainError(c, error)
    if (error instanceof z.ZodError) {
      return c.json({ error: { code: 'invalid_body', message: error.message } }, 400)
    }
    throw error
  }
}

const READ_ONLY_PATCH_OPERATIONS = new Set(['setMentionRead', 'setBoost', 'setBoostRead'])

export async function patchActivity(c: AuthContext) {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = getActivity(id.data)
  const allowedModules = activityModulesForUser(user)
  if (
    activity &&
    (!allowedModules.includes(activity.module) ||
      !canAccessCollaboratorActivityTarget(
        readDatastore().db,
        activity.module,
        activity.targetRef,
        user
      ))
  ) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  const parsed = await parseJsonBody(c, ActivityPatchInputSchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  if (
    activity &&
    !READ_ONLY_PATCH_OPERATIONS.has(parsed.data.operation) &&
    !userCanWriteActivityModule(user, activity.module)
  ) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  const hadAgentMention = Boolean(
    activity && (activity.type === 'note' || activity.type === 'tache') && hasAgentMention(activity)
  )
  try {
    const data = updateActivity(actor, id.data, parsed.data, {
      isAdministrator: user.isAdministrator
    })
    if (
      (parsed.data.operation === 'editNote' || parsed.data.operation === 'updateTask') &&
      !hadAgentMention &&
      hasAgentMention(data)
    ) {
      void enqueueMentionReply(user, data).catch((error) => {
        console.error('[MENTION_RUNNER] Unexpected error:', error)
      })
    }
    return c.json({ data })
  } catch (error) {
    if (error instanceof ActivitiesError) return jsonDomainError(c, error)
    throw error
  }
}

export function deleteActivity(c: AuthContext) {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = getActivity(id.data)
  if (
    activity &&
    (!userCanWriteActivityModule(user, activity.module) ||
      !canAccessCollaboratorActivityTarget(
        readDatastore().db,
        activity.module,
        activity.targetRef,
        user
      ))
  ) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  try {
    removeActivity(actor, id.data, { isAdministrator: user.isAdministrator })
    return c.json({ data: { deleted: true } })
  } catch (error) {
    if (error instanceof ActivitiesError) return jsonDomainError(c, error)
    throw error
  }
}

export const activities = new Hono<AuthEnv>()

const authenticateOrVmBearer = createMiddleware<AuthEnv>(async (c, next) => {
  if (extractBearerToken(c.req.header('authorization')) === null) return authenticate(c, next)
  return createVmActivity(c)
})

activities.get('/feed', authenticate, syncActivityFeed)
activities.get('/', authenticate, listActivities)
activities.post('/', authenticateOrVmBearer, createActivity)
activities.patch('/:id', authenticate, patchActivity)
activities.delete('/:id', authenticate, deleteActivity)
