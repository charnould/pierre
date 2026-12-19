import { describe, expect, test } from 'bun:test'

import {
  isReservedDisplayName,
  normalizeDisplayName,
  normalizePreferredName
} from '../../../../shared/user-preferences'
import { getUserPreferences } from '../../../utils/automations/store'
import {
  patchMePreferences,
  resolveDisplayName,
  setDisplayName
} from '../../../utils/avatar-preferences'
import { userHasAvatar } from '../../../utils/user-avatars'
import { parseStoredUserPreferences } from '../../../utils/user-preferences-stored'
import { createTestUser } from '../../test-user'
import { use_identity_test_env } from './identity-test-env'

use_identity_test_env('_test_avatar_preferences')

describe('parseStoredUserPreferences', () => {
  test('parses display_name and pinned automation ids', () => {
    expect(parseStoredUserPreferences(null)).toEqual({
      pinnedAutomationIds: [],
      displayName: null,
      preferredName: null
    })
    expect(
      parseStoredUserPreferences(
        JSON.stringify({
          pinned_automation_ids: ['a'],
          display_name: '  Alice Martin  ',
          preferred_name: '  Alice  '
        })
      )
    ).toEqual({
      pinnedAutomationIds: ['a'],
      displayName: 'Alice Martin',
      preferredName: 'Alice'
    })
  })
})

describe('normalizeDisplayName', () => {
  test('trims, collapses spaces, truncates', () => {
    expect(normalizeDisplayName('  Alice   Martin  ')).toBe('Alice Martin')
    expect(normalizeDisplayName('')).toBeNull()
    expect(normalizeDisplayName('   ')).toBeNull()
    expect(normalizeDisplayName('x'.repeat(100))?.length).toBe(80)
  })

  test('matches a reserved display name regardless of case and spacing', () => {
    expect(isReservedDisplayName('  pIeRrE  ', 'Pierre')).toBe(true)
    expect(isReservedDisplayName('Pierre Martin', 'Pierre')).toBe(false)
    expect(isReservedDisplayName(null, 'Pierre')).toBe(false)
  })
})

describe('normalizePreferredName', () => {
  test('trims, collapses spaces and limits the direct form of address', () => {
    expect(normalizePreferredName('  Alice   Martin  ')).toBe('Alice Martin')
    expect(normalizePreferredName('   ')).toBeNull()
    expect(normalizePreferredName('x'.repeat(60))?.length).toBe(40)
  })
})

describe('display_name', () => {
  test('defaults to email local-part; custom overrides; clear restores default', async () => {
    await createTestUser({
      email: 'alice.martin@exemple.fr',
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: ['default']
    })

    expect(resolveDisplayName('alice.martin@exemple.fr')).toBe('alice.martin')
    expect(userHasAvatar('alice.martin@exemple.fr')).toBe(false)

    expect(setDisplayName('alice.martin@exemple.fr', 'Alice Martin')).toBe('Alice Martin')
    expect(getUserPreferences('alice.martin@exemple.fr').displayName).toBe('Alice Martin')
    expect(resolveDisplayName('alice.martin@exemple.fr')).toBe('Alice Martin')

    expect(setDisplayName('alice.martin@exemple.fr', 'alice.martin')).toBe('alice.martin')
    expect(getUserPreferences('alice.martin@exemple.fr').displayName).toBeNull()

    expect(setDisplayName('alice.martin@exemple.fr', 'Bob')).toBe('Bob')
    expect(setDisplayName('alice.martin@exemple.fr', null)).toBe('alice.martin')
    expect(getUserPreferences('alice.martin@exemple.fr').displayName).toBeNull()

    await createTestUser({
      email: 'pierre@exemple.fr',
      isAdministrator: false,
      moduleIds: [],
      chatbotIds: ['default']
    })
    expect(patchMePreferences('pierre@exemple.fr', { display_name: 'PIERRE' })).toEqual({
      hasAvatar: false,
      displayName: 'pierre',
      preferredName: null
    })
    expect(getUserPreferences('pierre@exemple.fr').displayName).toBeNull()
  })
})
