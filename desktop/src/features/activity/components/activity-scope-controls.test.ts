import { describe, expect, test } from 'bun:test'

import { activityAuthorKey, followedPeopleCount } from './activity-scope-controls'

describe('followedPeopleCount', () => {
  test('counts self and collaborators without double-counting', () => {
    expect(
      followedPeopleCount(
        { showOwnActivity: false, followedActivityAuthors: [] },
        'alice@example.test'
      )
    ).toBe(0)
    expect(
      followedPeopleCount(
        { showOwnActivity: true, followedActivityAuthors: [] },
        'alice@example.test'
      )
    ).toBe(1)
    expect(
      followedPeopleCount(
        {
          showOwnActivity: true,
          followedActivityAuthors: ['@alice', '@bob']
        },
        'alice@example.test'
      )
    ).toBe(2)
    expect(activityAuthorKey(' Alice@Example.test ')).toBe('@alice')
  })
})
