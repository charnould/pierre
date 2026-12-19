import { Hono } from 'hono'
import { z } from 'zod'

import {
  ACTIVITY_MODULES,
  ACTIVITY_TYPES,
  type ActivityFeedSyncData,
  ACTOR_HANDLE_RE,
  actorToken,
  TASK_STATUSES
} from '../../shared/activities'
import { list_activities } from '../utils/activities/query'
import { get_activity } from '../utils/activities/rows'
import {
  ActivitiesError,
  ActivityPatchInput,
  CreateActivityInput
} from '../utils/activities/schema'
import { create_activity, delete_activity, patch_activity } from '../utils/activities/write'
import { type AuthContext, authenticate, type AuthEnv } from '../utils/authenticate-user'
import { activityModulesForUser, userCanWriteActivityModule } from '../utils/authorize-role'
import { readDatastore } from '../utils/datastore-db'
import { readJsonBody } from '../utils/http-body'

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

const activityErrorResponse = (c: AuthContext, error: ActivitiesError) => {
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

const syncActivityFeed = async (c: AuthContext) => {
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
    notifications: list_activities(actor, {
      modules,
      inbox: true,
      unreadOnly: parsed.data.unreadOnly,
      limit: parsed.data.inboxLimit,
      offset: 0
    }),
    authored:
      parsed.data.authors.length === 0
        ? []
        : list_activities(actor, {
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

const listActivities = async (c: AuthContext) => {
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
  const data = list_activities(actor, {
    ...options,
    module,
    targetRef,
    unreadOnly,
    createdBy,
    modules
  })
  return c.json({ data })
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
    return c.json({ data: create_activity(actor, parsed.data) }, 201)
  } catch (error) {
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    if (error instanceof z.ZodError) {
      return c.json({ error: { code: 'invalid_body', message: error.message } }, 400)
    }
    throw error
  }
}

export const patchActivity = async (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = get_activity(id.data)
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
  try {
    const data = patch_activity(actor, id.data, parsed.data)
    return c.json({ data })
  } catch (error) {
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    throw error
  }
}

export const deleteActivity = async (c: AuthContext) => {
  const user = c.get('user')
  const actor = actorToken(user.email)
  const id = z.coerce.number().int().positive().safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Activity id required' } }, 400)
  }
  const activity = get_activity(id.data)
  const allowedModules = activityModulesForUser(user)
  if (activity && !allowedModules.includes(activity.module)) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }
  try {
    delete_activity(actor, id.data)
    return c.json({ data: { deleted: true } })
  } catch (error) {
    if (error instanceof ActivitiesError) return activityErrorResponse(c, error)
    throw error
  }
}

export const activities = new Hono<AuthEnv>()

activities.use('*', authenticate)
activities.get('/feed', syncActivityFeed)
activities.get('/', listActivities)
activities.post('/', createActivity)
activities.patch('/:id', patchActivity)
activities.delete('/:id', deleteActivity)
