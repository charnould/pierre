import { activityTimestamp, type CommunicationChannel } from '../../../shared/activities'
import { type ActiviteDbRow, parse_technique, row_to_activity } from '../activities/rows'
import { next_status_timestamp } from '../communications/parsing'
import { readDatastore } from '../datastore-db'
import { update_status } from '../delivery-status'
import { mailevaTarget, readProviders } from '../providers'
import { asRecord, type MailevaAuth, MailevaError, mailevaRequest } from './http'
import { mailevaAccount, remoteStatus } from './send'

const MAILEVA_CONCURRENCY = 4

async function reconcileMaileva(): Promise<void> {
  const providers = readProviders()
  const target = mailevaTarget(providers.mailevaUsername)
  if (!target || !providers.mailevaClientSecret || !providers.mailevaPassword) return
  const auth: MailevaAuth = {
    target,
    clientId: providers.mailevaClientId,
    clientSecret: providers.mailevaClientSecret,
    username: providers.mailevaUsername,
    password: providers.mailevaPassword
  }
  const account = mailevaAccount(providers.mailevaClientId, providers.mailevaUsername)
  const cutoff = activityTimestamp(new Date(Date.now() - 60 * 24 * 60 * 60 * 1000))
  const { db } = readDatastore()
  const rows = db
    .query<ActiviteDbRow, [string]>(
      `SELECT * FROM activites
       WHERE type = 'message_sortant'
         AND statut IN ('soumis', 'envoye')
         AND date_heure >= ?
         AND technique IS NOT NULL
       ORDER BY id_activite ASC`
    )
    .all(cutoff)

  const items = rows
    .flatMap((dbRow) => {
      const tracking = parse_technique(dbRow.technique).suivi_envoi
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
      const activity = row_to_activity(dbRow)
      const base = activity.channel ? productPath(tracking.product) : null
      const medium = activity.channel ? mediumFor(activity.channel) : null
      return activity.channel && base && medium
        ? [
            {
              row: {
                activity_id: activity.id,
                sending_id: tracking.sending_id,
                product: tracking.product,
                target: tracking.target,
                account: tracking.account
              },
              activity,
              channel: activity.channel,
              base,
              medium
            }
          ]
        : []
    })
    .slice(0, 20)

  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(MAILEVA_CONCURRENCY, items.length) }, async () => {
      while (cursor < items.length) {
        const { row, activity, channel, base, medium } = items[cursor++]!
        try {
          const [sending, recipients] = await Promise.all([
            mailevaRequest(auth, `${base}/sendings/${row.sending_id}`),
            mailevaRequest(auth, `${base}/sendings/${row.sending_id}/recipients`)
          ])
          const statut =
            mailevaResourceStatus(channel, firstRecipient(recipients.body)) ??
            (remoteStatus(sending.body) === 'REJECTED' || remoteStatus(sending.body) === 'ERROR'
              ? 'failed'
              : null)
          if (!statut || statut === 'sent') continue
          update_status({
            activity_id: activity.id,
            type: medium,
            statut,
            occurred_at: next_status_timestamp(activity),
            idempotency_key: `maileva:poll:${row.sending_id}:${statut}`
          })
        } catch (error) {
          if (!(error instanceof MailevaError) || !error.retryable) {
            console.error(`[maileva.reconcile] ${row.activity_id}`)
          }
        }
      }
    })
  )
}

let started = false

export function startMailevaReconciliation(): void {
  if (started || Bun.env['NODE_ENV'] === 'test') return
  started = true
  const timer = setInterval(
    () => {
      void reconcileMaileva()
    },
    6 * 60 * 1000
  )
  timer.unref()
}

export function mailevaResourceStatus(channel: CommunicationChannel, body: unknown): string | null {
  const record = asRecord(body)
  if (!record) return null
  const postal =
    channel === 'courrier_simple' || channel === 'lettre_recommandee_avec_accuse_de_reception'
  if (
    postal &&
    (text(record['last_delivery_status']) === 'N10' ||
      (typeof record['undelivered_mail_date'] === 'string' && record['undelivered_mail_date']))
  ) {
    return 'returned'
  }
  const detail = text(record['delivery_status_detail'])
  if (detail === 'REFUSED') return 'refused'
  if (detail === 'NOT_CLAIMED') return 'unclaimed'
  if (detail === 'BOUNCED') return postal ? 'returned' : 'undelivered'
  const candidates = [
    text(record['delivery_status']),
    text(asRecord(record['last_main_delivery_status'])?.['category']),
    text(asRecord(record['main_delivery_status'])?.['category']),
    text(asRecord(record['status'])?.['code']),
    text(record['status'])
  ]
  for (const value of candidates) {
    if (value === 'DELIVERED' || value === 'DISTRIBUTED') {
      return channel === 'envoi_recommande_electronique' ? 'opened' : 'delivered'
    }
    if (value === 'ACCEPTED' && channel === 'lettre_recommandee_electronique') return 'delivered'
    if (value === 'REFUSED') return 'refused'
    if (value === 'NOT_CLAIMED' || value === 'EXPIRED') return 'unclaimed'
    if (value === 'UNDELIVERED' || value === 'PND') return postal ? 'returned' : 'undelivered'
    if (
      value === 'REJECTED' ||
      value === 'ERROR' ||
      value === 'BOUNCED' ||
      value === 'SENDING_REJECTED' ||
      value === 'CANCELED'
    ) {
      return 'failed'
    }
  }
  if (
    channel === 'lettre_recommandee_avec_accuse_de_reception' &&
    typeof record['acknowledgement_of_receipt_date'] === 'string' &&
    record['acknowledgement_of_receipt_date']
  ) {
    return 'delivered'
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

function mediumFor(channel: CommunicationChannel): string | null {
  switch (channel) {
    case 'courrier_simple':
      return 'courrier'
    case 'lettre_recommandee_avec_accuse_de_reception':
      return 'lrar'
    case 'envoi_recommande_electronique':
      return 'ere'
    case 'lettre_recommandee_electronique':
      return 'lre'
    default:
      return null
  }
}
