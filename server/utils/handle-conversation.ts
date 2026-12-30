import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'

import { staffOwnerKey } from '../../shared/access'
import {
  CONVERSATION_PAGE_SIZE,
  type ConversationDetail,
  type ConversationListQuery,
  type ConversationMessage,
  type ConversationReview,
  type ConversationSummary,
  REVIEW_CATEGORIES,
  REVIEW_STATUSES,
  type ReviewCategory,
  type ReviewStatus,
  type SaveConversationReview
} from '../../shared/admin-conversations'
import type { AiContext } from './_schema'
import { openDatastore, readDatastore } from './datastore-db'
import { datastorePaths } from './paths'

type ConversationRow = {
  id: string
  config_id: string
  user_email: string | null
  started_at: string
  updated_at: string
  messages: string
  review: string | null
}

type SummaryRow = {
  id: string
  config_id: string
  user_email: string | null
  started_at: string
  updated_at: string
  message_count: number
  preview: string | null
  review_status: string | null
  review_score: number | null
}

function reviewStatus(value: string | null): ReviewStatus | null {
  return REVIEW_STATUSES.find((status) => status === value) ?? null
}

function categories(value: unknown): ReviewCategory[] {
  return Array.isArray(value)
    ? value.filter((item): item is ReviewCategory =>
        REVIEW_CATEGORIES.some((category) => category === item)
      )
    : []
}

function parseReview(value: string | null): ConversationReview | null {
  if (!value) return null
  const parsed = JSON.parse(value) as Partial<ConversationReview>
  const status = reviewStatus(parsed.status ?? null)
  if (!status) return null
  return {
    status,
    score: typeof parsed.score === 'number' ? parsed.score : null,
    categories: categories(parsed.categories),
    updatedBy: parsed.updatedBy ?? '',
    updatedAt: parsed.updatedAt ?? '',
    comments: Array.isArray(parsed.comments) ? parsed.comments : []
  }
}

function parseMessages(value: string): ConversationMessage[] {
  const parsed = JSON.parse(value) as ConversationMessage[]
  return Array.isArray(parsed) ? parsed : []
}

function detail(row: ConversationRow): ConversationDetail {
  return {
    convId: row.id,
    configId: row.config_id,
    userEmail: row.user_email,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    messages: parseMessages(row.messages),
    review: parseReview(row.review)
  }
}

export function findConversationOwner(convId: string): string | null | undefined {
  if (!existsSync(datastorePaths().database)) return undefined
  const { db } = readDatastore()
  const row = db
    .query<{ owner_key: string | null }, [string]>(
      'SELECT owner_key FROM conversations WHERE id = ?'
    )
    .get(convId)
  return row ? row.owner_key : undefined
}

export function saveReply(context: AiContext, ownerKey?: string | null): Promise<void> {
  return Promise.try(() => {
    if (typeof context.config === 'string') return
    const now = new Date().toISOString()
    const resolvedOwnerKey =
      ownerKey !== undefined
        ? ownerKey
        : context.user_email
          ? staffOwnerKey(context.user_email)
          : null
    const message = JSON.stringify({
      id: Bun.randomUUIDv7(),
      role: context.role,
      createdAt: now,
      content: context.content
    })
    using db = openDatastore()
    db.run(
      `INSERT INTO conversations (
       id, config_id, user_email, owner_key, started_at, updated_at, messages, review
     ) VALUES (?, ?, ?, ?, ?, ?, json_array(json(?)), NULL)
     ON CONFLICT(id) DO UPDATE SET
       messages = json_insert(conversations.messages, '$[#]', json(?)),
       updated_at = ?`,
      [
        context.conv_id,
        context.config.id,
        context.user_email ?? null,
        resolvedOwnerKey,
        now,
        now,
        message,
        message,
        now
      ]
    )
  })
}

export function initMentionConversation(input: {
  convId: string
  userEmail: string
  userMessage: string
}): void {
  const now = new Date().toISOString()
  const message = JSON.stringify({
    id: Bun.randomUUIDv7(),
    role: 'user',
    createdAt: now,
    content: input.userMessage
  })
  using db = openDatastore()
  db.run(
    `INSERT INTO conversations (
       id, config_id, user_email, owner_key, started_at, updated_at, messages, review
     ) VALUES (?, 'mention', ?, ?, ?, ?, json_array(json(?)), NULL)
     ON CONFLICT(id) DO NOTHING`,
    [input.convId, input.userEmail, staffOwnerKey(input.userEmail), now, now, message]
  )
}

export function appendMentionReply(input: { convId: string; assistantMessage: string }): void {
  const now = new Date().toISOString()
  const message = JSON.stringify({
    id: Bun.randomUUIDv7(),
    role: 'assistant',
    createdAt: now,
    content: input.assistantMessage
  })
  using db = openDatastore()
  db.run(
    `UPDATE conversations
     SET messages = json_insert(messages, '$[#]', json(?)),
         updated_at = ?
     WHERE id = ?`,
    [message, now, input.convId]
  )
}

export function flagConversationActionRequired(
  db: Database,
  convId: string,
  actorHandle: string,
  reason?: string
): void {
  const row = db
    .query<{ review: string | null }, [string]>('SELECT review FROM conversations WHERE id = ?')
    .get(convId)
  if (!row) return
  const current = parseReview(row.review)
  const now = new Date().toISOString()
  const review: ConversationReview = {
    status: 'action_required',
    score: current?.score ?? null,
    categories: current?.categories ?? [],
    updatedBy: actorHandle,
    updatedAt: now,
    comments: [
      ...(current?.comments ?? []),
      {
        id: Bun.randomUUIDv7(),
        author: actorHandle,
        body: reason?.trim() || 'Note signalée dans la frise',
        createdAt: now
      }
    ]
  }
  db.run('UPDATE conversations SET review = ? WHERE id = ?', [JSON.stringify(review), convId])
}

function filters(query: ConversationListQuery) {
  const where: string[] = []
  const values: Array<string | number> = []
  const search = query.q?.trim()
  if (search) {
    const escaped = search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
    where.push(`(
      COALESCE(user_email, '') LIKE '%' || ? || '%' ESCAPE '\\' COLLATE NOCASE
      OR EXISTS (
        SELECT 1 FROM json_each(messages)
        WHERE json_extract(value, '$.content') LIKE '%' || ? || '%' ESCAPE '\\' COLLATE NOCASE
      )
    )`)
    values.push(escaped, escaped)
  }
  if (query.reviewStatus === 'unreviewed') where.push('review IS NULL')
  else if (query.reviewStatus) {
    where.push(`json_extract(review, '$.status') = ?`)
    values.push(query.reviewStatus)
  }
  if (query.audience === 'public') where.push('owner_key IS NULL')
  if (query.audience === 'collaborator') where.push("owner_key LIKE 'staff:%'")
  if (query.chatbot) {
    where.push('config_id = ?')
    values.push(query.chatbot)
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', values }
}

export function listConversations(query: ConversationListQuery): {
  conversations: ConversationSummary[]
  total: number
  chatbots: string[]
} {
  const { db } = readDatastore()
  const { clause, values } = filters(query)
  const offset = Math.max(0, query.offset ?? 0)
  const total =
    db
      .query<{ total: number }, Array<string | number>>(
        `SELECT COUNT(*) AS total FROM conversations ${clause}`
      )
      .get(...values)?.total ?? 0
  const rows = db
    .query<SummaryRow, Array<string | number>>(
      `SELECT id, config_id, user_email, started_at, updated_at,
              json_array_length(messages) AS message_count,
              (
                SELECT json_extract(value, '$.content') FROM json_each(messages)
                WHERE json_extract(value, '$.role') = 'user'
                LIMIT 1
              ) AS preview,
              json_extract(review, '$.status') AS review_status,
              json_extract(review, '$.score') AS review_score
       FROM conversations
       ${clause}
       ORDER BY updated_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...values, CONVERSATION_PAGE_SIZE, offset)
  const chatbots = db
    .query<{ config_id: string }, []>(
      'SELECT DISTINCT config_id FROM conversations ORDER BY config_id'
    )
    .all()
    .map((row) => row.config_id)
  return {
    total,
    chatbots,
    conversations: rows.map((row) => ({
      convId: row.id,
      configId: row.config_id,
      userEmail: row.user_email,
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      messageCount: row.message_count,
      preview: row.preview ?? '',
      reviewStatus: reviewStatus(row.review_status),
      reviewScore: typeof row.review_score === 'number' ? row.review_score : null
    }))
  }
}

export function getConversation(convId: string): ConversationDetail | null {
  const { db } = readDatastore()
  const row = db
    .query<ConversationRow, [string]>(
      `SELECT id, config_id, user_email, started_at, updated_at, messages, review
       FROM conversations WHERE id = ?`
    )
    .get(convId)
  return row ? detail(row) : null
}

export function saveConversationReview(
  convId: string,
  author: string,
  input: SaveConversationReview
): 'missing' | 'conflict' | ConversationDetail {
  using db = openDatastore()
  const existing = db
    .query<ConversationRow, [string]>(
      `SELECT id, config_id, user_email, started_at, updated_at, messages, review
       FROM conversations WHERE id = ?`
    )
    .get(convId)
  if (!existing) return 'missing'
  const current = detail(existing)
  if ((current.review?.updatedAt ?? null) !== input.expectedUpdatedAt) return 'conflict'
  const now = new Date().toISOString()
  const comment = input.comment?.trim()
  const review: ConversationReview = {
    status: input.status,
    score: input.score,
    categories: input.categories,
    updatedBy: author,
    updatedAt: now,
    comments: [
      ...(current.review?.comments ?? []),
      ...(comment ? [{ id: Bun.randomUUIDv7(), author, body: comment, createdAt: now }] : [])
    ]
  }
  const saved = db
    .query<ConversationRow, [string, string, string | null, string | null]>(
      `UPDATE conversations
       SET review = ?
       WHERE id = ?
         AND (
           (? IS NULL AND review IS NULL)
           OR json_extract(review, '$.updatedAt') = ?
         )
       RETURNING id, config_id, user_email, started_at, updated_at, messages, review`
    )
    .get(JSON.stringify(review), convId, input.expectedUpdatedAt, input.expectedUpdatedAt)
  return saved ? detail(saved) : 'conflict'
}
