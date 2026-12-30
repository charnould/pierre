import { Database } from 'bun:sqlite'
import { expect, it } from 'bun:test'

import { Hono } from 'hono'

import { postSignInEmail } from '../../../utils/auth'
import {
  createUser,
  createUserProfile,
  deleteAllUsers,
  deleteUserAsAdministrator,
  deleteUserProfile,
  getStoredUser,
  getUser,
  getUsers,
  importUserPasswords,
  saveUserAsAdministrator,
  saveUserProfile
} from '../../../utils/handle-user'
import { datastorePaths } from '../../../utils/paths'
import { createTestUser } from '../../test-user'
import { setupIdentityTestEnv } from './identity-test-env'

function storedAccessColumns(email: string) {
  using db = new Database(datastorePaths().database)
  return db
    .query<{ module_ids: string }, [string]>(`SELECT module_ids FROM users WHERE email = ?`)
    .get(email.trim().toLowerCase())
}

setupIdentityTestEnv('_test_handle_user')

const authApp = new Hono()
authApp.post('/auth/sign-in/email', postSignInEmail)

let requestIp = 1
async function canSignIn(email: string, password: string): Promise<boolean> {
  requestIp += 1
  return (
    await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': `198.51.100.${requestIp}`
      },
      body: JSON.stringify({ email, password })
    })
  ).ok
}

it('stores normalized users without exposing internal auth storage fields', async () => {
  await createTestUser({
    email: ' Test1@Pierre-IA.org ',
    isAdministrator: true,
    moduleIds: ['tickets', 'automations', 'tickets'],
    profileId: null
  })
  await createTestUser({
    email: 'test2@pierre-ia.org',
    isAdministrator: false,
    moduleIds: ['about'],
    profileId: null
  })

  expect(await getUsers()).toStrictEqual([
    {
      email: 'test1@pierre-ia.org',
      isAdministrator: true,
      moduleIds: ['tickets', 'automations'],
      profileId: null
    },
    {
      email: 'test2@pierre-ia.org',
      isAdministrator: false,
      moduleIds: ['about'],
      profileId: null
    }
  ])
})

it('retrieves users by normalized email and deletes all identity records', async () => {
  await createTestUser({
    email: 'test1@pierre-ia.org',
    isAdministrator: false,
    moduleIds: [],
    profileId: null
  })

  expect(await getUser(' TEST1@PIERRE-IA.ORG ')).toStrictEqual({
    email: 'test1@pierre-ia.org',
    isAdministrator: false,
    moduleIds: [],
    profileId: null
  })

  await deleteAllUsers()
  expect(await getUsers()).toEqual([])
})

it('creates users without overwriting duplicates', async () => {
  const user = {
    email: 'unique@pierre-ia.org',
    isAdministrator: false,
    moduleIds: [] as [],
    profileId: null
  }
  expect(await createUser({ ...user, password: 'first-password' })).toMatchObject({
    ok: true,
    user: { email: user.email, profileId: null }
  })
  expect(await createUser({ ...user, password: 'second-password' })).toEqual({
    ok: false,
    code: 'user_exists'
  })
  expect(await canSignIn(user.email, 'first-password')).toBe(true)
  expect(await canSignIn(user.email, 'second-password')).toBe(false)
})

it('updates access and passwords in one write', async () => {
  await createTestUser(
    {
      email: 'admin@pierre-ia.org',
      isAdministrator: true,
      moduleIds: [],
      profileId: null
    },
    'admin-password'
  )
  await createTestUser(
    {
      email: 'member@pierre-ia.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    },
    'old-password'
  )

  expect(
    await saveUserAsAdministrator('admin@pierre-ia.org', 'member@pierre-ia.org', {
      isAdministrator: true,
      moduleIds: ['automations'],
      password: 'new-password'
    })
  ).toMatchObject({
    ok: true,
    user: {
      email: 'member@pierre-ia.org',
      isAdministrator: true,
      moduleIds: ['automations'],
      profileId: null
    }
  })
  expect(await canSignIn('member@pierre-ia.org', 'old-password')).toBe(false)
  expect(await canSignIn('member@pierre-ia.org', 'new-password')).toBe(true)
})

it('imports passwords while preserving existing business access and assigning optional profileId', async () => {
  const profile = await createUserProfile({
    name: 'Gestionnaire',
    moduleIds: ['repayment', 'about']
  })
  if (!profile.ok) throw new Error('profile')

  await createTestUser(
    {
      email: 'existing@pierre-ia.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    },
    'old-password'
  )
  await createTestUser(
    {
      email: 'reassigned@pierre-ia.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    },
    'old-password'
  )

  expect(
    await importUserPasswords([
      { email: 'existing@pierre-ia.org', password: 'new-password' },
      {
        email: 'reassigned@pierre-ia.org',
        password: 'new-password',
        profileId: profile.profile.id
      },
      { email: 'created@pierre-ia.org', password: 'created-password' },
      {
        email: 'created-with-profile@pierre-ia.org',
        password: 'created-password',
        profileId: profile.profile.id
      }
    ])
  ).toEqual({ created: 2, updated: 2 })

  expect(await getUser('existing@pierre-ia.org')).toMatchObject({
    moduleIds: ['tickets'],
    profileId: null
  })
  expect(await canSignIn('existing@pierre-ia.org', 'new-password')).toBe(true)

  expect(await getUser('reassigned@pierre-ia.org')).toMatchObject({
    moduleIds: ['repayment', 'about'],
    profileId: profile.profile.id
  })
  expect(storedAccessColumns('reassigned@pierre-ia.org')).toEqual({ module_ids: '[]' })

  expect(await getUser('created@pierre-ia.org')).toMatchObject({
    isAdministrator: false,
    moduleIds: [],
    profileId: null
  })
  expect(await getUser('created-with-profile@pierre-ia.org')).toMatchObject({
    isAdministrator: false,
    moduleIds: ['repayment', 'about'],
    profileId: profile.profile.id
  })
})

it('rejects a failed import before writing any user', async () => {
  await expect(
    importUserPasswords([
      { email: 'ok@pierre-ia.org', password: 'created-password' },
      { email: 'not-an-email', password: 'created-password' }
    ])
  ).rejects.toThrow()
  expect(await getUsers()).toEqual([])
})

it('prevents deleting the last administrator and deletes another user', async () => {
  await createTestUser({
    email: 'admin@pierre-ia.org',
    isAdministrator: true,
    moduleIds: [],
    profileId: null
  })
  await createTestUser({
    email: 'member@pierre-ia.org',
    isAdministrator: false,
    moduleIds: [],
    profileId: null
  })

  expect(
    await deleteUserAsAdministrator('other-admin@pierre-ia.org', 'admin@pierre-ia.org')
  ).toEqual({ ok: false, code: 'last_administrator' })
  expect(
    await deleteUserAsAdministrator('admin@pierre-ia.org', 'member@pierre-ia.org')
  ).toMatchObject({ ok: true, runningAutomationIds: [] })
  expect(await getUser('member@pierre-ia.org')).toBeUndefined()
})

it('resolves access from the attached profile and clears stored user columns', async () => {
  const created = await createUserProfile({
    name: 'Gestionnaire locatif',
    moduleIds: ['tickets', 'repayment']
  })
  if (!created.ok) throw new Error('profile')
  await createTestUser({
    email: 'linked@pierre-ia.org',
    isAdministrator: false,
    moduleIds: ['about'],
    profileId: null
  })
  expect(
    await saveUserAsAdministrator('admin@pierre-ia.org', 'linked@pierre-ia.org', {
      profileId: created.profile.id,
      moduleIds: ['ventes']
    })
  ).toMatchObject({
    ok: true,
    user: {
      profileId: created.profile.id,
      moduleIds: ['tickets', 'repayment'],
      isAdministrator: false
    }
  })
  expect(await getUser('linked@pierre-ia.org')).toMatchObject({
    profileId: created.profile.id,
    moduleIds: ['tickets', 'repayment']
  })
  expect(storedAccessColumns('linked@pierre-ia.org')).toEqual({
    module_ids: '[]'
  })

  const saved = await saveUserProfile(created.profile.id, {
    moduleIds: ['bulk']
  })
  if (!saved.ok) throw new Error('profile')
  expect(await getUser('linked@pierre-ia.org')).toMatchObject({
    profileId: created.profile.id,
    moduleIds: ['bulk']
  })
})

it('detaches a profile by writing the effective access as custom columns', async () => {
  const created = await createUserProfile({
    name: 'Comptable',
    moduleIds: ['tickets', 'repayment']
  })
  if (!created.ok) throw new Error('profile')
  expect(
    await createUser({
      email: 'detached@pierre-ia.org',
      password: 'test-password-123',
      isAdministrator: false,
      moduleIds: ['about'],
      profileId: created.profile.id
    })
  ).toMatchObject({
    ok: true,
    user: {
      email: 'detached@pierre-ia.org',
      profileId: created.profile.id,
      moduleIds: ['tickets', 'repayment']
    }
  })
  expect(storedAccessColumns('detached@pierre-ia.org')).toEqual({
    module_ids: '[]'
  })

  expect(
    await saveUserAsAdministrator('admin@pierre-ia.org', 'detached@pierre-ia.org', {
      profileId: null
    })
  ).toMatchObject({
    ok: true,
    user: {
      profileId: null,
      moduleIds: ['tickets', 'repayment']
    }
  })
  expect(storedAccessColumns('detached@pierre-ia.org')).toEqual({
    module_ids: JSON.stringify(['tickets', 'repayment'])
  })
  expect(await getStoredUser('detached@pierre-ia.org')).toMatchObject({
    profileId: null,
    moduleIds: ['tickets', 'repayment']
  })
})

it('detaches a profile to empty custom columns and returns normalized access', async () => {
  const created = await createUserProfile({
    name: 'Vide',
    moduleIds: ['tickets']
  })
  if (!created.ok) throw new Error('profile')
  await createUser({
    email: 'empty@pierre-ia.org',
    password: 'test-password-123',
    isAdministrator: false,
    moduleIds: [],
    profileId: created.profile.id
  })

  expect(
    await saveUserAsAdministrator('admin@pierre-ia.org', 'empty@pierre-ia.org', {
      profileId: null,
      moduleIds: []
    })
  ).toEqual({
    ok: true,
    user: {
      email: 'empty@pierre-ia.org',
      isAdministrator: false,
      profileId: null,
      moduleIds: []
    }
  })
  expect(storedAccessColumns('empty@pierre-ia.org')).toEqual({
    module_ids: '[]'
  })

  expect(
    await saveUserAsAdministrator('admin@pierre-ia.org', 'empty@pierre-ia.org', {
      moduleIds: ['tickets', 'tickets', 'about']
    })
  ).toMatchObject({
    ok: true,
    user: {
      profileId: null,
      moduleIds: ['tickets', 'about']
    }
  })
})

it('refuses to delete a profile still attached to a user', async () => {
  const created = await createUserProfile({
    name: 'Technicien',
    moduleIds: ['tickets']
  })
  if (!created.ok) throw new Error('profile')
  await createUser({
    email: 'tech@pierre-ia.org',
    password: 'test-password-123',
    isAdministrator: false,
    moduleIds: [],
    profileId: created.profile.id
  })
  expect(await deleteUserProfile(created.profile.id)).toEqual({
    ok: false,
    code: 'profile_in_use'
  })
  expect(await getUser('tech@pierre-ia.org')).toMatchObject({
    moduleIds: ['tickets'],
    profileId: created.profile.id
  })
})
