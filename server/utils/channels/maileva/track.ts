import { activityTimestamp, type CommunicationChannel } from '../../../../shared/activities'
import { type ActiviteDbRow, parseTechnique, rowToActivity } from '../../activities/rows'
import { nextStatusTimestamp } from '../../communications/parsing'
import { readDatastore } from '../../datastore-db'
import type { MailevaMailConfig } from '../../providers'
import type { Receipt, ReceiptStatus } from '../types'
import { mailevaTarget } from './endpoints'
import { asRecord, type MailevaAuth, MailevaError, mailevaRequest } from './http'
import { mailevaAccount, remoteStatus } from './send'

const MAILEVA_CONCURRENCY = 4
const MAILEVA_BATCH_SIZE = 20

let lastReconciledId = 0
let reconciling = false

export async function reconcileMailevaReceipts(config: MailevaMailConfig): Promise<Receipt[]> {
  if (reconciling) return []
  reconciling = true
  try {
    const target = mailevaTarget(config.username)
    if (!target || !config.clientId || !config.clientSecret || !config.password) return []
    const auth: MailevaAuth = {
      target,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      username: config.username,
      password: config.password
    }
    const account = mailevaAccount(config.clientId, config.username)
    const cutoff = activityTimestamp(new Date(Date.now() - 60 * 24 * 60 * 60 * 1000))
    const { db } = readDatastore()
    function queryRows(afterId: number) {
      return db
        .query<ActiviteDbRow, [string, number]>(
          `SELECT * FROM activites
           WHERE type = 'message_sortant'
             AND statut IN ('soumis', 'envoye')
             AND date_heure >= ?
             AND technique IS NOT NULL
             AND id_activite > ?
           ORDER BY id_activite ASC`
        )
        .all(cutoff, afterId)
    }

    let rows = queryRows(lastReconciledId)
    if (rows.length === 0 && lastReconciledId > 0) {
      lastReconciledId = 0
      rows = queryRows(0)
    }

    const items = rows
      .flatMap((dbRow) => {
        const tracking = parseTechnique(dbRow.technique).suivi_envoi
        if (
          !tracking ||
          tracking.step !== 'submitted' ||
          !tracking.sending_id ||
          !tracking.product ||
          tracking.target !== target ||
          tracking.account !== account
        ) {
          return []
        }
        const activity = rowToActivity(dbRow)
        const base = activity.channel ? productPath(tracking.product) : null
        return activity.channel && base
          ? [
              {
                activityId: activity.id,
                sendingId: tracking.sending_id,
                activity,
                channel: activity.channel,
                base
              }
            ]
          : []
      })
      .slice(0, MAILEVA_BATCH_SIZE)

    if (items.length > 0) {
      lastReconciledId = items.at(-1)!.activityId
    } else {
      lastReconciledId = 0
    }

    const receipts: Receipt[] = []
    let cursor = 0
    await Promise.all(
      Array.from({ length: Math.min(MAILEVA_CONCURRENCY, items.length) }, async () => {
        while (cursor < items.length) {
          const { activityId, sendingId, activity, channel, base } = items[cursor++]!
          try {
            const [sending, recipients] = await Promise.all([
              mailevaRequest(auth, `${base}/sendings/${sendingId}`),
              mailevaRequest(auth, `${base}/sendings/${sendingId}/recipients`)
            ])
            const resolved =
              mailevaResourceReceipt(channel, firstRecipient(recipients.body)) ??
              (remoteStatus(sending.body) === 'REJECTED' || remoteStatus(sending.body) === 'ERROR'
                ? { status: 'echoue' as const, reason: 'Échec d’acheminement' }
                : null)
            if (!resolved || resolved.status === 'envoye') continue
            receipts.push({
              kind: 'receipt',
              reference: String(activity.id),
              status: resolved.status,
              ...(resolved.reason ? { reason: resolved.reason } : {}),
              occurredAt: nextStatusTimestamp(activity),
              externalId: sendingId,
              idempotencyKey: `poll:${sendingId}:${resolved.status}`
            })
          } catch (error) {
            if (!(error instanceof MailevaError) || !error.retryable) {
              console.error(`[maileva.reconcile] ${activityId}`)
            }
          }
        }
      })
    )
    return receipts
  } finally {
    reconciling = false
  }
}

export function mailevaResourceReceipt(
  channel: CommunicationChannel,
  body: unknown
): { status: ReceiptStatus; reason?: string } | null {
  const record = asRecord(body)
  if (!record) return null
  const postal =
    channel === 'courrier_simple' || channel === 'lettre_recommandee_avec_accuse_de_reception'
  if (
    postal &&
    (text(record['last_delivery_status']) === 'N10' ||
      (typeof record['undelivered_mail_date'] === 'string' && record['undelivered_mail_date']))
  ) {
    return { status: 'echoue', reason: 'Courrier retourné (NPAI)' }
  }
  const detail = text(record['delivery_status_detail'])
  if (detail === 'REFUSED') return { status: 'echoue', reason: 'Refusé par le destinataire' }
  if (detail === 'NOT_CLAIMED') return { status: 'echoue', reason: 'Non réclamé' }
  if (detail === 'BOUNCED') {
    return { status: 'echoue', reason: postal ? 'Courrier retourné (NPAI)' : 'Non distribué' }
  }
  const candidates = [
    text(record['delivery_status']),
    text(asRecord(record['last_main_delivery_status'])?.['category']),
    text(asRecord(record['main_delivery_status'])?.['category']),
    text(asRecord(record['status'])?.['code']),
    text(record['status'])
  ]
  for (const value of candidates) {
    if (value === 'DELIVERED' || value === 'DISTRIBUTED') {
      return { status: channel === 'envoi_recommande_electronique' ? 'lu' : 'distribue' }
    }
    if (value === 'ACCEPTED' && channel === 'lettre_recommandee_electronique') {
      return { status: 'distribue' }
    }
    if (value === 'REFUSED') return { status: 'echoue', reason: 'Refusé par le destinataire' }
    if (value === 'NOT_CLAIMED' || value === 'EXPIRED') {
      return { status: 'echoue', reason: 'Non réclamé' }
    }
    if (value === 'UNDELIVERED' || value === 'PND') {
      return { status: 'echoue', reason: postal ? 'Courrier retourné (NPAI)' : 'Non distribué' }
    }
    if (
      value === 'REJECTED' ||
      value === 'ERROR' ||
      value === 'BOUNCED' ||
      value === 'SENDING_REJECTED' ||
      value === 'CANCELED'
    ) {
      return { status: 'echoue', reason: 'Échec d’acheminement' }
    }
  }
  if (
    channel === 'lettre_recommandee_avec_accuse_de_reception' &&
    typeof record['acknowledgement_of_receipt_date'] === 'string' &&
    record['acknowledgement_of_receipt_date']
  ) {
    return { status: 'distribue' }
  }
  return null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : ''
}

function firstRecipient(body: unknown): unknown {
  const record = asRecord(body)
  const recipients = record?.['recipients']
  return Array.isArray(recipients) ? recipients[0] : body
}

function productPath(product: string): string | null {
  if (product === 'courrier') return '/mail/v3'
  if (product === 'lrar') return '/registered_mail/v4'
  if (product === 'lre') return '/electronic-qualified-registered-mail/v1'
  if (product === 'ere') return '/secured_electronic_mail/v1'
  return null
}
