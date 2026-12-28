import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  existingTables,
  quoteSqlId,
  tableColumns,
  tableExists
} from '../../../utils/datastore-schema'

describe('datastore-schema cache', () => {
  it('caches table and column metadata and refreshes automatically on schema changes', () => {
    using db = new Database(':memory:')
    expect(tableExists(db, 'baux')).toBe(false)
    expect(tableColumns(db, 'baux').size).toBe(0)

    db.run('CREATE TABLE baux (id_bail TEXT PRIMARY KEY, id_client TEXT)')
    expect(tableExists(db, 'baux')).toBe(true)
    expect(existingTables(db).has('baux')).toBe(true)
    expect([...tableColumns(db, 'baux')]).toEqual(['id_bail', 'id_client'])

    db.run('ALTER TABLE baux ADD COLUMN id_lot TEXT')
    expect(tableColumns(db, 'baux').has('id_lot')).toBe(true)
    expect(quoteSqlId('col"name')).toBe('"col""name"')
  })
})
