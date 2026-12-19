import { afterEach, describe, expect, mock, test } from 'bun:test'

import { actorDisplayName } from '@/shared/components/timeline/timeline-actor-avatar'
import { clearOrgUsersCache, fetchOrgUsers } from '@/shared/lib/org-users-cache'

import { mockServerApi } from '../../../../test/dom-harness'

describe('actorDisplayName', () => {
  let restoreApi: (() => void) | undefined

  afterEach(() => {
    clearOrgUsersCache()
    mock.restore()
    restoreApi?.()
    restoreApi = undefined
  })

  test('résout le nom custom depuis un auteur @login ou email', async () => {
    restoreApi = mockServerApi({
      getUsers: mock(() =>
        Promise.resolve({
          data: [
            {
              login: 'cdubois',
              email: 'cdubois@exemple.fr',
              hasAvatar: false,
              avatarBytes: 0,
              avatarVersion: 0,
              displayName: 'Camille Dubois'
            },
            {
              login: 'amartin',
              email: 'amartin@exemple.fr',
              hasAvatar: false,
              avatarBytes: 0,
              avatarVersion: 0,
              displayName: 'amartin'
            }
          ]
        })
      )
    })
    await fetchOrgUsers('https://pierre.test')

    expect(
      actorDisplayName({
        kind: 'user',
        id: 'cdubois@exemple.fr',
        label: 'cdubois@exemple.fr'
      })
    ).toBe('Camille Dubois')
    expect(actorDisplayName({ kind: 'user', id: 'cdubois', label: 'cdubois' })).toBe(
      'Camille Dubois'
    )
    expect(
      actorDisplayName({
        kind: 'unknown',
        id: 'amartin@exemple.fr',
        label: 'amartin@exemple.fr'
      })
    ).toBe('amartin')
  })

  test('garde le label brut si le collaborateur est inconnu', () => {
    expect(
      actorDisplayName({
        kind: 'user',
        id: 'ghost@exemple.fr',
        label: 'ghost@exemple.fr'
      })
    ).toBe('ghost@exemple.fr')
  })
})
