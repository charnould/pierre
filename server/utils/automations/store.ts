import { Database } from 'bun:sqlite'

import { DEFAULT_INTERNAL_CAPABILITIES } from '../../../shared/access'
import {
  type AutomationLifecycleStatus,
  type AutomationRecord,
  type AutomationRunStatus,
  type CreateAutomationBody,
  type PatchAutomationBody
} from '../../../shared/automations'
import type { UserPreferences } from '../../../shared/user-preferences'
import { validateAutomationCapabilitiesForOwner } from '../ai-access'
import {
  canManageCollaboratorResource,
  canonicalMentions,
  canSeeCollaboratorResource,
  type CollaboratorActor,
  normalizeCollaboratorPrincipal,
  parseMentionsJson
} from '../collaborator-access'
import { openDatastore, readDatastore } from '../datastore-db'
import { formatMarkdown } from '../format-markdown'
import { getUser } from '../handle-user'
import { computeNextOccurrence, nextMinuteBoundary } from '../schedule'
import { timezone } from '../setup-store'
import { parseStoredUserPreferences, storedUserPreferences } from '../user-preferences-stored'
import {
  parseStoredAutomationState,
  parseStoredRecurrenceSchedule,
  storedAutomationConfig
} from './stored'

export class AutomationsError extends Error {
  readonly code: 'not_found' | 'forbidden' | 'invalid' | 'conflict' | 'unavailable'

  constructor(
    message: string,
    code: 'not_found' | 'forbidden' | 'invalid' | 'conflict' | 'unavailable' = 'invalid'
  ) {
    super(message)
    this.code = code
    this.name = 'AutomationsError'
  }
}

type AutomationDbRow = {
  id: string
  type: string
  name: string
  description: string
  status: string
  created_by: string
  mentions: string
  schedule: string
  next_run_at: string | null
  last_run_at: string | null
  last_run_status: string | null
  run_token: string | null
  lease_expires_at: string | null
  payload: string
}

function resolveCanonicalMentions(db: Database, values: readonly string[]): string[] {
  return canonicalMentions(db, values, (message) => new AutomationsError(message))
}

function rowToRecord(row: AutomationDbRow, pinned = false): AutomationRecord {
  const state = parseStoredAutomationState({
    type: row.type,
    status: row.status,
    last_run_status: row.last_run_status,
    schedule: JSON.parse(row.schedule) as unknown,
    config: JSON.parse(row.payload) as unknown
  })
  const record = {
    id: row.id,
    name: row.name,
    description: row.description,
    status: state.status,
    owner: row.created_by,
    mentions: parseMentionsJson(row.mentions),
    schedule: state.schedule,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastRunStatus: state.lastRunStatus,
    pinned
  }
  return { ...record, type: state.type, config: state.config }
}

function getUserPreferencesWithDb(db: Database, email: string): UserPreferences {
  const row = db
    .query<{ preferences: string | null }, [string]>(
      'SELECT preferences FROM users WHERE lower(email) = ? LIMIT 1'
    )
    .get(email.toLowerCase().trim())
  return parseStoredUserPreferences(row?.preferences)
}

function setUserPreferencesWithDb(db: Database, email: string, preferences: UserPreferences): void {
  db.run('UPDATE users SET preferences = ? WHERE lower(email) = ?', [
    JSON.stringify(storedUserPreferences(preferences)),
    email.toLowerCase().trim()
  ])
}

export function getUserPreferences(email: string): UserPreferences {
  const db = openDatastore()
  try {
    return getUserPreferencesWithDb(db, email)
  } finally {
    db.close()
  }
}

export function setUserPreferences(email: string, preferences: UserPreferences): void {
  const db = openDatastore()
  try {
    setUserPreferencesWithDb(db, email, preferences)
  } finally {
    db.close()
  }
}

export function patchUserPreferences(
  email: string,
  patch: Partial<UserPreferences>
): UserPreferences {
  const db = openDatastore()
  try {
    return db
      .transaction(() => {
        const current = getUserPreferencesWithDb(db, email)
        const next = { ...current, ...patch }
        setUserPreferencesWithDb(db, email, next)
        return next
      })
      .immediate()
  } finally {
    db.close()
  }
}

function purgePinFromAllUsers(db: Database, automationId: string): void {
  const rows = db
    .query<{ email: string; preferences: string | null }, []>(
      'SELECT email, preferences FROM users'
    )
    .all()
  for (const row of rows) {
    const prefs = parseStoredUserPreferences(row.preferences)
    if (!prefs.pinnedAutomationIds.includes(automationId)) continue
    const next: UserPreferences = {
      ...prefs,
      pinnedAutomationIds: prefs.pinnedAutomationIds.filter((id) => id !== automationId)
    }
    db.run('UPDATE users SET preferences = ? WHERE email = ?', [
      JSON.stringify(storedUserPreferences(next)),
      row.email
    ])
  }
}

function canSee(row: AutomationDbRow, actor: CollaboratorActor): boolean {
  return canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)
}

export function listAutomations(actor: CollaboratorActor): AutomationRecord[] {
  const { db } = readDatastore()
  const pinned = new Set(getUserPreferencesWithDb(db, actor.email).pinnedAutomationIds)
  return db
    .query<AutomationDbRow, []>('SELECT * FROM automations')
    .all()
    .filter((row) => canSee(row, actor))
    .map((row) => rowToRecord(row, pinned.has(row.id)))
}

export function getAutomation(id: string, actor: CollaboratorActor): AutomationRecord | null {
  const { db } = readDatastore()
  const row = db
    .query<AutomationDbRow, [string]>('SELECT * FROM automations WHERE id = ? LIMIT 1')
    .get(id)
  if (!row || !canSee(row, actor)) return null
  const pinned = getUserPreferencesWithDb(db, actor.email).pinnedAutomationIds.includes(id)
  return rowToRecord(row, pinned)
}

export async function createAutomation(
  owner: string,
  body: CreateAutomationBody
): Promise<AutomationRecord> {
  const canonicalOwner = normalizeCollaboratorPrincipal(owner)
  const ownerUser = await getUser(canonicalOwner)
  if (!ownerUser) {
    throw new AutomationsError('Propriétaire introuvable.', 'forbidden')
  }
  const requestedCaps = body.capabilities ?? [...DEFAULT_INTERNAL_CAPABILITIES]
  const checked = validateAutomationCapabilitiesForOwner(ownerUser, requestedCaps)
  if (!checked.ok) {
    throw new AutomationsError(checked.message, 'forbidden')
  }
  const config = {
    prompt: await formatMarkdown(body.prompt),
    maxReports: body.maxReports ?? 6,
    capabilities: checked.capabilities
  }
  const id = Bun.randomUUIDv7()
  const nextRunAt = computeNextOccurrence(body.schedule, timezone())
  {
    using db = openDatastore()
    const mentions = resolveCanonicalMentions(db, body.mentions ?? [])
    db.run(
      `INSERT INTO automations (
         id, type, name, description, status, created_by, mentions, schedule,
         next_run_at, last_run_at, last_run_status, payload
       ) VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, NULL, NULL, ?)`,
      [
        id,
        body.type,
        body.name,
        body.description ?? '',
        canonicalOwner,
        JSON.stringify(mentions),
        JSON.stringify(body.schedule),
        nextRunAt,
        JSON.stringify(storedAutomationConfig(config))
      ]
    )
  }
  return getAutomation(id, { email: canonicalOwner })!
}

export async function updateAutomation(
  id: string,
  actor: CollaboratorActor,
  patch: PatchAutomationBody
): Promise<AutomationRecord> {
  const existing = getAutomation(id, actor)
  if (!existing) throw new AutomationsError('Automation not found', 'not_found')
  if (!canManageCollaboratorResource(existing.owner, actor)) {
    throw new AutomationsError('Forbidden', 'forbidden')
  }
  if (existing.status === 'running') {
    throw new AutomationsError('Automation already running', 'conflict')
  }

  const schedule = patch.schedule ?? existing.schedule
  const scheduleChanged = patch.schedule !== undefined

  let status = existing.status
  if (patch.status === 'paused') status = 'paused'
  if (patch.status === 'scheduled') status = 'scheduled'
  // Don't allow PATCH to set running

  let nextRunAt = existing.nextRunAt
  if (status === 'paused') {
    nextRunAt = null
  } else if (status === 'scheduled' && (scheduleChanged || patch.status === 'scheduled')) {
    nextRunAt = computeNextOccurrence(schedule, timezone())
  }

  const report = existing.config
  let nextCapabilities = report.capabilities
  if (patch.capabilities !== undefined) {
    const ownerUser = await getUser(existing.owner)
    if (!ownerUser) {
      throw new AutomationsError('Propriétaire de l’automatisation introuvable.', 'forbidden')
    }
    const checked = validateAutomationCapabilitiesForOwner(ownerUser, patch.capabilities)
    if (!checked.ok) {
      throw new AutomationsError(checked.message, 'forbidden')
    }
    nextCapabilities = checked.capabilities
  }
  const nextMax = patch.maxReports ?? report.maxReports
  const config = {
    prompt: patch.prompt !== undefined ? await formatMarkdown(patch.prompt) : report.prompt,
    maxReports: nextMax,
    capabilities: nextCapabilities
  }
  const trimReportsTo =
    patch.maxReports !== undefined && patch.maxReports < report.maxReports ? patch.maxReports : null

  {
    using db = openDatastore()
    db.transaction(() => {
      const mentions = patch.mentions
        ? resolveCanonicalMentions(db, patch.mentions)
        : existing.mentions
      const updated = db.run(
        `UPDATE automations SET
           name = ?, description = ?, status = ?, mentions = ?, schedule = ?,
           next_run_at = ?, payload = ?
         WHERE id = ? AND status <> 'running'`,
        [
          patch.name ?? existing.name,
          patch.description ?? existing.description,
          status,
          JSON.stringify(mentions),
          JSON.stringify(schedule),
          nextRunAt,
          JSON.stringify(storedAutomationConfig(config)),
          id
        ]
      )
      if (updated.changes === 0) throw new AutomationsError('Automation changed', 'conflict')
    }).immediate()
  }
  if (trimReportsTo !== null) trimReportActivities(id, trimReportsTo)
  return getAutomation(id, actor)!
}

export function deleteAutomation(id: string, actor: CollaboratorActor): void {
  using db = openDatastore()
  db.transaction(() => {
    const row = db
      .query<AutomationDbRow, [string]>('SELECT * FROM automations WHERE id = ? LIMIT 1')
      .get(id)
    if (!row || !canSee(row, actor)) {
      throw new AutomationsError('Automation not found', 'not_found')
    }
    if (!canManageCollaboratorResource(row.created_by, actor)) {
      throw new AutomationsError('Forbidden', 'forbidden')
    }
    db.run('DELETE FROM automations WHERE id = ?', [id])
    purgePinFromAllUsers(db, id)
  }).immediate()
}

export function setAutomationPin(
  id: string,
  actor: CollaboratorActor,
  pinned: boolean
): AutomationRecord {
  using db = openDatastore()
  return db
    .transaction(() => {
      const row = db
        .query<AutomationDbRow, [string]>('SELECT * FROM automations WHERE id = ? LIMIT 1')
        .get(id)
      if (!row || !canSee(row, actor)) {
        throw new AutomationsError('Automation not found', 'not_found')
      }
      const prefs = getUserPreferencesWithDb(db, actor.email)
      const set = new Set(prefs.pinnedAutomationIds)
      if (pinned) set.add(id)
      else set.delete(id)
      setUserPreferencesWithDb(db, actor.email, {
        ...prefs,
        pinnedAutomationIds: [...set]
      })
      return rowToRecord(row, pinned)
    })
    .immediate()
}

export function trimReportActivities(
  _automationId: string,
  _maxReports: number,
  _type = 'automation.reported'
): void {
  // Append-only: reports stay in activites.
}

export function listDueAutomationIds(nowIso: string = new Date().toISOString()): string[] {
  const { db } = readDatastore()
  return db
    .query<{ id: string }, [string]>(
      `SELECT id FROM automations
       WHERE status = 'scheduled'
         AND next_run_at IS NOT NULL
         AND next_run_at <= ?`
    )
    .all(nowIso)
    .map((r) => r.id)
}

export function listStuckRunningIds(
  nowIso: string = new Date().toISOString()
): Array<{ id: string; run_token: string }> {
  const { db } = readDatastore()
  return db
    .query<{ id: string; run_token: string }, [string]>(
      `SELECT id, run_token FROM automations
       WHERE status = 'running'
         AND run_token IS NOT NULL
         AND lease_expires_at <= ?`
    )
    .all(nowIso)
}

function leaseExpiry(): string {
  return new Date(Date.now() + 2 * 60_000).toISOString()
}

/** Claim for scheduler: scheduled → running. Returns a fencing token. */
export function claimAutomation(
  id: string,
  dueBefore: string = new Date().toISOString()
): string | null {
  const db = openDatastore()
  try {
    const token = Bun.randomUUIDv7()
    const result = db.run(
      `UPDATE automations
       SET status = 'running', run_token = ?, lease_expires_at = ?
       WHERE id = ? AND status = 'scheduled'
         AND next_run_at IS NOT NULL AND next_run_at <= ?`,
      [token, leaseExpiry(), id, dueBefore]
    )
    return result.changes > 0 ? token : null
  } finally {
    db.close()
  }
}

/** Force claim for manual run (owner): any non-running → running. */
export function claimAutomationManual(id: string): string | null {
  const db = openDatastore()
  try {
    const token = Bun.randomUUIDv7()
    const result = db.run(
      `UPDATE automations
       SET status = 'running', run_token = ?, lease_expires_at = ?
       WHERE id = ? AND status IN ('scheduled', 'paused')`,
      [token, leaseExpiry(), id]
    )
    return result.changes > 0 ? token : null
  } finally {
    db.close()
  }
}

export function renewAutomationLease(id: string, runToken: string): boolean {
  const db = openDatastore()
  try {
    return (
      db.run(
        `UPDATE automations SET lease_expires_at = ?
         WHERE id = ? AND status = 'running' AND run_token = ?`,
        [leaseExpiry(), id, runToken]
      ).changes > 0
    )
  } finally {
    db.close()
  }
}

export function finalizeAutomationRun(
  id: string,
  runToken: string,
  outcome: AutomationRunStatus,
  options: { restorePaused?: boolean; leaseExpiredBefore?: string } = {}
): boolean {
  const db = openDatastore()
  try {
    return db
      .transaction(() => {
        const row = db
          .query<AutomationDbRow, [string, string]>(
            `SELECT * FROM automations
           WHERE id = ? AND status = 'running' AND run_token = ? LIMIT 1`
          )
          .get(id, runToken)
        if (
          !row ||
          (options.leaseExpiredBefore &&
            (!row.lease_expires_at || row.lease_expires_at > options.leaseExpiredBefore))
        ) {
          return false
        }
        const now = new Date()
        const nowIso = now.toISOString()
        const status: AutomationLifecycleStatus =
          options.restorePaused || row.next_run_at === null ? 'paused' : 'scheduled'
        const nextRunAt =
          status === 'scheduled'
            ? computeNextOccurrence(
                parseStoredRecurrenceSchedule(row.schedule),
                timezone(),
                nextMinuteBoundary(now)
              )
            : null
        return (
          db.run(
            `UPDATE automations SET
             status = ?, last_run_at = ?, last_run_status = ?, next_run_at = ?,
             run_token = NULL, lease_expires_at = NULL
           WHERE id = ? AND run_token = ?`,
            [status, nowIso, outcome, nextRunAt, id, runToken]
          ).changes > 0
        )
      })
      .immediate()
  } finally {
    db.close()
  }
}

export function stopRunningAutomation(id: string): void {
  using db = openDatastore()
  db.transaction(() => {
    const row = db
      .query<AutomationDbRow, [string]>('SELECT * FROM automations WHERE id = ? LIMIT 1')
      .get(id)
    if (!row || row.status !== 'running') return
    const now = new Date()
    const nowIso = now.toISOString()
    const status: AutomationLifecycleStatus = row.next_run_at === null ? 'paused' : 'scheduled'
    const nextRunAt =
      status === 'scheduled'
        ? computeNextOccurrence(
            parseStoredRecurrenceSchedule(row.schedule),
            timezone(),
            nextMinuteBoundary(now)
          )
        : null
    db.run(
      `UPDATE automations SET
         status = ?, last_run_at = ?, last_run_status = 'error', next_run_at = ?,
         run_token = NULL, lease_expires_at = NULL
       WHERE id = ? AND status = 'running'`,
      [status, nowIso, nextRunAt, id]
    )
  }).immediate()
}

export function getAutomationRaw(id: string): AutomationRecord | null {
  const db = openDatastore()
  try {
    const row = db
      .query<AutomationDbRow, [string]>('SELECT * FROM automations WHERE id = ? LIMIT 1')
      .get(id)
    return row ? rowToRecord(row) : null
  } finally {
    db.close()
  }
}
