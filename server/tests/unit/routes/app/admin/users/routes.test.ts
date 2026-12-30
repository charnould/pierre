import { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import { Hono } from 'hono'

import { createUser as postUserController } from '../../../../../../routes/admin/users/create'
import { importUsers as importUsersController } from '../../../../../../routes/admin/users/import'
import { listUsers as getUsersController } from '../../../../../../routes/admin/users/list'
import { patchUser as patchUserController } from '../../../../../../routes/admin/users/patch'
import {
  patch as patchProfileController,
  post as postProfileController,
  remove as deleteProfileController
} from '../../../../../../routes/admin/users/profiles'
import { deleteUser as deleteUserController } from '../../../../../../routes/admin/users/remove'
import type { User } from '../../../../../../utils/_schema'
import { createActivity } from '../../../../../../utils/activities/write'
import { postSignInEmail } from '../../../../../../utils/auth'
import { authorizeAdministrator } from '../../../../../../utils/authorize-role'
import {
  resetAutomationExecutor,
  runAutomationNow,
  setAutomationExecutor
} from '../../../../../../utils/automations/run'
import { createAutomation, getAutomationRaw } from '../../../../../../utils/automations/store'
import { initMentionConversation } from '../../../../../../utils/handle-conversation'
import { deleteAllUsers, getUser, getUsers } from '../../../../../../utils/handle-user'
import { getConversationWorkspacePath } from '../../../../../../utils/smolvm'
import {
  acquireVm,
  type AcquireVmDependencies,
  destroyVm,
  hasVm,
  releaseVm,
  resolveVmBearerGrant,
  VM_TOKEN_RELPATH
} from '../../../../../../utils/vm-registry'
import { withTestDatastore } from '../../../../../helpers/with-test-datastore'
import { createTestUser } from '../../../../../test-user'

const paths = withTestDatastore('app_admin_users')

const ADMIN: User = {
  email: 'admin@example.org',
  isAdministrator: true,
  moduleIds: ['tickets', 'repayment'],
  profileId: null
}
const NON_ADMIN: User = {
  ...ADMIN,
  email: 'user@example.org',
  isAdministrator: false
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  const actor = c.req.header('x-test-user')
  if (actor === 'admin') c.set('user', ADMIN)
  if (actor === 'user') c.set('user', NON_ADMIN)
  await next()
})
app.get('/admin/users', authorizeAdministrator, getUsersController)
app.post('/admin/users', authorizeAdministrator, postUserController)
app.post('/admin/users/import', authorizeAdministrator, importUsersController)
app.post('/admin/users/profiles', authorizeAdministrator, postProfileController)
app.patch('/admin/users/profiles/:id', authorizeAdministrator, patchProfileController)
app.delete('/admin/users/profiles/:id', authorizeAdministrator, deleteProfileController)
app.patch('/admin/users/:email', authorizeAdministrator, patchUserController)
app.delete('/admin/users/:email', authorizeAdministrator, deleteUserController)

let adminCookie = ''
let requestIp = 1
function nextIp(): string {
  requestIp += 1
  return `198.51.100.${requestIp}`
}

function request(path: string, init: RequestInit = {}, actor: 'admin' | 'user' | null = 'admin') {
  const headers = new Headers(init.headers)
  if (actor && !headers.has('x-test-user')) headers.set('x-test-user', actor)
  if (actor === 'admin' && !headers.has('cookie')) headers.set('cookie', adminCookie)
  return app.request(path, { ...init, headers })
}

function jsonRequest(method: string, body: unknown) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }
}

const authApp = new Hono()
authApp.post('/auth/sign-in/email', postSignInEmail)

async function canSignIn(email: string, password: string): Promise<boolean> {
  return (
    await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': nextIp()
      },
      body: JSON.stringify({ email, password })
    })
  ).ok
}

beforeEach(async () => {
  await deleteAllUsers()
  using db = new Database(paths.database)
  db.run('DELETE FROM automations')
  db.run('DELETE FROM conversations')
  db.run('DELETE FROM activites')
  await createTestUser(ADMIN, 'admin-password')
  const login = await authApp.request('/auth/sign-in/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': nextIp()
    },
    body: JSON.stringify({ email: ADMIN.email, password: 'admin-password' })
  })
  adminCookie =
    login.headers
      .getSetCookie()
      .find((cookie) => cookie.includes('pierre.session='))
      ?.split(';', 1)[0] ?? ''
})

describe('administrator users API', () => {
  it('requires an administrator role', async () => {
    expect((await request('/admin/users', {}, 'user')).status).toBe(403)
  })

  it('lists users and access catalogues without authentication storage fields or chatbots', async () => {
    const response = await request('/admin/users')
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: {
        users: Array<Record<string, unknown>>
        profiles: unknown[]
        modules: Array<{ id: string }>
        chatbots?: unknown
      }
    }
    expect(body.data.users).toEqual([
      {
        email: ADMIN.email,
        isAdministrator: true,
        moduleIds: ADMIN.moduleIds,
        profileId: null
      }
    ])
    expect(body.data.profiles).toEqual([])
    expect(body.data.modules.some(({ id }) => id === 'tickets')).toBe(true)
    expect('chatbots' in body.data).toBe(false)
  })

  it('creates users with the explicit password', async () => {
    const manual = await request(
      '/admin/users',
      jsonRequest('POST', {
        email: ' Alice@Example.org ',
        password: ' manual-password ',
        isAdministrator: false,
        moduleIds: ['tickets']
      })
    )
    expect(manual.status).toBe(201)
    expect(await canSignIn('alice@example.org', ' manual-password ')).toBe(true)
    expect(await manual.json()).toMatchObject({
      data: { user: { email: 'alice@example.org', profileId: null } }
    })
    expect(
      (
        await request(
          '/admin/users',
          jsonRequest('POST', {
            email: 'without-password@example.org',
            isAdministrator: false,
            moduleIds: []
          })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await request(
          '/admin/users',
          jsonRequest('POST', {
            email: 'short-password@example.org',
            password: 'short',
            isAdministrator: false,
            moduleIds: []
          })
        )
      ).status
    ).toBe(400)
  })

  it('rejects duplicates and unknown module ids', async () => {
    const duplicate = await request(
      '/admin/users',
      jsonRequest('POST', {
        email: ADMIN.email,
        password: 'password',
        isAdministrator: true,
        moduleIds: []
      })
    )
    expect(duplicate.status).toBe(409)

    const invalidModule = await request(
      '/admin/users',
      jsonRequest('POST', {
        email: 'invalid-module@example.org',
        password: 'password',
        isAdministrator: false,
        moduleIds: ['unknown']
      })
    )
    expect(invalidModule.status).toBe(400)
  })

  it('updates access without changing the password and accepts an explicit replacement', async () => {
    const existing = { ...NON_ADMIN }
    await createTestUser(existing, 'original-password')

    const access = await request(
      `/admin/users/${encodeURIComponent(existing.email)}`,
      jsonRequest('PATCH', {
        moduleIds: ['automations'],
        isAdministrator: true
      })
    )
    expect(access.status).toBe(200)
    const updated = (await getUser(existing.email))!
    expect(updated).toMatchObject({
      moduleIds: ['automations'],
      profileId: null,
      isAdministrator: true
    })
    expect(await canSignIn(existing.email, 'original-password')).toBe(true)

    const password = await request(
      `/admin/users/${encodeURIComponent(existing.email)}`,
      jsonRequest('PATCH', { password: 'replacement-password' })
    )
    expect(password.status).toBe(200)
    expect(await canSignIn(existing.email, 'replacement-password')).toBe(true)
  })

  it('prevents self deletion and self demotion', async () => {
    expect(
      (
        await request(
          `/admin/users/${encodeURIComponent(ADMIN.email)}`,
          jsonRequest('PATCH', { isAdministrator: false })
        )
      ).status
    ).toBe(409)
    expect(
      (
        await request(`/admin/users/${encodeURIComponent(ADMIN.email)}`, {
          method: 'DELETE'
        })
      ).status
    ).toBe(409)
    expect(await getUser(ADMIN.email)).toBeDefined()
  })

  it('creates a profile, applies it over the request body, then refuses delete while in use', async () => {
    const created = await request(
      '/admin/users/profiles',
      jsonRequest('POST', {
        name: 'Gestionnaire locatif',
        moduleIds: ['tickets', 'repayment']
      })
    )
    expect(created.status).toBe(201)
    const profile = ((await created.json()) as { data: { profile: { id: string } } }).data.profile

    const user = await request(
      '/admin/users',
      jsonRequest('POST', {
        email: 'linked@example.org',
        password: 'linked-password',
        isAdministrator: false,
        profileId: profile.id,
        moduleIds: ['ventes']
      })
    )
    expect(user.status).toBe(201)
    expect(await user.json()).toMatchObject({
      data: {
        user: {
          email: 'linked@example.org',
          profileId: profile.id,
          moduleIds: ['tickets', 'repayment'],
          isAdministrator: false
        }
      }
    })

    const patched = await request(
      `/admin/users/profiles/${profile.id}`,
      jsonRequest('PATCH', { moduleIds: ['bulk'] })
    )
    expect(patched.status).toBe(200)
    expect(await getUser('linked@example.org')).toMatchObject({
      moduleIds: ['bulk'],
      profileId: profile.id
    })

    const inUse = await request(`/admin/users/profiles/${profile.id}`, {
      method: 'DELETE'
    })
    expect(inUse.status).toBe(409)
    expect(await inUse.json()).toMatchObject({
      error: { code: 'profile_in_use' }
    })

    const duplicate = await request(
      '/admin/users/profiles',
      jsonRequest('POST', {
        name: 'Gestionnaire locatif',
        moduleIds: ['tickets']
      })
    )
    expect(duplicate.status).toBe(409)
    expect(await duplicate.json()).toMatchObject({
      error: { code: 'profile_name_taken' }
    })

    const missingProfile = await request(
      '/admin/users/profiles/missing-profile',
      jsonRequest('PATCH', { name: 'Absent' })
    )
    expect(missingProfile.status).toBe(404)
    expect(await missingProfile.json()).toMatchObject({
      error: { code: 'profile_not_found' }
    })

    const missing = await request(
      '/admin/users',
      jsonRequest('POST', {
        email: 'missing-profile@example.org',
        password: 'linked-password',
        isAdministrator: false,
        profileId: 'missing-profile',
        moduleIds: []
      })
    )
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({
      error: { code: 'profile_not_found' }
    })
  })

  it('attaches a profile with PATCH profileId only', async () => {
    const created = await request(
      '/admin/users/profiles',
      jsonRequest('POST', {
        name: 'Technicien',
        moduleIds: ['tickets']
      })
    )
    expect(created.status).toBe(201)
    const profile = ((await created.json()) as { data: { profile: { id: string } } }).data.profile
    await createTestUser({
      email: 'custom@example.org',
      isAdministrator: false,
      moduleIds: ['ventes'],
      profileId: null
    })

    const patched = await request(
      `/admin/users/${encodeURIComponent('custom@example.org')}`,
      jsonRequest('PATCH', { profileId: profile.id })
    )
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({
      data: {
        user: {
          email: 'custom@example.org',
          profileId: profile.id,
          moduleIds: ['tickets'],
          isAdministrator: false
        }
      }
    })

    const missing = await request(
      `/admin/users/${encodeURIComponent('custom@example.org')}`,
      jsonRequest('PATCH', { profileId: 'missing-profile' })
    )
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({
      error: { code: 'profile_not_found' }
    })
  })

  it('detaches a profile and persists empty custom access', async () => {
    const created = await request(
      '/admin/users/profiles',
      jsonRequest('POST', {
        name: 'Comptable',
        moduleIds: ['tickets']
      })
    )
    expect(created.status).toBe(201)
    const profile = ((await created.json()) as { data: { profile: { id: string } } }).data.profile
    await createTestUser({
      email: 'detach@example.org',
      isAdministrator: false,
      moduleIds: ['ventes'],
      profileId: null
    })
    expect(
      (
        await request(
          `/admin/users/${encodeURIComponent('detach@example.org')}`,
          jsonRequest('PATCH', { profileId: profile.id })
        )
      ).status
    ).toBe(200)

    const detached = await request(
      `/admin/users/${encodeURIComponent('detach@example.org')}`,
      jsonRequest('PATCH', { profileId: null, moduleIds: [] })
    )
    expect(detached.status).toBe(200)
    expect(await detached.json()).toMatchObject({
      data: {
        user: {
          email: 'detach@example.org',
          profileId: null,
          moduleIds: []
        }
      }
    })
    expect(await getUser('detach@example.org')).toMatchObject({
      moduleIds: [],
      profileId: null
    })
  })

  it('atomically pauses running & scheduled automations, revokes/destroys VMs, and preserves audit on user deletion', async () => {
    await createTestUser(NON_ADMIN, 'user-password')

    const scheduledAuto = await createAutomation(NON_ADMIN.email, {
      type: 'report',
      name: 'Hebdo scheduled',
      schedule: { frequency: 'daily', hour: 8, minute: 0 },
      prompt: 'Analyse'
    })
    const runningAuto = await createAutomation(NON_ADMIN.email, {
      type: 'report',
      name: 'Hebdo running',
      schedule: { frequency: 'daily', hour: 9, minute: 0 },
      prompt: 'Analyse'
    })
    const adminAuto = await createAutomation(ADMIN.email, {
      type: 'report',
      name: 'Admin auto',
      schedule: { frequency: 'daily', hour: 10, minute: 0 },
      prompt: 'Analyse'
    })

    initMentionConversation({
      convId: '0198f1a0-7b6c-7000-8000-000000000077',
      userEmail: NON_ADMIN.email,
      userMessage: 'Bonjour @agent'
    })
    createActivity('@user', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: 'Note conservée'
    })

    let startedResolve!: () => void
    const runStarted = new Promise<void>((resolve) => {
      startedResolve = resolve
    })
    let aborted = false
    setAutomationExecutor(async (_automation, { signal }) => {
      startedResolve()
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          },
          { once: true }
        )
      })
      return { kind: 'report', content: '<article class="report"></article>' }
    })

    const runningPromise = runAutomationNow(runningAuto.id, {
      email: NON_ADMIN.email,
      isAdministrator: false
    })
    await runStarted

    const destroyedVms: string[] = []
    const vmConvId = '0198f1a0-7b6c-7000-8000-000000000088'
    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => undefined,
      createInstance: async (convId, configId, projectionDbPath) => ({
        name: convId,
        knowledgePath: projectionDbPath,
        workspacePath: getConversationWorkspacePath(configId, convId),
        fromPool: false,
        piProcess: { kill() {} } as never,
        thinkingLevel: 'medium'
      }),
      activateHotPoolVm: async () => {
        throw new Error('pool unused')
      },
      recyclePoolVm: async () => {},
      destroyColdMachine: async (name) => {
        destroyedVms.push(name)
      },
      createClient: () =>
        ({
          waitForReady: async () => {},
          dispose: () => {},
          sendCommand: async () => ({}),
          sendRaw: () => {},
          onEvent: () => () => {},
          onClose: () => () => {}
        }) as never
    }

    try {
      await acquireVm(vmConvId, 'default', {
        projectionDbPath: join(paths.knowledge, 'projections', 'public.sqlite'),
        ownerKey: `staff:${NON_ADMIN.email}`,
        accessFingerprint: 'fp-test',
        vmGrant: {
          timeline: {
            maxCalls: 30,
            allowedModules: new Set(['reclamations'])
          }
        },
        dependencies
      })
      const tokenPath = join(getConversationWorkspacePath('default', vmConvId), VM_TOKEN_RELPATH)
      const token = (await Bun.file(tokenPath).text()).trim()
      releaseVm(vmConvId)

      const response = await request(`/admin/users/${encodeURIComponent(NON_ADMIN.email)}`, {
        method: 'DELETE'
      })
      expect(response.status).toBe(200)
      await runningPromise

      expect(await getUser(NON_ADMIN.email)).toBeUndefined()
      expect(aborted).toBe(true)

      // Running automation stays paused and NEVER flips back to scheduled
      const afterRunning = getAutomationRaw(runningAuto.id)!
      expect(afterRunning.status).toBe('paused')
      expect(afterRunning.nextRunAt).toBeNull()

      const afterScheduled = getAutomationRaw(scheduledAuto.id)!
      expect(afterScheduled.status).toBe('paused')
      expect(afterScheduled.nextRunAt).toBeNull()

      using db = new Database(paths.database)
      const rawRun = db
        .query<{ run_token: string | null; lease_expires_at: string | null }, [string]>(
          'SELECT run_token, lease_expires_at FROM automations WHERE id = ?'
        )
        .get(runningAuto.id)
      expect(rawRun).toEqual({ run_token: null, lease_expires_at: null })

      // Admin's automation is untouched
      expect(getAutomationRaw(adminAuto.id)?.status).toBe('scheduled')

      // VM destroyed and Bearer grant revoked
      expect(hasVm(vmConvId)).toBe(false)
      expect(destroyedVms).toEqual([vmConvId])
      expect(
        resolveVmBearerGrant({
          req: { header: (h: string) => (h === 'authorization' ? `Bearer ${token}` : undefined) }
        } as never).ok
      ).toBe(false)

      // Audit records (conversations, activites, automations) are preserved
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM conversations').get()?.n).toBe(
        1
      )
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM activites').get()?.n).toBe(1)
    } finally {
      resetAutomationExecutor()
      await destroyVm(vmConvId)
    }
  })

  it('imports 2-column and 3-column CSV with optional header and case-insensitive profile resolution', async () => {
    const profRes = await request(
      '/admin/users/profiles',
      jsonRequest('POST', {
        name: 'Recouvrement & ESF',
        moduleIds: ['repayment', 'about']
      })
    )
    expect(profRes.status).toBe(201)
    const profile = ((await profRes.json()) as { data: { profile: { id: string } } }).data.profile

    const existingKeep = { ...NON_ADMIN }
    const existingReassign = { ...NON_ADMIN, email: 'reassign@example.org' }
    const absent = { ...NON_ADMIN, email: 'absent@example.org' }
    await createTestUser(existingKeep, 'old-password')
    await createTestUser(existingReassign, 'old-password')
    await createTestUser(absent)

    const csv = [
      'Email,Password,Profil',
      'user@example.org,new-password,',
      'reassign@example.org,new-password-2,recouvrement & esf',
      'new2col@example.org,created-password',
      'new3col@example.org,created-password-3,RECOUVREMENT & ESF'
    ].join('\n')

    const form = new FormData()
    form.set('file', new File([csv], 'users.csv', { type: 'text/csv' }))
    const response = await request('/admin/users/import', {
      method: 'POST',
      body: form
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: { created: 2, updated: 2 } })

    expect(await canSignIn(existingKeep.email, 'new-password')).toBe(true)
    expect(await getUser(existingKeep.email)).toMatchObject({
      moduleIds: existingKeep.moduleIds,
      profileId: null
    })

    expect(await canSignIn(existingReassign.email, 'new-password-2')).toBe(true)
    expect(await getUser(existingReassign.email)).toMatchObject({
      moduleIds: ['repayment', 'about'],
      profileId: profile.id
    })

    expect(await getUser(absent.email)).toBeDefined()

    expect(await getUser('new2col@example.org')).toMatchObject({
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    })
    expect(await getUser('new3col@example.org')).toMatchObject({
      isAdministrator: false,
      moduleIds: ['repayment', 'about'],
      profileId: profile.id
    })
  })

  it('rejects unknown profile names and header-only CSV without partial writes', async () => {
    const unknownProfileForm = new FormData()
    unknownProfileForm.set(
      'file',
      new File(['email,password,profil\nvalid@example.org,password123,Inexistant'], 'users.csv', {
        type: 'text/csv'
      })
    )
    const unknownRes = await request('/admin/users/import', {
      method: 'POST',
      body: unknownProfileForm
    })
    expect(unknownRes.status).toBe(400)
    expect((await unknownRes.json()) as object).toMatchObject({
      error: {
        code: 'invalid_csv',
        details: [{ row: 2, message: expect.stringContaining('Inexistant') }]
      }
    })
    expect((await getUsers()).map(({ email }) => email)).toEqual([ADMIN.email])

    const headerOnlyForm = new FormData()
    headerOnlyForm.set(
      'file',
      new File(['email,password,profil\n'], 'users.csv', { type: 'text/csv' })
    )
    const emptyRes = await request('/admin/users/import', {
      method: 'POST',
      body: headerOnlyForm
    })
    expect(emptyRes.status).toBe(400)
    expect((await emptyRes.json()) as object).toMatchObject({
      error: { code: 'invalid_csv', details: [{ row: 1 }] }
    })
  })

  it('rejects every invalid CSV row without partial writes', async () => {
    const form = new FormData()
    form.set(
      'file',
      new File(['valid@example.org,password\nshort@example.org,x'], 'users.csv', {
        type: 'text/csv'
      })
    )
    const response = await request('/admin/users/import', {
      method: 'POST',
      body: form
    })
    expect(response.status).toBe(400)
    expect((await response.json()) as object).toMatchObject({
      error: { code: 'invalid_csv', details: [{ row: 2 }] }
    })
    expect((await getUsers()).map(({ email }) => email)).toEqual([ADMIN.email])
  })

  it('rejects changing the current administrator password through CSV', async () => {
    const form = new FormData()
    form.set(
      'file',
      new File([`${ADMIN.email},replacement`], 'users.csv', {
        type: 'text/csv'
      })
    )
    const response = await request('/admin/users/import', {
      method: 'POST',
      body: form
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: {
        code: 'invalid_csv',
        details: [{ row: 1, message: expect.stringContaining('propre mot de passe') }]
      }
    })
  })
})
