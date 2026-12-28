import { describe, expect, it } from 'bun:test'

import { ListActivitiesQuerySchema as Query } from '../../../../../routes/activities'

describe('GET /activities query', () => {
  it('accepte plus de 50 auteurs suivis', () => {
    const authors = Array.from({ length: 59 }, (_, index) => `@collab${index}`).join(',')
    const parsed = Query.safeParse({ authors })
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.authors).toHaveLength(59)
  })
})
