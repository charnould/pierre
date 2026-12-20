import { type Context, Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import {
  ACTIVITY_MODULES,
  ACTIVITY_TYPES,
  type ActivityFeedSyncData,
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
import { listActivities as queryActivities } from '../utils/activities/query'
import { getActivity } from '../utils/activities/rows'
import {
  ActivitiesError,
  ActivityPatchInput,
  CreateActivityInput,
  VmCreateActivityInput
} from '../utils/activities/schema'
import {
  createActivity as insertActivity,
  deleteActivity as removeActivity,
  patchActivity as updateActivity
} from '../utils/activities/write'
import { type AuthContext, authenticate, type AuthEnv } from '../utils/authenticate-user'
import { activityModulesForUser, userCanWriteActivityModule } from '../utils/authorize-role'
import { readDatastore } from '../utils/datastore-db'
import { readJsonBody } from '../utils/http-body'
import {
  authorizeActivityGrantCall,
  extractBearerToken,
  resolveVmBearerGrant
} from '../utils/vm-registry'

const AuthorHandleList = z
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

export const ActivityFeedQuery = z.object({
  authors: AuthorHandleList,
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  inboxLimit: z.coerce.number().int().positive().max(500).default(50),
  authoredLimit: z.coerce.number().int().positive().max(500).default(50)
})

export const ListActivitiesQuery = z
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

export const etagForActivityFeed = (data: ActivityFeedSyncData): string =>
  `"activity-feed-${Bun.hash(JSON.stringify(data)).toString(36)}"`

type FeedEtagCache = {
  version: string
  etags: Map<string, string>
}

let feedEtagCache: FeedEtagCache | null = null

const currentFeedEtags = (version: string): Map<string, string> => {
  if (!feedEtagCache || feedEtagCache.version !== version) {
    feedEtagCache = { version, etags: new Map() }
  }
  return feedEtagCache.etags
}

const activityErrorResponse = (c: Context, error: ActivitiesError) => {
  const status =
    error.code === 'not_found'
      ? 404
      : error.code === 'forbidden'
        ? 403
        : error.code === 'conflict'
          ? 409
          : 400
  return c.json({ error: { code: error.code, message: error.message } }, status)
}

const syncActivityFeed = (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)

  const searchParams = new URL(c.req.url).searchParams
  const parsed = ActivityFeedQuery.safeParse(Object.fromEntries(searchParams))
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
  const { version } = readDatastore()
  const etags = currentFeedEtags(version)
  const feedKey = `${actor}|${modules.join(',')}|${parsed.data.unreadOnly ? 1 : 0}|${parsed.data.inboxLimit}|${parsed.data.authoredLimit}|${parsed.data.authors.join(',')}`
  const ifNoneMatch = c.req.header('If-None-Match')
  const cachedEtag = etags.get(feedKey)
  if (cachedEtag && ifNoneMatch === cachedEtag) {
    c.header('ETag', cachedEtag)
    c.header('Cache-Control', 'private, no-cache')
    return c.body(null, 304)
  }

  const data: ActivityFeedSyncData = {
    notifications: queryActivities(actor, {
      modules,
      inbox: true,
      unreadOnly: parsed.data.unreadOnly,
      limit: parsed.data.inboxLimit,
      offset: 0
    }),
    authored:
      parsed.data.authors.length === 0
        ? []
        : queryActivities(actor, {
            modules,
            authors: parsed.data.authors,
            limit: parsed.data.authoredLimit,
            offset: 0
          })
  }
  const etag = etagForActivityFeed(data)
  if (etags.size >= 256) etags.clear()
  etags.set(feedKey, etag)
  c.header('ETag', etag)
  c.header('Cache-Control', 'private, no-cache')
  if (ifNoneMatch === etag) return c.body(null, 304)
  return c.json({ data })
}

const listActivities = (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const searchParams = new URL(c.req.url).searchParams
  const parsed = ListActivitiesQuery.safeParse(Object.fromEntries(searchParams))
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
  const data = queryActivities(actor, {
    ...options,
    module,
    targetRef,
    unreadOnly,
    createdBy,
    modules
  })
  const agentBusy = Boolean(module && targetRef && isMentionRunning(module, targetRef))
  return c.json({ data, agentBusy })
}

const createVmActivity = async (c: Context) => {
  const resolved = resolveVmBearerGrant(c)
  if (!resolved.ok) {
    return c.json({ error: { code: resolved.code, message: resolved.message } }, resolved.status)
  }
  const grant = resolved.grant.activity
  if (!grant) {
    return c.json(
      { error: { code: 'forbidden', message: 'Activity creation not authorized' } },
      403
    )
  }
  const raw = await readJsonBody(c, 'Invalid JSON body')
  if (!raw.ok) return raw.response
  const parsed = VmCreateActivityInput.safeParse(raw.data)
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_body',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }
  const body = parsed.data
  if (body.type === 'tache') {
    if (grant.allowedTaskActions.length === 0) {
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
    if (!grant.allowedTaskActions.includes(body.subject)) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: `Action non autorisée : « ${body.subject} ». Actions autorisées : ${grant.allowedTaskActions.join(', ')}`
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
  try {
    const created =
      body.type === 'note'
        ? insertActivity(
            DESKTOP_AGENT_ACTOR,
            {
              module: grant.module,
              targetRef: grant.targetRef,
              type: 'note',
              content: body.content,
              idempotencyKey: `mention:${grant.sourceActivityId}:note`
            },
            { conversationId: grant.convId }
          )
        : insertActivity(
            DESKTOP_AGENT_ACTOR,
            {
              module: grant.module,
              targetRef: grant.targetRef,
              type: 'tache',
              status: 'ouvert',
              subject: body.subject,
              dueOn: body.dueOn,
              assignees: body.assignees?.length ? body.assignees : [grant.invoker],
              content: body.content ?? null
            },
            { conversationId: grant.convId }
          )
    return c.json({ data: { id: created.id, type: created.type } }, 201)
  } catch (error) {
    if (body.type === 'note') grant.notes = Math.max(0, grant.notes - 1)
    else grant.tasks = Math.max(0, grant.tasks - 1)
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    if (error instanceof z.ZodError) {
      return c.json({ error: { code: 'invalid_body', message: error.message } }, 400)
    }
    throw error
  }
}

export const createActivity = async (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const raw = await readJsonBody(c, 'Invalid JSON body')
  if (!raw.ok) return raw.response
  const parsed = CreateActivityInput.safeParse(raw.data)
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_body',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }
  if (!userCanWriteActivityModule(user, parsed.data.module)) {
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
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    if (error instanceof z.ZodError) {
      return c.json({ error: { code: 'invalid_body', message: error.message } }, 400)
    }
    throw error
  }
}

const READ_ONLY_PATCH_OPERATIONS = new Set(['setMentionRead', 'setBoost', 'setBoostRead'])

export const patchActivity = async (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = getActivity(id.data)
  const allowedModules = activityModulesForUser(user)
  if (activity && !allowedModules.includes(activity.module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  const raw = await readJsonBody(c, 'Invalid JSON body')
  if (!raw.ok) return raw.response
  const parsed = ActivityPatchInput.safeParse(raw.data)
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'invalid_body',
          message: parsed.error.issues.map((issue) => issue.message).join('; ')
        }
      },
      400
    )
  }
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
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    throw error
  }
}

export const deleteActivity = (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = getActivity(id.data)
  if (activity && !userCanWriteActivityModule(user, activity.module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  try {
    removeActivity(actor, id.data, { isAdministrator: user.isAdministrator })
    return c.json({ data: { deleted: true } })
  } catch (error) {
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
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
