import type { Database } from 'bun:sqlite'

import {
  type ActivityFeedSyncData,
  type ActivityListItem,
  type ActivityModule,
  actorToken,
  mentionOf,
  type TeamInteractions
} from '../../../shared/activities'
import { readDatastore } from '../datastore-db'
import { type ActiviteDbRow, parseTechnique, rowToActivity } from './rows'
import type { ListActivitiesOptions } from './schema'

function toActorHandle(actor: string): string {
  return actor.startsWith('@') ? actor.trim().toLowerCase() : actorToken(actor)
}

function extractReactions(interactions: TeamInteractions | undefined): Record<string, string> {
  const map: Record<string, string> = {}
  if (!interactions) return map
  for (const [actor, state] of Object.entries(interactions)) {
    if (state.reaction) map[actor] = state.reaction
  }
  return map
}

function toListItem(row: ActiviteDbRow, viewerHandle: string): ActivityListItem {
  const technique = parseTechnique(row.technique)
  const activity = rowToActivity(row, technique)
  const interactions = technique.interactions
  const myState = interactions?.[viewerHandle]
  return {
    ...activity,
    my: mentionOf(activity.mentions, viewerHandle),
    read: myState?.date_heure_lecture != null,
    reaction: myState?.reaction ?? null,
    reactions: extractReactions(interactions)
  }
}

function appendVisibilityConditions(
  conditions: string[],
  params: Array<string | number>,
  visibleTargetRefs?: Partial<Record<'collectes' | 'automatisations', string[]>>
): void {
  if (!visibleTargetRefs) return
  for (const mod of ['collectes', 'automatisations'] as const) {
    const ids = visibleTargetRefs[mod]
    if (ids === undefined) continue
    if (ids.length === 0) {
      conditions.push('module != ?')
      params.push(mod)
    } else {
      conditions.push(`(module != ? OR id_dossier IN (${ids.map(() => '?').join(', ')}))`)
      params.push(mod, ...ids)
    }
  }
}

function listInbox(
  db: Database,
  viewerHandle: string,
  options: ListActivitiesOptions
): ActivityListItem[] {
  if (options.modules && options.modules.length === 0) return []

  const conditions: string[] = [
    'technique IS NOT NULL',
    `(instr(technique, ?) > 0 OR (auteur = ? AND instr(technique, '"reaction":') > 0))`
  ]
  const params: Array<string | number> = [`"${viewerHandle}":`, viewerHandle]

  if (options.modules) {
    conditions.push(`module IN (${options.modules.map(() => '?').join(', ')})`)
    params.push(...options.modules)
  }
  if (options.module) {
    conditions.push('module = ?')
    params.push(options.module)
  }
  if (options.targetRef) {
    conditions.push('id_dossier = ?')
    params.push(options.targetRef)
  }
  appendVisibilityConditions(conditions, params, options.visibleTargetRefs)

  const rows = db
    .query<ActiviteDbRow, Array<string | number>>(
      `SELECT * FROM activites
       WHERE ${conditions.join(' AND ')}
       ORDER BY id_activite DESC`
    )
    .all(...params)

  type Candidate = {
    sortAt: string
    id: number
    kind: 'mention' | 'boost'
    reactor: string
    item: ActivityListItem
  }

  const candidates: Candidate[] = []
  for (const row of rows) {
    const technique = parseTechnique(row.technique)
    const interactions = technique.interactions
    if (!interactions) continue
    const reactions = extractReactions(interactions)
    const activity = rowToActivity(row, technique)
    const my = mentionOf(activity.mentions, viewerHandle)
    const myState = interactions[viewerHandle]

    if (myState?.role) {
      const read = myState.date_heure_lecture != null
      if (!options.unreadOnly || !read) {
        candidates.push({
          sortAt: row.date_heure,
          id: row.id_activite,
          kind: 'mention',
          reactor: '',
          item: {
            ...activity,
            my,
            read,
            reaction: myState.reaction ?? null,
            reactions
          }
        })
      }
    }

    if (row.auteur === viewerHandle) {
      for (const [reactor, state] of Object.entries(interactions)) {
        if (!state.reaction || !state.date_heure_reaction) continue
        const read = state.date_heure_lecture_reaction != null
        if (options.unreadOnly && read) continue
        candidates.push({
          sortAt: state.date_heure_reaction,
          id: row.id_activite,
          kind: 'boost',
          reactor,
          item: {
            ...activity,
            my,
            read,
            reaction: myState?.reaction ?? null,
            reactions,
            boost: {
              reactor,
              emoji: state.reaction,
              reactedAt: state.date_heure_reaction
            }
          }
        })
      }
    }
  }

  candidates.sort((left, right) => {
    if (left.sortAt !== right.sortAt) return right.sortAt.localeCompare(left.sortAt)
    if (left.id !== right.id) return right.id - left.id
    if (left.kind !== right.kind) return left.kind === 'boost' ? -1 : 1
    return right.reactor.localeCompare(left.reactor)
  })

  const offset = options.offset ?? 0
  const limit = options.limit ?? 100
  const sliced = options.all ? candidates : candidates.slice(offset, offset + limit)
  return sliced.map((entry) => entry.item)
}

function queryActivitiesOnDb(
  db: Database,
  viewerHandle: string,
  options: ListActivitiesOptions
): ActivityListItem[] {
  if (options.inbox) {
    return listInbox(db, viewerHandle, options)
  }

  const conditions: string[] = []
  const params: Array<string | number> = []

  if (options.modules) {
    if (options.modules.length === 0) return []
    conditions.push(`module IN (${options.modules.map(() => '?').join(', ')})`)
    params.push(...options.modules)
  }
  if (options.module) {
    conditions.push('module = ?')
    params.push(options.module)
  }
  if (options.targetRef) {
    conditions.push('id_dossier = ?')
    params.push(options.targetRef)
  }
  if (options.authors?.length) {
    conditions.push(`auteur IN (${options.authors.map(() => '?').join(', ')})`)
    params.push(...options.authors)
  }
  for (const field of ['id_client', 'id_bail', 'id_lot', 'id_reclamation'] as const) {
    const value = options[field]
    if (value) {
      conditions.push(`${field} = ?`)
      params.push(value)
    }
  }

  const isTaskQuery =
    options.type === 'tache' ||
    options.taskStatus !== undefined ||
    options.assignee !== undefined ||
    options.order === 'due_asc'

  if (options.type) {
    conditions.push('type = ?')
    params.push(options.type)
  } else if (isTaskQuery) {
    conditions.push(`type = 'tache'`)
  }

  if (options.taskStatus) {
    conditions.push('statut = ?')
    params.push(options.taskStatus)
  }
  if (options.assignee === 'me') {
    conditions.push(`instr(COALESCE(details, ''), ?) > 0`)
    params.push(`"${viewerHandle}"`)
  } else if (options.assignee === 'other') {
    conditions.push(`instr(COALESCE(details, ''), ?) = 0`)
    params.push(`"${viewerHandle}"`)
  }
  if (options.createdBy === 'me') {
    conditions.push('auteur = ?')
    params.push(viewerHandle)
  }
  appendVisibilityConditions(conditions, params, options.visibleTargetRefs)

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const order =
    options.order === 'due_asc'
      ? `COALESCE(echeance_le, '9999-12-31') ASC, id_activite ASC`
      : options.authors?.length &&
          !options.module &&
          !options.targetRef &&
          !options.id_bail &&
          !options.id_client
        ? 'id_activite DESC'
        : 'date_heure DESC, id_activite DESC'
  const limitSql = options.all ? '' : 'LIMIT ? OFFSET ?'
  if (!options.all) params.push(options.limit ?? 100, options.offset ?? 0)

  const rows = db
    .query<ActiviteDbRow, Array<string | number>>(
      `SELECT * FROM activites
       ${where}
       ORDER BY ${order}
       ${limitSql}`
    )
    .all(...params)

  return rows.map((row) => toListItem(row, viewerHandle))
}

export function listActivities(
  actor: string,
  options: ListActivitiesOptions = {}
): ActivityListItem[] {
  const viewerHandle = toActorHandle(actor)
  const { db } = readDatastore()
  return queryActivitiesOnDb(db, viewerHandle, options)
}

export type QueryActivityFeedOptions = {
  modules: ActivityModule[]
  visibleTargetRefs?: Partial<Record<'collectes' | 'automatisations', string[]>>
  authors: string[]
  unreadOnly: boolean
  inboxLimit: number
  authoredLimit: number
  tasksLimit: number
}

export function queryActivityFeed(
  db: Database,
  actor: string,
  options: QueryActivityFeedOptions
): ActivityFeedSyncData {
  if (options.modules.length === 0) {
    return {
      notifications: [],
      authored: [],
      tasksMine: [],
      tasksDelegated: []
    }
  }

  const viewerHandle = toActorHandle(actor)
  const modulePlaceholders = options.modules.map(() => '?').join(', ')

  db.run('BEGIN DEFERRED')
  try {
    const notifications = listInbox(db, viewerHandle, {
      modules: options.modules,
      visibleTargetRefs: options.visibleTargetRefs,
      inbox: true,
      unreadOnly: options.unreadOnly,
      limit: options.inboxLimit,
      offset: 0
    })

    const authored =
      options.authors.length === 0
        ? []
        : queryActivitiesOnDb(db, viewerHandle, {
            modules: options.modules,
            visibleTargetRefs: options.visibleTargetRefs,
            authors: options.authors,
            limit: options.authoredLimit,
            offset: 0
          })

    const taskConditions = [
      `type = 'tache'`,
      `statut = 'ouvert'`,
      `module IN (${modulePlaceholders})`,
      `(instr(COALESCE(details, ''), ?) > 0 OR auteur = ?)`
    ]
    const taskParams: Array<string | number> = [
      ...options.modules,
      `"${viewerHandle}"`,
      viewerHandle
    ]
    appendVisibilityConditions(taskConditions, taskParams, options.visibleTargetRefs)

    const taskRows = db
      .query<ActiviteDbRow, Array<string | number>>(
        `SELECT * FROM activites
         WHERE ${taskConditions.join(' AND ')}
         ORDER BY COALESCE(echeance_le, '9999-12-31') ASC, id_activite ASC`
      )
      .all(...taskParams)

    const tasksMine: ActivityListItem[] = []
    const tasksDelegated: ActivityListItem[] = []
    for (const row of taskRows) {
      const item = toListItem(row, viewerHandle)
      if (item.type !== 'tache') continue
      if (item.details.assignes.includes(viewerHandle)) {
        if (tasksMine.length < options.tasksLimit) tasksMine.push(item)
      } else if (item.author === viewerHandle) {
        if (tasksDelegated.length < options.tasksLimit) tasksDelegated.push(item)
      }
      if (tasksMine.length >= options.tasksLimit && tasksDelegated.length >= options.tasksLimit) {
        break
      }
    }

    db.run('COMMIT')
    return { notifications, authored, tasksMine, tasksDelegated }
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  }
}
