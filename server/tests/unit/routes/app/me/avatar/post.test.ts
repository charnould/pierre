import { beforeEach, describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import {
  getAvatar as get_app_avatars,
  postAvatar as post_app_me_avatar
} from '../../../../../../routes/account'
import type { User } from '../../../../../../utils/_schema'
import { userHasAvatar } from '../../../../../../utils/user-avatars'
import { createTestUser } from '../../../../../test-user'
import { setupIdentityTestEnv } from '../../../../utils/identity-test-env'

const PNG_1X1 = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)

const app = new Hono<{ Variables: { user: User } }>()
app.post(
  '/me/avatar',
  async (c, next) => {
    c.set('user', {
      email: 'alice.martin@exemple.fr',
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: ['default']
    })
    await next()
  },
  post_app_me_avatar
)
app.get(
  '/avatars/:email',
  async (c, next) => {
    c.set('user', {
      email: 'alice.martin@exemple.fr',
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: ['default']
    })
    await next()
  },
  get_app_avatars
)

setupIdentityTestEnv('_test_me_avatar')

beforeEach(async () => {
  await createTestUser({
    email: 'alice.martin@exemple.fr',
    isAdministrator: false,
    moduleIds: [],
    chatbotIds: ['default']
  })
})

describe('POST /me/avatar + GET /avatars/:email', () => {
  it('stores a WebP blob and serves it', async () => {
    const form = new FormData()
    form.set('avatar', new File([PNG_1X1], 'face.png', { type: 'image/png' }))

    const post = await app.fetch(
      new Request('http://localhost/me/avatar', { method: 'POST', body: form })
    )
    expect(post.status).toBe(200)
    const body = (await post.json()) as {
      data: { hasAvatar: boolean; avatarBytes: number }
    }
    expect(body.data.hasAvatar).toBe(true)
    expect(body.data.avatarBytes).toBeGreaterThan(0)
    expect(userHasAvatar('alice.martin@exemple.fr')).toBe(true)

    const get = await app.fetch(
      new Request(`http://localhost/avatars/${encodeURIComponent('alice.martin@exemple.fr')}`)
    )
    expect(get.status).toBe(200)
    expect(get.headers.get('content-type')).toBe('image/webp')
    const bytes = new Uint8Array(await get.arrayBuffer())
    expect(bytes.byteLength).toBe(body.data.avatarBytes)
    const meta = await new Bun.Image(bytes).metadata()
    expect(meta.width).toBe(256)
    expect(meta.format).toBe('webp')
  })

  it('rejects missing file and unknown login', async () => {
    const missing = await app.fetch(
      new Request('http://localhost/me/avatar', {
        method: 'POST',
        body: new FormData()
      })
    )
    expect(missing.status).toBe(400)

    const unknown = await app.fetch(new Request('http://localhost/avatars/ghost.webp'))
    expect(unknown.status).toBe(404)
  })
})
