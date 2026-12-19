import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { emptyBulkOperationDefinition } from '../../../../../shared/bulk-operations'
import { get_activity_by_idempotency_key } from '../../../../utils/activities/rows'
import { handle_rich_rcs_reply } from '../../../../utils/bulk/rich-rcs'
import {
  arm_bulk_scheduler,
  drain_bulk_jobs,
  set_bulk_clock_for_tests,
  start_bulk_scheduler,
  stop_bulk_scheduler
} from '../../../../utils/bulk/scheduler/queue'
import {
  set_bulk_transaction_hook_for_tests,
  set_bulk_transport_for_tests
} from '../../../../utils/bulk/scheduler/transport'
import { execute_bulk_operation } from '../../../../utils/bulk/send'
import { create_bulk_operation, update_bulk_operation } from '../../../../utils/bulk/store'
import { next_status_timestamp } from '../../../../utils/communications/parsing'
import { create_inbound } from '../../../../utils/communications/storage'
import { insert_contact_if_absent } from '../../../../utils/contacts'
import {
  set_delivery_status_hook_for_tests,
  update_status
} from '../../../../utils/delivery-status'
import { setDatastoreRoot } from '../../../../utils/paths'
import { emptyProviders, writeProviders } from '../../../../utils/providers'
import { TELEMETRY_URL } from '../../../../utils/send-telemetry'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

const ORIGINAL_FETCH = globalThis.fetch
let now = new Date()

const paths = withTestDatastore('bulk_operations_send', {
  scope: 'each',
  afterInit: async (p) => {
    now = new Date(Date.now() + 60_000)
    set_bulk_clock_for_tests({ now: () => now })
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
    insert_contact_if_absent(db, 'ada@example.org', 'ok')
    insert_contact_if_absent(db, '+33612345678', 'rcs_compatible')
    db.close()
  },
  beforeCleanup: () => {
    stop_bulk_scheduler()
    set_delivery_status_hook_for_tests(null)
    set_bulk_transaction_hook_for_tests(null)
    set_bulk_transport_for_tests(null)
    set_bulk_clock_for_tests(null)
    globalThis.fetch = ORIGINAL_FETCH
  }
})

describe('bulk execution', () => {
  it('keeps inline fallback content in the operation without duplicating it in jobs', async () => {
    const operation = create_bulk_operation('alice', {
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
    set_bulk_transport_for_tests(async () => 'accepted')
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'fallback'
    })
    await drain_bulk_jobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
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
    expect(JSON.parse(run.details)).toMatchObject({ mode: 'envoi', source: 'ecritures_locataires' })
    expect(storedOperation.delivery.steps[0].body).toContain('{{nom}}')
    expect(job.payload).not.toContain('Bonjour {{nom}}')
    expect(
      get_activity_by_idempotency_key(`bulk:${result.executionId}:recipient:LOC-1:attempt:0`)
        ?.content
    ).toContain('Bonjour Ada')
  })

  it('loads the current definition inside the execution transaction', async () => {
    const stale = create_bulk_operation('alice', {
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
    update_bulk_operation(stale.id, 'alice', {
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
    set_bulk_transport_for_tests(async () => 'accepted')

    const result = await execute_bulk_operation('alice@example.org', stale.id, {
      mode: 'send',
      clientCommandId: 'transactional-definition'
    })
    await drain_bulk_jobs(now)

    const activity = get_activity_by_idempotency_key(
      `bulk:${result.executionId}:recipient:LOC-1:attempt:0`
    )
    expect(activity?.content).toContain('NOUVEAU')
    expect(activity?.content).not.toContain('ANCIEN')
  })

  it('rolls back activity creation with its job link and retries idempotently', async () => {
    const operation = create_bulk_operation('alice', {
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
    set_bulk_transport_for_tests(async () => 'accepted')
    set_bulk_transaction_hook_for_tests((point) => {
      if (point === 'fallback_created') throw new Error('injected transaction failure')
    })
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'atomic-retry'
    })
    await drain_bulk_jobs(now)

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

    set_bulk_transaction_hook_for_tests(null)
    now = new Date(now.getTime() + 1_000)
    await drain_bulk_jobs(now)
    set_delivery_status_hook_for_tests(() => {
      throw new Error('injected status failure')
    })
    now = new Date(now.getTime() + 20_000)
    await drain_bulk_jobs(now)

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

    set_delivery_status_hook_for_tests(null)
    now = new Date(now.getTime() + 1_000)
    await drain_bulk_jobs(now)
    now = new Date(now.getTime() + 20_000)
    await drain_bulk_jobs(now)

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
      async (url: URL | RequestInfo, init?: BunFetchRequestInit | RequestInit) => {
        const target = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
        if (target === TELEMETRY_URL) return new Response(null, { status: 204 })
        const reference = JSON.parse(typeof init?.body === 'string' ? init.body : '').messages
          .msg[0].reference
        return new Response(
          JSON.stringify({
            errorCode: 0,
            messages: { msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }] }
          }),
          { status: 200 }
        )
      },
      { preconnect: () => {} }
    )
    const operation = create_bulk_operation('alice', {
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
                    suggestions: [{ action: 'Reply', label: 'Suite', postbackdata: 'suite' }]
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
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich'
    })
    await drain_bulk_jobs(now)
    const first = get_activity_by_idempotency_key(
      `bulk:${result.executionId}:recipient:LOC-1:node:message_1`
    )!
    expect(first).toMatchObject({ type: 'message_sortant', channel: 'rcs', status: 'envoye' })
    const inbound = create_inbound({
      module: 'impayes',
      targetRef: 'LOC-1',
      channel: 'rcs',
      senderRole: 'locataire',
      body: 'Suite',
      occurredAt: next_status_timestamp(first, now),
      threadId: first.threadId ?? first.id,
      idempotencyKey: 'cm:reply-1'
    })
    const replyPayload = {
      event: { custom: { label: 'Suite', postbackdata: 'suite' } },
      messageContext: `${first.id}`
    }
    expect(handle_rich_rcs_reply(first, inbound, replyPayload)).toBe(true)
    expect(handle_rich_rcs_reply(first, inbound, replyPayload)).toBe(false)
    now = new Date(now.getTime() + 1_000)
    await drain_bulk_jobs(now)
    const second = get_activity_by_idempotency_key(
      `bulk:${result.executionId}:recipient:LOC-1:node:message_2`
    )!
    update_status({
      activity_id: second.id,
      type: 'rcs',
      statut: 'delivered',
      occurred_at: next_status_timestamp(second, now)
    })
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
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
    const operation = create_bulk_operation('alice', {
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
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich-no-token'
    })
    await drain_bulk_jobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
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
      async (url: URL | RequestInfo, init?: BunFetchRequestInit | RequestInit) => {
        const target = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
        if (target === TELEMETRY_URL) return new Response(null, { status: 204 })
        const reference = JSON.parse(typeof init?.body === 'string' ? init.body : '').messages
          .msg[0].reference
        return new Response(
          JSON.stringify({
            errorCode: 0,
            messages: { msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }] }
          }),
          { status: 200 }
        )
      },
      { preconnect: () => {} }
    )
    const operation = create_bulk_operation('alice', {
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
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'rich-timeout'
    })
    await drain_bulk_jobs(now)
    now = new Date(now.getTime() + 2 * 60 * 60 * 1000 + 1)
    await drain_bulk_jobs(now)
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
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
      async (url: URL | RequestInfo) => {
        const target = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
        if (target !== TELEMETRY_URL) fetchCalls += 1
        return new Response('{}', { status: 200 })
      },
      { preconnect: () => {} }
    )
    const operation = create_bulk_operation('alice', {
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
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'apply_without_send',
      clientCommandId: 'apply-no-send'
    })
    const activity = get_activity_by_idempotency_key(
      `bulk:${result.executionId}:recipient:LOC-1:attempt:0`
    )!
    expect(activity).toMatchObject({
      type: 'message_sortant',
      status: 'hors_envoi',
      channel: 'email'
    })
    expect(activity.type === 'message_sortant' ? activity.details.action : null).toBe('Courriel')
    expect(activity.content).toContain('Bonjour Ada')
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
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
    const operation = create_bulk_operation('alice', {
      name: 'Brouillon',
      definition: emptyBulkOperationDefinition()
    })
    expect(
      operation.definition.delivery.kind === 'fallback' && operation.definition.delivery.steps[0]
    ).toMatchObject({
      body: ''
    })
    await expect(
      execute_bulk_operation('alice@example.org', operation.id, {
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
    set_bulk_transport_for_tests(async () => {
      entered()
      return gate
    })
    const operation = create_bulk_operation('alice', {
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
    const result = await execute_bulk_operation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'blocked'
    })
    start_bulk_scheduler()
    await enteredGate
    const db = new Database(`${paths.root}/datastore.sqlite`, { readonly: true })
    expect(
      db
        .query<{ report_status: string }, [string]>(
          `SELECT report_status FROM bulk_jobs WHERE execution_id = ?`
        )
        .get(result.executionId)?.report_status
    ).toBe('in_progress')
    db.close()
    release('accepted')
    await drain_bulk_jobs(now)
  })

  it('schedules one retry when the datastore cannot be read', () => {
    const original = globalThis.setTimeout
    const delays: number[] = []
    globalThis.setTimeout = ((_: TimerHandler, delay?: number) => {
      delays.push(delay ?? 0)
      return 1 as unknown as ReturnType<typeof setTimeout>
    }) as unknown as typeof setTimeout
    try {
      set_bulk_clock_for_tests(null)
      setDatastoreRoot(`${paths.root}/absent`)
      arm_bulk_scheduler()
      expect(delays).toEqual([60_000])
    } finally {
      globalThis.setTimeout = original
      setDatastoreRoot(paths.root)
      set_bulk_clock_for_tests({ now: () => now })
    }
  })
})
