import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { emptyBulkOperationDefinition } from '../../../../../shared/bulk-operations'
import { getActivityByIdempotencyKey } from '../../../../utils/activities/rows'
import { handleRichRcsReply } from '../../../../utils/bulk/rich-rcs'
import {
  armBulkScheduler,
  drainBulkJobs,
  setBulkClockForTests,
  startBulkScheduler,
  stopBulkScheduler
} from '../../../../utils/bulk/scheduler/queue'
import {
  setBulkTransactionHookForTests,
  setBulkTransportForTests
} from '../../../../utils/bulk/scheduler/transport'
import { executeBulkOperation } from '../../../../utils/bulk/send'
import { createBulkOperation, updateBulkOperation } from '../../../../utils/bulk/store'
import { nextStatusTimestamp } from '../../../../utils/communications/parsing'
import { createInbound } from '../../../../utils/communications/storage'
import { insertContactIfAbsent } from '../../../../utils/contacts'
import { setDeliveryStatusHookForTests, updateStatus } from '../../../../utils/delivery-status'
import { setDatastoreRoot } from '../../../../utils/paths'
import { emptyProviders, writeProviders } from '../../../../utils/providers'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

const originalFetch = globalThis.fetch
let now = new Date()

const paths = withTestDatastore('bulk_operations_send', {
  scope: 'each',
  afterInit: async (p) => {
    now = new Date(Date.now() + 60_000)
    setBulkClockForTests({ now: () => now })
    await seedInstanceSetup()
    await writeProviders(emptyProviders())
    const db = new Database(p.database)
    db.run(`
      CREATE TABLE ecritures_locataires (
        id_bail TEXT, id_client TEXT, variation_dette_ttc_en_euros REAL,
        exigible_le TEXT
      )
    `)
    db.run(`
      CREATE TABLE baux (
        id_bail TEXT, id_client TEXT, noms_titulaires TEXT,
        emails_titulaires TEXT, telephones_titulaires TEXT
      )
    `)
    db.run(`INSERT INTO ecritures_locataires VALUES ('LOC-1', 'CLI-1', 40, '2026-01-01')`)
    db.run(`INSERT INTO lease_balances VALUES ('LOC-1', 4000)`)
    db.run(`INSERT INTO baux VALUES ('LOC-1', 'CLI-1', 'Ada', 'ada@example.org', '+33612345678')`)
    insertContactIfAbsent(db, 'ada@example.org', 'ok')
    insertContactIfAbsent(db, '+33612345678', 'rcs_compatible')
    db.close()
  },
  beforeCleanup: () => {
    stopBulkScheduler()
    setDeliveryStatusHookForTests(null)
    setBulkTransactionHookForTests(null)
    setBulkTransportForTests(null)
    setBulkClockForTests(null)
    globalThis.fetch = originalFetch
  }
})

describe('bulk execution', () => {
  it('keeps inline fallback content in the operation without duplicating it in jobs', async () => {
    const operation = createBulkOperation('alice', {
      name: 'Relance',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance {{id}}',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { id: 'id_bail', nom: 'noms_titulaires' }
            }
          ]
        }
      }
    })
    setBulkTransportForTests(async () => 'accepted')
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'fallback'
    })
    await drainBulkJobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const run = db
      .query<{ reference_fournisseur: string; details: string }, [string]>(
        `SELECT reference_fournisseur, details FROM activites WHERE type = 'campagne' AND reference_fournisseur = ?`
      )
      .get(result.executionId)!
    const job = db
      .query<{ payload: string }, [string]>('SELECT payload FROM bulk_jobs WHERE execution_id = ?')
      .get(result.executionId)!
    const storedOperation = JSON.parse(
      db
        .query<{ payload: string }, [string]>('SELECT payload FROM bulk_operations WHERE id = ?')
        .get(operation.id)!.payload
    )
    db.close()
    expect(run.reference_fournisseur).toBe(result.executionId)
    expect(JSON.parse(run.details)).toMatchObject({
      mode: 'envoi',
      source: 'ecritures_locataires'
    })
    expect(storedOperation.delivery.steps[0].body).toContain('{{nom}}')
    expect(job.payload).not.toContain('Bonjour {{nom}}')
    expect(
      getActivityByIdempotencyKey(`bulk:${result.executionId}:recipient:LOC-1:attempt:0`)?.content
    ).toContain('Bonjour Ada')
  })

  it('loads the current definition inside the execution transaction', async () => {
    const stale = createBulkOperation('alice', {
      name: 'Relance',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance',
              body: 'ANCIEN',
              placeholderBindings: {}
            }
          ]
        }
      }
    })
    updateBulkOperation(stale.id, 'alice', {
      definition: {
        ...stale.definition,
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance',
              body: 'NOUVEAU',
              placeholderBindings: {}
            }
          ]
        }
      }
    })
    setBulkTransportForTests(async () => 'accepted')

    const result = await executeBulkOperation('alice@example.org', stale.id, {
      mode: 'send',
      clientCommandId: 'transactional-definition'
    })
    await drainBulkJobs(now)

    const activity = getActivityByIdempotencyKey(
      `bulk:${result.executionId}:recipient:LOC-1:attempt:0`
    )
    expect(activity?.content).toContain('NOUVEAU')
    expect(activity?.content).not.toContain('ANCIEN')
  })

  it('rolls back activity creation with its job link and retries idempotently', async () => {
    const operation = createBulkOperation('alice', {
      name: 'Relance atomique',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance',
              body: 'Bonjour',
              placeholderBindings: {}
            }
          ]
        }
      }
    })
    setBulkTransportForTests(async () => 'accepted')
    setBulkTransactionHookForTests((point) => {
      if (point === 'fallback_created') throw new Error('injected transaction failure')
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'atomic-retry'
    })
    await drainBulkJobs(now)

    let db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
    expect(
      db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'message_sortant'`
        )
        .get(`bulk:${result.executionId}:%`)?.n
    ).toBe(0)
    expect(
      db
        .query<{ activity_id: number | null; attempts: number }, [string]>(
          'SELECT activity_id, attempts FROM bulk_jobs WHERE execution_id = ?'
        )
        .get(result.executionId)
    ).toEqual({ activity_id: null, attempts: 1 })
    db.close()

    setBulkTransactionHookForTests(null)
    now = new Date(now.getTime() + 1_000)
    await drainBulkJobs(now)
    setDeliveryStatusHookForTests(() => {
      throw new Error('injected status failure')
    })
    now = new Date(now.getTime() + 20_000)
    await drainBulkJobs(now)

    db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
    expect(
      db
        .query<{ type: string }, [string]>(
          `SELECT type FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'message_sortant'`
        )
        .get(`bulk:${result.executionId}:%`)?.type
    ).toBe('message_sortant')
    expect(
      db
        .query<{ report_status: string }, [string]>(
          'SELECT report_status FROM bulk_jobs WHERE execution_id = ?'
        )
        .get(result.executionId)?.report_status
    ).toBe('in_progress')
    db.close()

    setDeliveryStatusHookForTests(null)
    now = new Date(now.getTime() + 1_000)
    await drainBulkJobs(now)
    now = new Date(now.getTime() + 20_000)
    await drainBulkJobs(now)

    db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
    expect(
      db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'message_sortant'`
        )
        .get(`bulk:${result.executionId}:%`)?.n
    ).toBe(1)
    expect(
      db
        .query<{ report_status: string }, [string]>(
          'SELECT report_status FROM bulk_jobs WHERE execution_id = ?'
        )
        .get(result.executionId)?.report_status
    ).toBe('ok')
    db.close()
  })

  it('sends rich RCS, follows an exact postback, and applies effects once', async () => {
    await writeProviders({
      ...emptyProviders(),
      rcsToken: 'token',
      rcsFrom: 'PIERRE',
      rcsSecret: 's'
    })
    globalThis.fetch = Object.assign(
      async (_url: URL | RequestInfo, init?: BunFetchRequestInit | RequestInit) => {
        const reference = JSON.parse(typeof init?.body === 'string' ? init.body : '').messages
          .msg[0].reference
        return new Response(
          JSON.stringify({
            errorCode: 0,
            messages: {
              msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }]
            }
          }),
          { status: 200 }
        )
      },
      { preconnect: () => {} }
    )
    const operation = createBulkOperation('alice', {
      name: 'Parcours',
      definition: {
        ...emptyBulkOperationDefinition(),
        bucketId: 'Amiable',
        delivery: {
          kind: 'rich_rcs',
          action: 'Relancer',
          replyTimeoutHours: 72,
          placeholderBindings: { nom: 'noms_titulaires' },
          nodes: [
            {
              id: 'message_1',
              body: 'Bonjour {{nom}}',
              richContent: {
                conversation: [
                  {
                    text: 'Bonjour {{nom}}',
                    suggestions: [
                      {
                        action: 'Reply',
                        label: 'Suite',
                        postbackdata: 'suite'
                      }
                    ]
                  }
                ]
              },
              transitions: { suite: 'message_2' }
            },
            {
              id: 'message_2',
              body: 'Merci {{nom}}',
              richContent: { conversation: [{ text: 'Merci {{nom}}' }] },
              transitions: {}
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich'
    })
    await drainBulkJobs(now)
    const first = getActivityByIdempotencyKey(
      `bulk:${result.executionId}:recipient:LOC-1:node:message_1`
    )!
    expect(first).toMatchObject({
      type: 'message_sortant',
      channel: 'rcs',
      status: 'envoye'
    })
    const inbound = createInbound({
      module: 'impayes',
      targetRef: 'LOC-1',
      channel: 'rcs',
      senderRole: 'locataire',
      body: 'Suite',
      occurredAt: nextStatusTimestamp(first, now),
      threadId: first.threadId ?? first.id,
      idempotencyKey: 'cm:reply-1'
    })
    const replyPayload = {
      event: { custom: { label: 'Suite', postbackdata: 'suite' } },
      messageContext: `${first.id}`
    }
    expect(handleRichRcsReply(first, inbound, replyPayload)).toBe(true)
    expect(handleRichRcsReply(first, inbound, replyPayload)).toBe(false)
    now = new Date(now.getTime() + 1_000)
    await drainBulkJobs(now)
    const second = getActivityByIdempotencyKey(
      `bulk:${result.executionId}:recipient:LOC-1:node:message_2`
    )!
    updateStatus({
      activity_id: second.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: nextStatusTimestamp(second, now)
    })
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    expect(
      db
        .query<{ report_status: string }, [string]>(
          'SELECT report_status FROM bulk_jobs WHERE execution_id = ?'
        )
        .get(result.executionId)?.report_status
    ).toBe('ok')
    expect(
      db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'changement' AND objet = 'etape'`
        )
        .get(`bulk:${result.executionId}:%`)?.n
    ).toBe(1)
    db.close()
  })

  it('fails rich RCS terminally when CM is not configured', async () => {
    const operation = createBulkOperation('alice', {
      name: 'Parcours',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'rich_rcs',
          action: 'Relancer',
          replyTimeoutHours: 72,
          placeholderBindings: {},
          nodes: [
            {
              id: 'message_1',
              body: 'Bonjour',
              richContent: { conversation: [{ text: 'Bonjour' }] },
              transitions: {}
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich-no-token'
    })
    await drainBulkJobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const job = db
      .query<{ report_status: string; outcome: string }, [string]>(
        'SELECT report_status, outcome FROM bulk_jobs WHERE execution_id = ?'
      )
      .get(result.executionId)!
    db.close()
    expect(job.report_status).toBe('ko')
    expect(job.outcome).toContain('send_failed')
  })

  it('expires an unanswered interactive node at the configured deadline', async () => {
    await writeProviders({
      ...emptyProviders(),
      rcsToken: 'token',
      rcsFrom: 'PIERRE',
      rcsSecret: 's'
    })
    globalThis.fetch = Object.assign(
      async (_url: URL | RequestInfo, init?: BunFetchRequestInit | RequestInit) => {
        const reference = JSON.parse(typeof init?.body === 'string' ? init.body : '').messages
          .msg[0].reference
        return new Response(
          JSON.stringify({
            errorCode: 0,
            messages: {
              msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }]
            }
          }),
          { status: 200 }
        )
      },
      { preconnect: () => {} }
    )
    const operation = createBulkOperation('alice', {
      name: 'Expiration',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'rich_rcs',
          action: 'Relancer',
          replyTimeoutHours: 2,
          placeholderBindings: {},
          nodes: [
            {
              id: 'message_1',
              body: 'Répondez',
              richContent: {
                conversation: [
                  {
                    text: 'Répondez',
                    suggestions: [{ action: 'Reply', label: 'Oui', postbackdata: 'oui' }]
                  }
                ]
              },
              transitions: { oui: null }
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich-timeout'
    })
    await drainBulkJobs(now)
    now = new Date(now.getTime() + 2 * 60 * 60 * 1000 + 1)
    await drainBulkJobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const job = db
      .query<{ report_status: string; outcome: string }, [string]>(
        'SELECT report_status, outcome FROM bulk_jobs WHERE execution_id = ?'
      )
      .get(result.executionId)!
    db.close()
    expect(job.report_status).toBe('ko')
    expect(job.outcome).toContain('reply_timeout')
  })

  it('records the same outbound activity without transport when applying without send', async () => {
    let fetchCalls = 0
    globalThis.fetch = Object.assign(
      async () => {
        fetchCalls += 1
        return new Response('{}', { status: 200 })
      },
      { preconnect: () => {} }
    )
    const operation = createBulkOperation('alice', {
      name: 'Relance',
      definition: {
        ...emptyBulkOperationDefinition(),
        bucketId: 'Amiable',
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance {{id}}',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { id: 'id_bail', nom: 'noms_titulaires' }
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'apply_without_send',
      clientCommandId: 'apply-no-send'
    })
    const activity = getActivityByIdempotencyKey(
      `bulk:${result.executionId}:recipient:LOC-1:attempt:0`
    )!
    expect(activity).toMatchObject({
      type: 'message_sortant',
      status: 'hors_envoi',
      channel: 'email'
    })
    expect(activity.type === 'message_sortant' ? activity.details.action : null).toBe('Courriel')
    expect(activity.content).toContain('Bonjour Ada')
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    expect(
      db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'message_sortant' AND statut = 'hors_envoi'`
        )
        .get(`bulk:${result.executionId}:%`)?.n
    ).toBe(1)
    expect(
      db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM activites
           WHERE cle_idempotence LIKE ? AND type = 'changement' AND objet = 'etape'`
        )
        .get(`bulk:${result.executionId}:%`)?.n
    ).toBe(1)
    expect(result.totals.applied).toBe(1)
    db.close()
    expect(fetchCalls).toBe(0)
  })

  it('refuses to execute an incomplete delivery', async () => {
    const operation = createBulkOperation('alice', {
      name: 'Brouillon',
      definition: emptyBulkOperationDefinition()
    })
    expect(
      operation.definition.delivery.kind === 'fallback' && operation.definition.delivery.steps[0]
    ).toMatchObject({
      body: ''
    })
    await expect(
      executeBulkOperation('alice@example.org', operation.id, {
        mode: 'send',
        clientCommandId: 'incomplete'
      })
    ).rejects.toThrow('Le contenu de chaque message est requis.')
  })

  it('returns while a due job is still blocked', async () => {
    let release!: (decision: 'accepted') => void
    let entered!: () => void
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<'accepted'>((resolve) => {
      release = resolve
    })
    setBulkTransportForTests(async () => {
      entered()
      return gate
    })
    const operation = createBulkOperation('alice', {
      name: 'Relance',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance',
              body: 'Bonjour',
              placeholderBindings: {}
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'blocked'
    })
    startBulkScheduler()
    await enteredGate
    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    expect(
      db
        .query<{ report_status: string }, [string]>(
          `SELECT report_status FROM bulk_jobs WHERE execution_id = ?`
        )
        .get(result.executionId)?.report_status
    ).toBe('in_progress')
    db.close()
    release('accepted')
    await drainBulkJobs(now)
  })

  it('schedules one retry when the datastore cannot be read', () => {
    const original = globalThis.setTimeout
    const delays: number[] = []
    globalThis.setTimeout = ((_: TimerHandler, delay?: number) => {
      delays.push(delay ?? 0)
      return 1 as unknown as ReturnType<typeof setTimeout>
    }) as unknown as typeof setTimeout
    try {
      setBulkClockForTests(null)
      setDatastoreRoot(`${paths.root}/absent`)
      armBulkScheduler()
      expect(delays).toEqual([60_000])
    } finally {
      globalThis.setTimeout = original
      setDatastoreRoot(paths.root)
      setBulkClockForTests({ now: () => now })
    }
  })

  it('dispatches live fallback once without re-sending after 60s', async () => {
    await writeProviders({
      ...emptyProviders(),
      rcsToken: 'test-token',
      rcsFrom: 'PIERRE'
    })
    let sentCount = 0
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sentCount++
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        messages?: { msg?: Array<{ reference?: string }> }
      }
      const ref = body.messages?.msg?.[0]?.reference
      return new Response(
        JSON.stringify({
          errorCode: 0,
          messages: {
            msg: [{ reference: ref, status: 'Accepted', messageErrorCode: 0 }]
          }
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }
      )
    }) as unknown as typeof fetch

    const operation = createBulkOperation('alice', {
      name: 'Relance live',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'sms',
              action: 'Courriel',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { nom: 'noms_titulaires' }
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'live-once'
    })
    await drainBulkJobs(now)
    expect(sentCount).toBe(1)

    const db = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const job = db
      .query<{ report_status: string; run_at: string | null; payload: string }, [string]>(
        `SELECT report_status, run_at, payload FROM bulk_jobs WHERE execution_id = ?`
      )
      .get(result.executionId)
    db.close()
    expect(job?.report_status).toBe('in_progress')
    expect(job?.run_at).toBeNull()
    expect((JSON.parse(job!.payload) as { stage: string }).stage).toBe('awaiting_delivery')

    // Advancing clock beyond the 60s crash-recovery lease must NOT re-dispatch
    now = new Date(now.getTime() + 120_000)
    await drainBulkJobs(now)
    expect(sentCount).toBe(1)
  })

  it('advances past a skipped step when the active live fallback step fails', async () => {
    const db = new Database(paths.database)
    db.run(`UPDATE baux SET emails_titulaires = '' WHERE id_bail = 'LOC-1'`)
    db.close()
    await writeProviders({
      ...emptyProviders(),
      rcsToken: 'test-token',
      rcsFrom: 'PIERRE'
    })
    let calls = 0
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      calls++
      if (calls === 1) return new Response('provider error', { status: 500 })
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        messages?: { msg?: Array<{ reference?: string }> }
      }
      const ref = body.messages?.msg?.[0]?.reference
      return new Response(
        JSON.stringify({
          errorCode: 0,
          messages: {
            msg: [{ reference: ref, status: 'Accepted', messageErrorCode: 0 }]
          }
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }
      )
    }) as unknown as typeof fetch

    const operation = createBulkOperation('alice', {
      name: 'Relance skip',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'email',
              action: 'Courriel',
              subject: 'Relance',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { nom: 'noms_titulaires' }
            },
            {
              medium: 'rcs',
              action: 'Courriel',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { nom: 'noms_titulaires' }
            },
            {
              medium: 'sms',
              action: 'Courriel',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { nom: 'noms_titulaires' }
            }
          ]
        }
      }
    })
    const result = await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'live-skip-fail'
    })
    await drainBulkJobs(now)
    now = new Date(now.getTime() + 5_000)
    await drainBulkJobs(now)
    expect(calls).toBe(2)

    const ro = new Database(`${paths.root}/datastore.sqlite`, {
      readonly: true
    })
    const job = ro
      .query<{ report_status: string; run_at: string | null; payload: string }, [string]>(
        `SELECT report_status, run_at, payload FROM bulk_jobs WHERE execution_id = ?`
      )
      .get(result.executionId)
    ro.close()
    const parsed = JSON.parse(job!.payload) as {
      stage: string
      step_index: number
    }
    expect(parsed.stage).toBe('awaiting_delivery')
    expect(parsed.step_index).toBe(2)
    expect(job?.run_at).toBeNull()
  })
})
