import { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, it } from 'bun:test'

import { emptyBulkOperationDefinition } from '../../../../shared/bulk-operations'
import { createApp } from '../../../app'
import { createActivity } from '../../../utils/activities/write'
import {
  drainBulkJobs,
  setBulkClockForTests,
  stopBulkScheduler
} from '../../../utils/bulk/scheduler/queue'
import { setBulkTransportForTests } from '../../../utils/bulk/scheduler/transport'
import { executeBulkOperation } from '../../../utils/bulk/send'
import { createBulkOperation } from '../../../utils/bulk/store'
import { insertContactIfAbsent } from '../../../utils/contacts'
import { closeReadonlyDatastore, openDatastore } from '../../../utils/datastore-db'
import { deleteAllUsers } from '../../../utils/handle-user'
import { emptyProviders, writeProviders } from '../../../utils/providers'
import { writeSetup } from '../../../utils/setup-store'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const originalFetch = globalThis.fetch
const app = createApp()

const paths = withTestDatastore('p0_security_integrity', {
  scope: 'each',
  afterInit: async () => {
    await seedInstanceSetup()
    await writeProviders(emptyProviders())
  },
  beforeCleanup: async () => {
    stopBulkScheduler()
    setBulkTransportForTests(null)
    setBulkClockForTests(null)
    globalThis.fetch = originalFetch
    await deleteAllUsers()
  }
})

async function signIn(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
})

describe('P0 security and data integrity regressions', () => {
  it('sandboxes SVG served from GET /setup/chatbots/icons/icon.svg', async () => {
    await createTestUser({
      email: 'viewer@example.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    })
    const cookie = await signIn('viewer@example.org')
    await writeSetup(
      'chatbots/icons/icon.svg',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>')
    )

    const res = await app.request('/setup/chatbots/icons/icon.svg', {
      headers: { Cookie: cookie }
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/svg+xml')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
  })

  it('forbids GET /timeline and bail activity writes for users with no modules', async () => {
    await createTestUser({
      email: 'writer@example.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    })
    await createTestUser({
      email: 'nomod@example.org',
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    })
    const nomodCookie = await signIn('nomod@example.org')

    const activity = createActivity('writer', {
      module: 'bail',
      targetRef: 'BAIL-1',
      type: 'tache',
      subject: 'Relance téléphonique',
      content: 'Appeler le locataire',
      dueOn: '2026-06-01',
      assignees: ['writer']
    })

    const timelineRes = await app.request('/timeline?id_bail=BAIL-1', {
      headers: { Cookie: nomodCookie }
    })
    expect(timelineRes.status).toBe(403)

    const patchRes = await app.request(`/activities/${activity.id}`, {
      method: 'PATCH',
      headers: { Cookie: nomodCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'completeTask', result: 'ok' })
    })
    expect(patchRes.status).toBe(403)

    const deleteRes = await app.request(`/activities/${activity.id}`, {
      method: 'DELETE',
      headers: { Cookie: nomodCookie }
    })
    expect(deleteRes.status).toBe(403)
  })

  it('rejects cross-DB login collisions in POST /admin/users/import with 400 instead of 500', async () => {
    await createTestUser({
      email: 'admin@example.org',
      isAdministrator: true,
      moduleIds: ['tickets'],
      profileId: null
    })
    await createTestUser({
      email: 'alice@domain-a.org',
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    })
    const adminCookie = await signIn('admin@example.org')

    const form = new FormData()
    form.append(
      'file',
      new File(['alice@domain-b.org,ValidPassword123!\n'], 'users.csv', {
        type: 'text/csv'
      })
    )
    const res = await app.request('/admin/users/import', {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: form
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_csv')
  })

  it('rejects non-object JSON in PUT /admin/providers with 400 instead of 500', async () => {
    await createTestUser({
      email: 'admin@example.org',
      isAdministrator: true,
      moduleIds: ['tickets'],
      profileId: null
    })
    const adminCookie = await signIn('admin@example.org')

    const res = await app.request('/admin/providers', {
      method: 'PUT',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: 'null'
    })
    expect(res.status).toBe(400)
  })

  it('dispatches bulk fallback steps to real providers and never emits sent on failure', async () => {
    const now = new Date(Date.now() + 60_000)
    setBulkClockForTests({ now: () => now })
    const db = new Database(paths.database)
    db.run(`
      CREATE TABLE ecritures_locataires (
        id_bail TEXT, id_client TEXT, variation_dette_ttc_en_euros REAL, exigible_le TEXT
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
    insertContactIfAbsent(db, '+33612345678', 'sms_compatible')
    db.close()

    const operation = createBulkOperation('alice', {
      name: 'Relance SMS',
      definition: {
        ...emptyBulkOperationDefinition(),
        delivery: {
          kind: 'fallback',
          steps: [
            {
              medium: 'sms',
              action: 'Relancer par SMS',
              body: 'Bonjour {{nom}}',
              placeholderBindings: { nom: 'noms_titulaires' }
            }
          ]
        }
      }
    })

    // With no RCS/SMS provider configured, real dispatch fails without ever marking sent or advancing bucket.
    await executeBulkOperation('alice@example.org', operation.id, {
      mode: 'send',
      clientCommandId: 'real-sms-fail'
    })
    stopBulkScheduler()
    await drainBulkJobs(now)

    using ro = openDatastore()
    const statuses = ro
      .query<{ statut: string }, []>(
        `SELECT statut FROM activites WHERE type = 'message_sortant' AND id_bail = 'LOC-1'`
      )
      .all()
      .map((row) => row.statut)
    expect(statuses).toEqual(['echoue'])
    const bucketChanges = ro
      .query<{ n: number }, []>(
        `SELECT COUNT(*) AS n FROM activites WHERE type = 'changement_statut' AND id_bail = 'LOC-1'`
      )
      .get()?.n
    expect(bucketChanges).toBe(0)
  })

  it('isolates private collectes and automatisations activities from non-mentioned collaborators', async () => {
    await createTestUser({
      email: 'owner@example.org',
      isAdministrator: false,
      moduleIds: ['intake', 'automations'],
      profileId: null
    })
    await createTestUser({
      email: 'other@example.org',
      isAdministrator: false,
      moduleIds: ['intake', 'automations'],
      profileId: null
    })
    using db = openDatastore()
    db.run(
      `INSERT INTO intakes (id, name, description, table_name, created_by, created_at, mentions, column_types, payload)
       VALUES ('INT-PRIV', 'Privée', '', 'intake_priv', 'owner@example.org', '2026-01-01T00:00:00Z', '[]', '{}', '{}')`
    )
    db.run(
      `INSERT INTO automations (id, type, name, description, status, created_by, mentions, schedule, payload)
       VALUES ('AUT-PRIV', 'report', 'Privée', '', 'paused', 'owner@example.org', '[]', '{}', '{}')`
    )
    createActivity('owner', {
      module: 'collectes',
      targetRef: 'INT-PRIV',
      type: 'note',
      content: 'Note confidentielle collecte'
    })
    createActivity('owner', {
      module: 'automatisations',
      targetRef: 'AUT-PRIV',
      type: 'note',
      content: 'Note confidentielle automatisation'
    })

    const ownerCookie = await signIn('owner@example.org')
    const otherCookie = await signIn('other@example.org')

    const otherList = await app.request('/activities', {
      headers: { Cookie: otherCookie }
    })
    expect(otherList.status).toBe(200)
    const otherBody = (await otherList.json()) as {
      data: Array<{ targetRef: string }>
    }
    expect(otherBody.data.map((item) => item.targetRef)).toEqual([])

    const otherDirect = await app.request('/activities?module=collectes&targetRef=INT-PRIV', {
      headers: { Cookie: otherCookie }
    })
    expect(otherDirect.status).toBe(403)

    const otherPost = await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: otherCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'automatisations',
        targetRef: 'AUT-PRIV',
        type: 'note',
        content: 'Intrusion'
      })
    })
    expect(otherPost.status).toBe(403)

    const ownerList = await app.request('/activities', {
      headers: { Cookie: ownerCookie }
    })
    expect(ownerList.status).toBe(200)
    const ownerBody = (await ownerList.json()) as {
      data: Array<{ targetRef: string }>
    }
    expect(ownerBody.data.map((item) => item.targetRef).toSorted()).toEqual([
      'AUT-PRIV',
      'INT-PRIV'
    ])
  })
})
