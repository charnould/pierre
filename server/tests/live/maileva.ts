/**
 * Essais sandbox Maileva.
 *
 * PIERRE_LIVE_MAILEVA=sender bun server/tests/live/maileva.ts
 * PIERRE_LIVE_MAILEVA=all bun server/tests/live/maileva.ts
 *
 * `sender` liste ou crée l’expéditeur et affiche son Sender ID.
 * La clé OTP arrive ensuite par e-mail : la coller dans MAILEVA_TOTP_SECRET.
 * `all` dépose un courrier, un LRAR, un ERE et une LREQ, puis lit leur statut.
 */
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  MAILEVA_PRODUCTS,
  type MailevaProduct,
  mailevaTarget
} from '../../utils/channels/maileva/endpoints'
import {
  asRecord,
  type MailevaAuth,
  MailevaError,
  mailevaRequest,
  resourceId
} from '../../utils/channels/maileva/http'
import { dispatchMaileva, remoteStatus } from '../../utils/channels/maileva/send'
import { decodeBase32 } from '../../utils/channels/maileva/totp'
import type { LetterDelivery } from '../../utils/channels/types'
import { createOutbound } from '../../utils/communications/storage'
import { setDatastoreRoot } from '../../utils/paths'
import { emptyProviders, type MailevaMailConfig, writeProviders } from '../../utils/providers'
import { setup } from '../../utils/setup'

const MODE = Bun.env['PIERRE_LIVE_MAILEVA']
const PDF = join(import.meta.dir, '../unit/utils/__mocks__/input-2-pages.pdf')
const SENDER_PATH = '/electronic_mail_emitter/v1/senders'

if (MODE !== 'sender' && MODE !== 'all') {
  console.log('PIERRE_LIVE_MAILEVA=sender ou all requis. Aucun appel.')
  process.exit(0)
}

const credentials = required([
  'MAILEVA_CLIENT_ID',
  'MAILEVA_CLIENT_SECRET',
  'MAILEVA_USERNAME',
  'MAILEVA_PASSWORD',
  'MAILEVA_SENDER_ADDRESS',
  'MAILEVA_SENDER_EMAIL'
])
if (!credentials['MAILEVA_USERNAME']!.toLowerCase().startsWith('sandbox.')) {
  throw new Error('MAILEVA_USERNAME doit commencer par sandbox.')
}
const TARGET = mailevaTarget(credentials['MAILEVA_USERNAME']!)
if (TARGET !== 'sandbox') throw new Error('MAILEVA_USERNAME doit commencer par sandbox.')
const auth: MailevaAuth = {
  target: TARGET,
  clientId: credentials['MAILEVA_CLIENT_ID']!,
  clientSecret: credentials['MAILEVA_CLIENT_SECRET']!,
  username: credentials['MAILEVA_USERNAME']!,
  password: credentials['MAILEVA_PASSWORD']!
}
const sender = postalLines(credentials['MAILEVA_SENDER_ADDRESS']!, 'MAILEVA_SENDER_ADDRESS')
const locality = cityLine(sender[5] ?? '')

if (MODE === 'sender') {
  const senderId = await ensureSender(credentials['MAILEVA_SENDER_EMAIL']!, sender, locality)
  console.log(`Sender ID ${senderId}`)
  console.log(`La clé OTP arrive par e-mail à ${credentials['MAILEVA_SENDER_EMAIL']}.`)
  process.exit(0)
}

const deposit = required(['MAILEVA_SENDER_ID', 'MAILEVA_TOTP_SECRET', 'MAILEVA_TEST_ADDRESS'])
if (
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    deposit['MAILEVA_SENDER_ID']!
  )
) {
  throw new Error('MAILEVA_SENDER_ID doit être un UUID')
}
try {
  const secret = decodeBase32(deposit['MAILEVA_TOTP_SECRET']!)
  if (secret.byteLength === 0) throw new Error('vide')
} catch {
  throw new Error('MAILEVA_TOTP_SECRET doit être la clé Base32 permanente')
}
const recipient = postalLines(deposit['MAILEVA_TEST_ADDRESS']!, 'MAILEVA_TEST_ADDRESS')
const bytes = await Bun.file(PDF).bytes()
const SHA256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
const PRODUCT_CHANNEL = {
  courrier: 'courrier_simple',
  lrar: 'lettre_recommandee_avec_accuse_de_reception',
  ere: 'envoi_recommande_electronique',
  lre: 'lettre_recommandee_electronique'
} as const

const products = ['courrier', 'lrar', 'ere', 'lre'] as const satisfies readonly MailevaProduct[]

const ROOT = join(tmpdir(), `pierre-maileva-${crypto.randomUUID()}`)
setDatastoreRoot(ROOT)
let failed = false
try {
  await setup()
  const mailConfig: MailevaMailConfig = {
    provider: 'maileva',
    clientId: auth.clientId,
    username: auth.username,
    senderId: deposit['MAILEVA_SENDER_ID']!,
    address: sender.join('\n'),
    clientSecret: auth.clientSecret,
    password: auth.password,
    totpSecret: deposit['MAILEVA_TOTP_SECRET']!
  }
  await writeProviders({
    ...emptyProviders(),
    mail: mailConfig
  })
  for (const product of products) {
    const postal = product === 'courrier' || product === 'lrar'
    const delivery: LetterDelivery = postal
      ? { kind: 'postal', lines: recipient, country: 'FR' }
      : {
          kind: 'electronic',
          email: credentials['MAILEVA_SENDER_EMAIL']!,
          legalStatus: 'PROFESSIONAL',
          firstName: '',
          lastName: '',
          company: 'BECKREL'
        }
    try {
      const { activity } = createOutbound({
        actor: 'live@pierre-ia.org',
        module: 'reclamations',
        targetRef: crypto.randomUUID(),
        channel: PRODUCT_CHANNEL[product],
        recipient: postal
          ? recipient.filter(Boolean).join(', ')
          : credentials['MAILEVA_SENDER_EMAIL']!,
        subject: `Essai ${product}`,
        body: 'Essai sandbox Maileva',
        document: { nom: 'lettre.pdf', sha256: SHA256 },
        idempotencyKey: crypto.randomUUID()
      })
      const sendingId = await dispatchMaileva(
        {
          activityId: activity.id,
          threadId: String(activity.threadId ?? activity.id),
          product,
          name: `Essai ${product}`,
          message: 'Essai sandbox Maileva',
          document: { name: 'lettre.pdf', mediaType: 'application/pdf', bytes },
          delivery
        },
        mailConfig
      )
      const detail = await mailevaRequest(
        auth,
        `${MAILEVA_PRODUCTS[product]}/sendings/${sendingId}`
      )
      console.log(`${product} ${sendingId} ${remoteStatus(detail.body) || 'sans statut'}`)
    } catch (error) {
      failed = true
      const message =
        error instanceof MailevaError || error instanceof Error ? error.message : 'échec'
      console.error(`${product} ${message}`)
    }
  }
} finally {
  setDatastoreRoot(null)
  await rm(ROOT, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)

async function ensureSender(
  email: string,
  lines: string[],
  place: { postal: string; city: string }
): Promise<string> {
  const listed = await mailevaRequest(auth, `${SENDER_PATH}?count=50`)
  const matches = senders(listed.body).filter((item) => item.email === email.toLowerCase())
  if (matches.length > 1) {
    throw new Error(
      `Plusieurs expéditeurs pour ${email} : ${matches.map((item) => item.id).join(', ')}`
    )
  }
  const existing = matches[0]
  if (existing) return existing.id
  const created = await mailevaRequest(auth, SENDER_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'MR',
      legal_status: 'PROFESSIONAL',
      first_name: 'Charles-Henri',
      last_name: 'Arnould',
      email,
      company_name: 'BECKREL',
      country: 'FR',
      address1: lines[3] || lines[1],
      zip_code: place.postal,
      city: place.city,
      email_validated: true
    })
  })
  const senderId = resourceId(created.body)
  if (!senderId)
    throw new MailevaError('Maileva n’a pas identifié l’expéditeur', 'invalid_response', false)
  return senderId
}

function senders(body: unknown): Array<{ id: string; email: string }> {
  const record = asRecord(body)
  const values = record?.['senders']
  if (!Array.isArray(values)) return []
  return values.flatMap((item) => {
    const entry = asRecord(item)
    const id = typeof entry?.['id'] === 'string' ? entry['id'] : ''
    const email = typeof entry?.['email'] === 'string' ? entry['email'].trim().toLowerCase() : ''
    return id && email ? [{ id, email }] : []
  })
}

function required(keys: string[]): Record<string, string> {
  const values = Object.fromEntries(keys.map((key) => [key, Bun.env[key]?.trim() ?? '']))
  const missing = keys.filter((key) => !values[key])
  if (missing.length > 0) throw new Error(`Variables manquantes : ${missing.join(', ')}`)
  return values
}

function postalLines(value: string, name: string): string[] {
  const parts = value
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const last = parts.at(-1) ?? ''
  if (parts.length < 2 || !/^\d{5}\s+\S/.test(last)) {
    throw new Error(`${name} doit finir par un code postal et une ville`)
  }
  const street = parts.slice(1, -1).join(' ')
  const lines = ['', parts[0] ?? '', '', street, '', last]
  if (lines.some((line) => line.length > 38)) {
    throw new Error(`${name} : 38 caractères maximum par ligne`)
  }
  return lines
}

function cityLine(value: string): { postal: string; city: string } {
  const match = /^(\d{5})\s+(.+)$/.exec(value)
  if (!match?.[1] || !match[2])
    throw new Error('MAILEVA_SENDER_ADDRESS doit finir par un code postal et une ville')
  return { postal: match[1], city: match[2] }
}
