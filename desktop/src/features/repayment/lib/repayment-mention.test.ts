import { afterEach, describe, expect, mock, test } from 'bun:test'

import { desktopAgentMentionHandle } from '@pierre/shared/agent-identity'
import type { OrgUser } from '@pierre/shared/users'

import {
  filterMentionSuggestions,
  formatMentionDisplay,
  replyAuthorMentionSeed
} from '@/shared/lib/activities/mentions'
import { clearOrgUsersCache, fetchOrgUsers } from '@/shared/lib/org-users-cache'

import { mockServerApi } from '../../../../test/dom-harness'

function orgUser(login: string, displayName = login): OrgUser {
  return {
    login,
    email: `${login}@exemple.fr`,
    hasAvatar: false,
    avatarBytes: 0,
    avatarVersion: 0,
    displayName
  }
}

describe('agent mention identity', () => {
  test('derives an ASCII handle from the configured name', () => {
    expect(desktopAgentMentionHandle(' Émile Martin ')).toBe('emile-martin')
  })

  test('puts the agent first and removes a colliding user login', () => {
    expect(
      filterMentionSuggestions([orgUser('pierre'), orgUser('alice')], 'pi', {
        name: 'Pierre',
        handle: 'pierre'
      })
    ).toEqual([{ kind: 'agent', name: 'Pierre', handle: 'pierre' }])
  })
})

describe('replyAuthorMentionSeed', () => {
  test('seeds @login from user auteur', () => {
    expect(replyAuthorMentionSeed('@bob', 'alice')).toBe('@bob ')
    expect(replyAuthorMentionSeed('@bob', 'alice@exemple.fr')).toBe('@bob ')
  })

  test('skips self case-insensitively', () => {
    expect(replyAuthorMentionSeed('@Alice', 'alice')).toBe('')
    expect(replyAuthorMentionSeed('@alice', 'alice@exemple.fr')).toBe('')
    expect(replyAuthorMentionSeed('@alice', '@alice')).toBe('')
  })

  test('seeds unknown/unprefixed auteur id', () => {
    expect(replyAuthorMentionSeed('cara', 'alice')).toBe('@cara ')
  })

  test('skips non-user authors', () => {
    expect(replyAuthorMentionSeed('@agent', 'alice')).toBe('')
    expect(replyAuthorMentionSeed('locataire', 'alice')).toBe('')
    expect(replyAuthorMentionSeed('systeme', 'alice')).toBe('')
    expect(replyAuthorMentionSeed('', 'alice')).toBe('')
  })
})

describe('formatMentionDisplay', () => {
  afterEach(() => {
    clearOrgUsersCache()
    mock.restore()
  })

  test('capitalise le login si le collaborateur est inconnu', () => {
    expect(formatMentionDisplay('cdubois')).toBe('Cdubois')
    expect(formatMentionDisplay('@cdubois')).toBe('Cdubois')
  })

  test('affiche le nom custom depuis un login ou un email', async () => {
    const restore = mockServerApi({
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
            }
          ]
        })
      )
    })
    try {
      await fetchOrgUsers('https://pierre.test')
      expect(formatMentionDisplay('cdubois')).toBe('Camille Dubois')
      expect(formatMentionDisplay('cdubois@exemple.fr')).toBe('Camille Dubois')
      expect(formatMentionDisplay('@cdubois')).toBe('Camille Dubois')
    } finally {
      restore()
    }
  })
})
