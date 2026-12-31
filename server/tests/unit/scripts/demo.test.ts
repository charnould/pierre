import { describe, expect, it } from 'bun:test'

import type { ActivityFeedSyncData } from '../../../../shared/activities'
import type { InsuranceResponse } from '../../../../shared/insurance'
import { createApp } from '../../../app'
import { seedDemo } from '../../../scripts/demo'
import { DEMO_COLLABORATORS } from '../../../scripts/demo/scenarios'
import { closeReadonlyDatastore } from '../../../utils/datastore-db'
import { deleteAllUsers } from '../../../utils/handle-user'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const app = createApp()

withTestDatastore('demo_seeder', {
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

async function signIn(email: string, password: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

describe('bun run demo (isolated seeder)', () => {
  it('seeds a full demo instance, populates avatars & unread dots across all 4 boards, and refuses non-empty or prod databases', async () => {
    closeReadonlyDatastore()
    const today = '2026-12-22'
    const adminPassword = 'demo-admin-password-123'

    const result = await seedDemo({
      today,
      skipKnowledgeBuild: true,
      adminPassword
    })
    expect(result.today).toBe(today)
    expect(result.collaboratorCount).toBe(DEMO_COLLABORATORS.length)

    // Refuses to run on a non-empty database
    await expect(seedDemo({ today, skipKnowledgeBuild: true })).rejects.toThrow('Base non vierge')

    // Refuses in production
    const prevNodeEnv = Bun.env['NODE_ENV']
    Bun.env['NODE_ENV'] = 'production'
    try {
      await expect(seedDemo({ today, skipKnowledgeBuild: true })).rejects.toThrow(
        'NODE_ENV=production'
      )
    } finally {
      if (prevNodeEnv === undefined) delete Bun.env['NODE_ENV']
      else Bun.env['NODE_ENV'] = prevNodeEnv
    }

    const cookie = await signIn(result.adminEmail, adminPassword)

    // 1. Collaborators, display names & WebP avatars
    const usersRes = await app.request('/users', {
      headers: { Cookie: cookie }
    })
    expect(usersRes.status).toBe(200)
    const usersBody = (await usersRes.json()) as {
      data: Array<{
        email: string
        displayName: string
        hasAvatar: boolean
        avatarBytes: number
      }>
    }
    for (const member of DEMO_COLLABORATORS) {
      const found = usersBody.data.find((u) => u.email === member.email)
      expect(found).toBeDefined()
      expect(found?.displayName).toBe(member.displayName)
      expect(found?.hasAvatar).toBe(true)
      expect(found?.avatarBytes).toBeGreaterThan(1000)

      const avatarRes = await app.request(`/avatars/${encodeURIComponent(member.email)}`, {
        headers: { Cookie: cookie }
      })
      expect(avatarRes.status).toBe(200)
      expect((await avatarRes.arrayBuffer()).byteLength).toBe(found!.avatarBytes)
    }

    // 2. Home personal stream: overdue, today, upcoming, delegated, unread notifications & boosts across all 4 boards
    const feedRes = await app.request(
      `/activities/feed?authors=${encodeURIComponent('@admin')}&unreadOnly=true&inboxLimit=50&authoredLimit=20&tasksLimit=50`,
      { headers: { Cookie: cookie } }
    )
    expect(feedRes.status).toBe(200)
    const feed = ((await feedRes.json()) as { data: ActivityFeedSyncData }).data

    const unreadByModule = new Map<string, Set<string>>()
    for (const item of feed.notifications) {
      if (item.read) continue
      const set = unreadByModule.get(item.module) ?? new Set<string>()
      set.add(item.targetRef)
      unreadByModule.set(item.module, set)
    }
    expect(unreadByModule.get('impayes')?.size).toBeGreaterThanOrEqual(2)
    expect(unreadByModule.get('reclamations')?.size).toBeGreaterThanOrEqual(2)
    expect(unreadByModule.get('relocation')?.size).toBeGreaterThanOrEqual(2)
    expect(unreadByModule.get('assurances')?.size).toBeGreaterThanOrEqual(2)

    expect(feed.notifications.some((item) => item.boost != null)).toBe(true)
    expect(feed.tasksMine.filter((t) => (t.dueOn ?? '') < today).length).toBeGreaterThanOrEqual(3)
    expect(feed.tasksMine.filter((t) => t.dueOn === today).length).toBeGreaterThanOrEqual(2)
    expect(feed.tasksMine.filter((t) => (t.dueOn ?? '') > today).length).toBeGreaterThanOrEqual(3)
    expect(feed.tasksDelegated.length).toBeGreaterThanOrEqual(3)
    expect(feed.tasksDelegated.some((t) => (t.dueOn ?? '') < today)).toBe(true)

    // 3. Key module endpoints & insurance PDFs all return 200
    const insRes = await app.request('/insurance', {
      headers: { Cookie: cookie }
    })
    expect(insRes.status).toBe(200)
    const insBody = ((await insRes.json()) as { data: InsuranceResponse }).data
    expect(insBody.cases.filter((c) => c.statut === 'a_valider').length).toBe(20)

    const pendingBail = insBody.cases.find((c) => c.statut === 'a_valider')!.id_bail
    const detailRes = await app.request(`/insurance/${encodeURIComponent(pendingBail)}`, {
      headers: { Cookie: cookie }
    })
    expect(detailRes.status).toBe(200)
    const detailBody = (await detailRes.json()) as { data: { id_document: string | null } }
    expect(detailBody.data.id_document).toBeTruthy()

    const pdfRes = await app.request(
      `/documents/${encodeURIComponent(detailBody.data.id_document!)}/content`,
      { headers: { Cookie: cookie } }
    )
    expect(pdfRes.status).toBe(200)
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf')

    const ledgerRes = await app.request('/ledger', {
      headers: { Cookie: cookie }
    })
    expect(ledgerRes.status).toBe(200)

    const relocRes = await app.request('/relocation', {
      headers: { Cookie: cookie }
    })
    expect(relocRes.status).toBe(200)

    const autoRes = await app.request('/automations', {
      headers: { Cookie: cookie }
    })
    expect(autoRes.status).toBe(200)

    const intakeRes = await app.request('/intakes', {
      headers: { Cookie: cookie }
    })
    expect(intakeRes.status).toBe(200)

    const bulkRes = await app.request('/bulk', { headers: { Cookie: cookie } })
    expect(bulkRes.status).toBe(200)

    const firstBail = insBody.cases[0]?.id_bail
    expect(firstBail).toBeTruthy()
    const tlRes = await app.request(`/timeline?id_bail=${encodeURIComponent(firstBail!)}`, {
      headers: { Cookie: cookie }
    })
    expect(tlRes.status).toBe(200)
  })
})
