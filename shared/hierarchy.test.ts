import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  HIERARCHY_CONVENTION,
  hierarchyLeaf,
  hierarchySegmentSql,
  isHierarchyColumn
} from './hierarchy'

describe('hierarchy readers', () => {
  it('reads the most specific segment of canonical hierarchy values', () => {
    expect(hierarchyLeaf('technique > plomberie > fuite_de_lavabo')).toBe('fuite_de_lavabo')
    expect(hierarchyLeaf('technique')).toBe('technique')
    expect(hierarchyLeaf(null)).toBeNull()
    expect(hierarchyLeaf('   ')).toBeNull()
    expect(hierarchyLeaf('a>b')).toBeNull()
    expect(hierarchyLeaf('a > > b')).toBeNull()
  })

  it('recognizes hierarchy columns only by their suffix', () => {
    expect(isHierarchyColumn('qualification_hierarchie')).toBe(true)
    expect(isHierarchyColumn('hierarchie')).toBe(false)
    expect(isHierarchyColumn('qualification_1')).toBe(false)
  })
})

describe('hierarchy SQL', () => {
  it('matches one exact segment at any depth', () => {
    const db = new Database(':memory:')
    db.run('CREATE TABLE sample (qualification_hierarchie TEXT)')
    const insert = db.prepare('INSERT INTO sample (qualification_hierarchie) VALUES (?)')
    for (const value of [
      'a > b > c',
      'b > c',
      'a > b',
      'b',
      'bb',
      'a > bb > c',
      'plomberie_generale',
      null
    ]) {
      insert.run(value)
    }

    function matches(segment: string) {
      return db
        .query<{ n: number }, [string]>(
          `SELECT COUNT(*) AS n FROM sample WHERE ${hierarchySegmentSql('qualification_hierarchie')}`
        )
        .get(segment)!.n
    }

    expect(matches('b')).toBe(4)
    expect(matches('a')).toBe(3)
    expect(matches('c')).toBe(3)
    expect(matches('bb')).toBe(2)
    expect(matches('plomberie')).toBe(0)
    expect(HIERARCHY_CONVENTION.exact_segment_filter_sql).toContain(':segment')
    db.close()
  })
})
