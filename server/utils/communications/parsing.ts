import { type Activity, activityTimestamp, isMessageType } from '../../../shared/activities'
import { constantTimeStringEqual } from '../../../shared/crypto'
import {
  type ActiviteDbRow,
  get_activity,
  get_activity_with_db,
  parse_technique,
  row_to_activity
} from '../activities/rows'
import { openDatastore } from '../datastore-db'
import { readProviders } from '../providers'

export const communication_from_reference = (reference: string): Activity | null => {
  const value = reference.trim()
  if (!value) return null
  if (/^[1-9]\d*$/.test(value)) {
    const id = Number(value)
    if (Number.isSafeInteger(id)) {
      const activity = get_activity(id)
      if (activity && isMessageType(activity.type)) return activity
    }
  }
  const db = openDatastore({ readonly: true })
  try {
    const row = db
      .query<{ id_activite: number }, [string]>(
        `SELECT id_activite FROM activites
         WHERE reference_fournisseur = ?
           AND type IN ('message_sortant', 'message_entrant')
         ORDER BY id_activite DESC LIMIT 1`
      )
      .get(value)
    return row ? get_activity_with_db(db, row.id_activite) : null
  } finally {
    db.close()
  }
}

export const communication_reference = (activityId: number): string => String(activityId)

export const next_status_timestamp = (
  activity: { occurredAt: string },
  now: Date = new Date()
): string => {
  const current = new Date(activity.occurredAt).getTime()
  return activityTimestamp(new Date(Math.max(now.getTime(), current)))
}

export const find_recent_thread = (
  type: 'rcs' | 'sms' | 'email' | 'mobile',
  sender: string,
  now: Date = new Date()
): {
  module: Activity['module']
  targetRef: string
  threadId: number
  id_bail: string | null
} | null => {
  const cutoff = activityTimestamp(new Date(now.getTime() - 72 * 60 * 60 * 1000))
  const channels = type === 'mobile' ? (['rcs', 'sms'] as const) : ([type] as const)
  const db = openDatastore({ readonly: true })
  try {
    const placeholders = channels.map(() => '?').join(', ')
    const rows = db
      .query<ActiviteDbRow, string[]>(
        `SELECT * FROM activites
         WHERE type = 'message_sortant'
           AND canal IN (${placeholders})
           AND date_heure >= ?
           AND module != 'a_qualifier'
           AND technique IS NOT NULL
         ORDER BY id_activite DESC
         LIMIT 500`
      )
      .all(...channels, cutoff)
    for (const row of rows) {
      const technique = parse_technique(row.technique)
      if (technique.coordonnee_destinataire !== sender) continue
      const activity = row_to_activity(row)
      return {
        module: activity.module,
        targetRef: activity.targetRef,
        threadId: activity.threadId ?? activity.id,
        id_bail: activity.id_bail
      }
    }
    return null
  } finally {
    db.close()
  }
}

/** Header CM.com `Webhook-Secret` — obligatoire (secret vide ou mismatch → rejet). */
export const cm_webhook_authorized = (header: string | undefined): boolean => {
  const expected = readProviders().rcsSecret
  return Boolean(expected && header && constantTimeStringEqual(header, expected))
}
