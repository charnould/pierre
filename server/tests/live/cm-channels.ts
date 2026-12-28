/**
 * Test live CM.com.
 *
 * PIERRE_LIVE_CM=1 bun server/tests/live/cm-channels.ts
 *
 * Variables requises :
 * - HOST
 * - AUTH_PASSWORD
 * - CM_TEST_EMAIL
 * - CM_TEST_PHONE
 * - CM_RCS_WEBHOOK_SECRET : secret du webhook mobile
 *
 * Le contact doit être `rcs_compatible` sur le serveur ciblé avant le test.
 */
import { normalizeTelephone } from '../../utils/contacts'

const ENABLED = Bun.env['PIERRE_LIVE_CM'] === '1'
if (!ENABLED) {
  console.log('PIERRE_LIVE_CM=1 requis. Aucun message envoyé.')
  process.exit(0)
}

const HOST = Bun.env['HOST']
const PASSWORD = Bun.env['AUTH_PASSWORD']
const EMAIL_ADDRESS = Bun.env['CM_TEST_EMAIL']
const RAW_PHONE = Bun.env['CM_TEST_PHONE']
const WEBHOOK_SECRET = Bun.env['CM_RCS_WEBHOOK_SECRET']
const LOGIN_EMAIL = Bun.env['AUTH_EMAIL'] ?? 'admin@pierre-ia.org'
const TIMEOUT_MS = Number(Bun.env['CM_TEST_TIMEOUT_MS'] ?? 300_000)
if (!HOST || !PASSWORD || !EMAIL_ADDRESS || !RAW_PHONE || !WEBHOOK_SECRET) {
  throw new Error(
    'HOST, AUTH_PASSWORD, CM_TEST_EMAIL, CM_TEST_PHONE et CM_RCS_WEBHOOK_SECRET requis'
  )
}

const phone = normalizeTelephone(RAW_PHONE)
if (phone.status === 'invalid') throw new Error('CM_TEST_PHONE doit être un numéro mobile valide')

const ORIGIN = `https://${HOST}`
const REF = `E2E-CM-${crypto.randomUUID()}`

const login = await fetch(`${ORIGIN}/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: LOGIN_EMAIL, password: PASSWORD })
})
if (!login.ok) throw new Error(`Connexion refusée (${login.status})`)
const COOKIE = login.headers.get('set-cookie') ?? ''

type SendResult = {
  data: {
    id: number
    threadId: number | null
    module: string
    targetRef: string
    channel: string | null
  }
}

async function send(path: string, body: unknown, idempotencyKey: string): Promise<SendResult> {
  const response = await fetch(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: COOKIE,
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify(body)
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(`${path} ${response.status} ${JSON.stringify(payload)}`)
  return payload as SendResult
}

type Activity = {
  id: number
  type: string
  status: string | null
  channel: string | null
  content: string | null
  details: Record<string, unknown> | null
  threadId: number | null
  externalId: string | null
}

function threadOf(row: { id: number; threadId: number | null }): number {
  return row.threadId ?? row.id
}

const assert: (condition: unknown, message: string) => asserts condition = (condition, message) => {
  if (!condition) throw new Error(message)
}

async function activities(): Promise<Activity[]> {
  const response = await fetch(
    `${ORIGIN}/activities?module=reclamations&targetRef=${encodeURIComponent(REF)}&limit=500`,
    { headers: { cookie: COOKIE } }
  )
  if (!response.ok) throw new Error(`Lecture des activités refusée (${response.status})`)
  return ((await response.json()) as { data: Activity[] }).data
}

async function waitFor(label: string, check: (rows: Activity[]) => boolean): Promise<Activity[]> {
  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    const rows = await activities()
    if (check(rows)) {
      console.log(`OK  ${label}`)
      return rows
    }
    await Bun.sleep(2_000)
  }
  throw new Error(`Délai dépassé : ${label}`)
}

const rcsBody = {
  module: 'reclamations',
  targetRef: REF,
  recipient: phone.value,
  content: {
    body: `Test RCS PIERRE ${REF}. Choisissez une réponse.`,
    sms_fallback: `Test SMS PIERRE ${REF}.`,
    choices: [{ type: 'reply', label: 'Bien reçu' }]
  }
}
const RCS_KEY = crypto.randomUUID()
const rcs = await send('/communications/rcs', rcsBody, RCS_KEY)
assert(
  rcs.data.channel === 'rcs',
  'Le contact distant doit être réinitialisé en rcs_compatible avant le test'
)
const rcsRetry = await send('/communications/rcs', rcsBody, RCS_KEY)
assert(rcsRetry.data.id === rcs.data.id, 'Le rejeu RCS doit retourner la même activité')
console.log(`RCS envoyé. Fil ${threadOf(rcs.data)}. Appuyez sur « Bien reçu ».`)

const emailBody = {
  module: 'reclamations',
  targetRef: REF,
  recipient: EMAIL_ADDRESS,
  content: {
    subject: `Test PIERRE ${REF}`,
    body: `Ouvrez cet email puis répondez. Référence : ${REF}`
  }
}
const EMAIL_KEY = crypto.randomUUID()
const email = await send('/communications/email', emailBody, EMAIL_KEY)
const emailRetry = await send('/communications/email', emailBody, EMAIL_KEY)
assert(emailRetry.data.id === email.data.id, 'Le rejeu email doit retourner la même activité')
console.log(`Email envoyé. Fil ${threadOf(email.data)}. Ouvrez-le puis répondez.`)

assert(
  threadOf(email.data) !== threadOf(rcs.data),
  'Un email indépendant et un RCS ne doivent pas partager un fil'
)

await Promise.all([
  waitFor('RCS accepté', (rows) =>
    rows.some(
      (row) =>
        row.id === rcs.data.id &&
        row.channel === 'rcs' &&
        row.type === 'message_sortant' &&
        (row.status === 'envoye' || row.status === 'distribue' || row.status === 'lu')
    )
  ),
  waitFor('email accepté avec un identifiant CM', (rows) =>
    rows.some(
      (row) =>
        row.id === email.data.id &&
        row.channel === 'email' &&
        row.type === 'message_sortant' &&
        row.externalId != null &&
        (row.status === 'envoye' || row.status === 'distribue' || row.status === 'lu')
    )
  )
])

const fallbackBody = {
  module: 'reclamations',
  targetRef: REF,
  recipient: phone.value,
  content: {
    body: `Test repli RCS PIERRE ${REF}.`,
    sms_fallback: `Test repli SMS PIERRE ${REF}.`
  }
}
const FALLBACK_KEY = crypto.randomUUID()
const fallback = await send('/communications/rcs', fallbackBody, FALLBACK_KEY)
assert(fallback.data.channel === 'rcs', 'Le fallback doit commencer par un RCS')
const fallbackRetry = await send('/communications/rcs', fallbackBody, FALLBACK_KEY)
assert(
  fallbackRetry.data.id === fallback.data.id,
  'Le rejeu du RCS de fallback doit retourner la même activité'
)

const FALLBACK_EVENT = JSON.stringify({
  reference: String(fallback.data.id),
  status: { code: 3 },
  received: new Date().toISOString()
})
for (let replay = 0; replay < 2; replay += 1) {
  const response = await fetch(`${ORIGIN}/webhooks/rcs`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'Webhook-Secret': WEBHOOK_SECRET
    },
    body: FALLBACK_EVENT
  })
  assert(response.ok, `Déclenchement du repli refusé (${response.status})`)
}

const fallbackRows = await waitFor('RCS échoué et SMS de repli envoyé dans le même fil', (rows) => {
  const thread = rows.filter((row) => threadOf(row) === threadOf(fallback.data))
  const sms = thread.filter((row) => row.channel === 'sms' && row.type === 'message_sortant')
  return (
    thread.some(
      (row) => row.channel === 'rcs' && row.type === 'message_sortant' && row.status === 'echoue'
    ) &&
    sms.length === 1 &&
    sms.some((row) => row.status === 'envoye' || row.status === 'distribue' || row.status === 'lu')
  )
})
assert(
  fallbackRows.filter(
    (row) =>
      threadOf(row) === threadOf(fallback.data) &&
      row.channel === 'sms' &&
      row.type === 'message_sortant'
  ).length === 1,
  'Le rejeu du webhook ne doit créer qu’un SMS de fallback'
)

const smsBody = {
  module: 'reclamations',
  targetRef: REF,
  recipient: phone.value,
  content: { body: `Test routage SMS direct PIERRE ${REF}.` }
}
const SMS_KEY = crypto.randomUUID()
const sms = await send('/communications/rcs', smsBody, SMS_KEY)
assert(sms.data.channel === 'sms', 'Le contact sms_compatible doit contourner le RCS')
const smsRetry = await send('/communications/rcs', smsBody, SMS_KEY)
assert(smsRetry.data.id === sms.data.id, 'Le rejeu SMS doit retourner la même activité')
await waitFor('envoi ultérieur routé directement en SMS', (rows) => {
  const thread = rows.filter((row) => threadOf(row) === threadOf(sms.data))
  return (
    thread.filter((row) => row.channel === 'sms' && row.type === 'message_sortant').length === 1 &&
    thread.some(
      (row) =>
        row.channel === 'sms' &&
        row.type === 'message_sortant' &&
        (row.status === 'envoye' || row.status === 'distribue' || row.status === 'lu')
    ) &&
    !thread.some((row) => row.channel === 'rcs')
  )
})

await Promise.all([
  waitFor('email ouvert', (rows) =>
    rows.some(
      (row) =>
        row.id === email.data.id &&
        row.channel === 'email' &&
        row.type === 'message_sortant' &&
        row.status === 'lu'
    )
  ),
  waitFor('réponse email dans le fil email', (rows) =>
    rows.some(
      (row) =>
        threadOf(row) === threadOf(email.data) &&
        row.channel === 'email' &&
        row.type === 'message_entrant'
    )
  ),
  waitFor('réponse RCS dans le fil RCS', (rows) =>
    rows.some(
      (row) =>
        threadOf(row) === threadOf(rcs.data) &&
        row.channel === 'rcs' &&
        row.type === 'message_entrant'
    )
  )
])

console.log(`Test terminé. Cible : reclamations:${REF}`)
