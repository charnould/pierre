import { describe, expect, test } from 'bun:test'

import { encodeUserAvatar } from '../../../utils/avatar-image'
import {
  clearUserAvatar,
  getUserAvatar,
  listAvatarMeta,
  setUserAvatar,
  userHasAvatar
} from '../../../utils/user-avatars'
import { createTestUser } from '../../test-user'
import { use_identity_test_env } from './identity-test-env'

const PNG_1x1 = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)

use_identity_test_env('_test_user_avatars')

describe('user-avatars store', () => {
  test('upsert, list meta without blob, clear', async () => {
    await createTestUser({
      email: 'alice.martin@exemple.fr',
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: ['default']
    })

    expect(userHasAvatar('alice.martin@exemple.fr')).toBe(false)
    expect(getUserAvatar('alice.martin@exemple.fr')).toBeNull()
    expect(listAvatarMeta().size).toBe(0)

    const encoded = await encodeUserAvatar(PNG_1x1)
    if ('error' in encoded) throw new Error(encoded.error)
    setUserAvatar('alice.martin@exemple.fr', encoded)

    expect(userHasAvatar('alice.martin@exemple.fr')).toBe(true)
    expect(getUserAvatar('alice.martin@exemple.fr')?.byteLength).toBe(encoded.byteLength)
    expect(listAvatarMeta().get('alice.martin@exemple.fr')).toEqual({
      bytes: encoded.byteLength,
      version: 1
    })

    clearUserAvatar('alice.martin@exemple.fr')
    expect(userHasAvatar('alice.martin@exemple.fr')).toBe(false)
    expect(getUserAvatar('alice.martin@exemple.fr')).toBeNull()
  })
})
