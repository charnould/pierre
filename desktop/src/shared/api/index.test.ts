import { describe, expect, it } from 'bun:test'

import { activityQueryString } from './index'

describe('activities query string', () => {
  it('serializes author filters and omits renderer-only URL and false flags', () => {
    const query = new URLSearchParams(
      activityQueryString({
        url: 'https://pierre.test',
        authors: ['@alice', '@bob'],
        inbox: false,
        limit: 500
      })
    )

    expect(query.get('authors')).toBe('@alice,@bob')
    expect(query.get('limit')).toBe('500')
    expect(query.has('url')).toBe(false)
    expect(query.has('inbox')).toBe(false)
  })
})
