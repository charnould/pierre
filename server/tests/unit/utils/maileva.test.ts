import { beforeEach, describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { postLetter } from '../../../routes/communications/letter'
import type { User } from '../../../utils/_schema'
import { reconcileMail, send } from '../../../utils/channels/index'
import { mailevaLines } from '../../../utils/channels/maileva/endpoints'
import {
  clearMailevaSessionsForTests,
  setMailevaTransportForTests
} from '../../../utils/channels/maileva/http'
import { clearMailevaSenderSessionsForTests } from '../../../utils/channels/maileva/send'
import { totpCode } from '../../../utils/channels/maileva/totp'
import { mailevaResourceReceipt } from '../../../utils/channels/maileva/track'
import { createOutbound } from '../../../utils/communications/storage'
import { openDatastore } from '../../../utils/datastore-db'
import {
  emptyProviders,
  PROVIDERS_SETUP_ID,
  readProviders,
  writeProviders
} from '../../../utils/providers'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const user: User = {
  email: 'ada@example.org',
  isAdministrator: false,
  moduleIds: ['tickets'],
  profileId: null
}
const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', user)
  await next()
})
app.post('/courrier', postLetter('courrier'))
app.post('/lre', postLetter('lre'))

withTestDatastore('maileva', {
  beforeCleanup: () => {
    setMailevaTransportForTests(null)
  }
})

beforeEach(async () => {
  clearMailevaSessionsForTests()
  clearMailevaSenderSessionsForTests()
  setMailevaTransportForTests(null)
  await writeProviders(emptyProviders())
})

describe('Maileva', () => {
  it('calcule le TOTP RFC 6238', async () => {
    await expect(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).resolves.toBe('287082')
    await expect(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1111111109_000)).resolves.toBe(
      '081804'
    )
  })

  it('chiffre les secrets sans les laisser en clair', async () => {
    await configure('sandbox.pierre', true)
    const db = openDatastore({ readonly: true })
    try {
      const row = db
        .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
        .get(PROVIDERS_SETUP_ID)
      const stored = new TextDecoder().decode(row?.value ?? new Uint8Array())
      expect(stored.startsWith('v2.k1.')).toBe(true)
      expect(stored).not.toContain('maileva-password')
      expect(stored).not.toContain('client-secret')
    } finally {
      db.close()
    }
  })

  it('place le code postal en dernière ligne quand il est saisi plus haut', () => {
    expect(mailevaLines('Beckrel\n9 rue des Colonnes\n75002 Paris')).toEqual([
      '',
      'Beckrel',
      '',
      '9 rue des Colonnes',
      '',
      '75002 Paris'
    ])
    expect(mailevaLines('\nBeckrel\n\n9 rue des Colonnes\n\n75002 Paris')).toEqual([
      '',
      'Beckrel',
      '',
      '9 rue des Colonnes',
      '',
      '75002 Paris'
    ])
  })

  it('choisit la sandbox ou la production selon l’utilisateur', async () => {
    const transport = installTransport()
    await configure('sandbox.pierre')
    await sendLetter('courrier')
    expect(
      transport.calls.some((url) => url.startsWith('https://api.sandbox.maileva.net/mail/v3/'))
    ).toBe(true)
    transport.calls.length = 0
    await configure('bureau@bailleur.fr')
    await sendLetter('courrier')
    expect(transport.calls.some((url) => url.startsWith('https://api.maileva.com/mail/v3/'))).toBe(
      true
    )
    expect(transport.calls.some((url) => url.includes('sandbox'))).toBe(false)
  })

  it('reprend le même brouillon sans le soumettre deux fois', async () => {
    const transport = installTransport()
    await configure('sandbox.pierre')
    const activity = outbound('courrier')
    const input = dispatchInput(activity.id, String(activity.threadId ?? activity.id))
    await expect(send(input)).resolves.toBeTruthy()
    await expect(send(input)).resolves.toBeTruthy()
    expect(transport.submits).toBe(1)
  })

  it('authentifie une seule fois deux LRE concurrentes', async () => {
    const transport = installTransport()
    await configure('sandbox.pierre', true)
    const first = outbound('lre')
    const second = outbound('lre')
    await Promise.all([
      send(electronicInput(first.id, String(first.threadId ?? first.id))),
      send(electronicInput(second.id, String(second.threadId ?? second.id)))
    ])
    expect(transport.authentications).toBe(1)
  })

  it('refuse un courrier sans adresse avant de créer une activité', async () => {
    const response = await app.request('/courrier', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': crypto.randomUUID()
      },
      body: JSON.stringify({
        module: 'reclamations',
        targetRef: 'R-1',
        recipient: { line6: '75001 Paris', country: 'FR' },
        document: {
          name: 'lettre.pdf',
          mediaType: 'application/pdf',
          contentBase64: btoa('%PDF-1.7')
        },
        content: { body: 'Bonjour' }
      })
    })
    expect(response.status).toBe(400)
  })

  it('lit les statuts canoniques et exige le consentement d’un particulier', async () => {
    expect(
      mailevaResourceReceipt('lettre_recommandee_electronique', {
        status: 'ACCEPTED'
      })
    ).toEqual({ status: 'distribue' })
    expect(
      mailevaResourceReceipt('envoi_recommande_electronique', {
        status: 'ACCEPTED'
      })
    ).toBe(null)
    expect(
      mailevaResourceReceipt('envoi_recommande_electronique', {
        delivery_status: 'DELIVERED'
      })
    ).toEqual({ status: 'lu' })
    expect(
      mailevaResourceReceipt('envoi_recommande_electronique', {
        delivery_status: 'UNDELIVERED',
        delivery_status_detail: 'REFUSED'
      })
    ).toEqual({ status: 'echoue', reason: 'Refusé par le destinataire' })
    expect(
      mailevaResourceReceipt('courrier_simple', {
        undelivered_mail_date: '2026-01-01'
      })
    ).toEqual({ status: 'echoue', reason: 'Courrier retourné (NPAI)' })
    expect(mailevaResourceReceipt('courrier_simple', { status: 'BLOCKED' })).toBe(null)
    const response = await app.request('/lre', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': crypto.randomUUID()
      },
      body: JSON.stringify({
        module: 'reclamations',
        targetRef: 'R-1',
        recipient: {
          email: 'ada@example.org',
          legalStatus: 'INDIVIDUAL',
          firstName: 'Ada',
          lastName: 'Lovelace'
        },
        document: {
          name: 'lettre.pdf',
          mediaType: 'application/pdf',
          contentBase64: btoa('%PDF-1.7')
        },
        content: { body: 'Bonjour' }
      })
    })
    expect(response.status).toBe(400)
  })

  it('réconcilie les envois Maileva soumis et fait passer l’activité à distribue', async () => {
    installTransport()
    await configure('sandbox.pierre', true)
    const activity = outbound('courrier')
    await send({
      channel: 'courrier',
      activityId: activity.id,
      threadId: String(activity.threadId ?? activity.id),
      name: 'Relance',
      text: 'Bonjour',
      document: {
        name: 'lettre.pdf',
        mediaType: 'application/pdf',
        bytes: new TextEncoder().encode('%PDF-1.7')
      },
      delivery: {
        kind: 'postal',
        lines: ['Ada', '', '', '10 rue A', '', '75001 Paris'],
        country: 'FR'
      }
    })

    setMailevaTransportForTests(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/token')) return Response.json({ access_token: 'token', expires_in: 3600 })
      if (url.endsWith('/recipients')) {
        return Response.json({
          recipients: [{ delivery_status: 'DISTRIBUTED' }]
        })
      }
      return Response.json({ status: 'PROCESSED' })
    })

    await reconcileMail()

    using db = openDatastore()
    const status = db
      .query<{ statut: string }, [number]>('SELECT statut FROM activites WHERE id_activite = ?')
      .get(activity.id)?.statut
    expect(status).toBe('distribue')
  })
})

function installTransport(): {
  calls: string[]
  submits: number
  authentications: number
} {
  const calls: string[] = []
  const threads = new Map<string, string>()
  const state = { submits: 0, authentications: 0 }
  setMailevaTransportForTests(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push(url)
    if (url.endsWith('/token')) return Response.json({ access_token: 'token', expires_in: 3600 })
    if (url.includes('/authenticate_by_otp')) {
      state.authentications += 1
      await Bun.sleep(20)
      return Response.json({
        expiration_date: new Date(Date.now() + 60 * 60 * 1000).toISOString()
      })
    }
    if (url.endsWith('/submit')) {
      state.submits += 1
      return Response.json({})
    }
    if (url.includes('/documents')) return Response.json({ id: crypto.randomUUID() })
    if (url.includes('/recipients')) return Response.json({ id: crypto.randomUUID() })
    if (init?.method === 'POST' && url.endsWith('/sendings')) {
      const id = crypto.randomUUID()
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '') as {
        custom_id: string
      }
      threads.set(id, body.custom_id)
      return Response.json({ id })
    }
    const id = url.split('/').at(-1) ?? ''
    return Response.json({
      id,
      custom_id: threads.get(id) ?? '',
      status: 'DRAFT'
    })
  })
  return {
    calls,
    get submits() {
      return state.submits
    },
    get authentications() {
      return state.authentications
    }
  }
}

async function sendLetter(product: 'courrier' | 'lre'): Promise<string> {
  const activity = outbound(product)
  const threadId = String(activity.threadId ?? activity.id)
  return send(
    product === 'courrier'
      ? dispatchInput(activity.id, threadId)
      : electronicInput(activity.id, threadId)
  )
}

async function configure(username: string, electronic = false): Promise<void> {
  await writeProviders({
    ...emptyProviders(),
    mail: {
      provider: 'maileva',
      clientId: 'client-id',
      username,
      senderId: electronic ? 'sender-1' : '',
      address: 'Bailleur\n\n\n1 rue de Pierre\n\n75001 Paris',
      clientSecret: 'client-secret',
      password: 'maileva-password',
      totpSecret: electronic ? 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' : ''
    }
  })
  const db = openDatastore({ readonly: true })
  try {
    const row = db
      .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
      .get(PROVIDERS_SETUP_ID)
    expect(new TextDecoder().decode(row?.value ?? new Uint8Array())).not.toContain(
      'maileva-password'
    )
  } finally {
    db.close()
  }
  const mail = readProviders().mail
  expect(mail.provider === 'maileva' ? mail.username : '').toBe(username)
}

function outbound(type: 'courrier' | 'lre') {
  return createOutbound({
    actor: user.email,
    module: 'reclamations',
    targetRef: crypto.randomUUID(),
    channel: type === 'lre' ? 'lettre_recommandee_electronique' : 'courrier_simple',
    recipient: type === 'lre' ? 'ada@example.org' : '75001 Paris',
    subject: 'Courrier',
    body: 'Bonjour',
    document: { nom: 'lettre.pdf', sha256: 'a'.repeat(64) },
    idempotencyKey: crypto.randomUUID()
  }).activity
}

function dispatchInput(activityId: number, threadId: string) {
  return {
    channel: 'courrier' as const,
    activityId,
    threadId,
    name: 'Courrier',
    text: 'Bonjour',
    document: {
      name: 'lettre.pdf',
      mediaType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.7')
    },
    delivery: {
      kind: 'postal' as const,
      country: 'FR',
      lines: ['', 'Ada', '', '1 rue de Pierre', '', '75001 Paris']
    }
  }
}

function electronicInput(activityId: number, threadId: string) {
  return {
    channel: 'lre' as const,
    activityId,
    threadId,
    name: 'LRE',
    text: 'Bonjour',
    document: {
      name: 'lettre.pdf',
      mediaType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.7')
    },
    delivery: {
      kind: 'electronic' as const,
      email: 'ada@example.org',
      legalStatus: 'PROFESSIONAL' as const,
      firstName: '',
      lastName: '',
      company: 'Bailleur'
    }
  }
}
