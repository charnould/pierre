import { describe, expect, test } from 'bun:test'

import { ACTIVE_TAB_STORAGE_KEY, readStoredTab, writeStoredTab } from './session-tab'

function mockStorage(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size
    }
  }
}

describe('session-tab', () => {
  test('ignores an unknown tab', () => {
    const s = mockStorage()
    s.setItem(ACTIVE_TAB_STORAGE_KEY, 'chat')
    expect(readStoredTab(s)).toBeNull()
  })

  test('remembers a workflow tab', () => {
    const s = mockStorage()
    writeStoredTab('tickets', s)
    expect(readStoredTab(s)).toBe('tickets')
  })

  test.each(['settings', 'about'] as const)('forgets the stored tab on %s', (tab) => {
    const s = mockStorage()
    writeStoredTab('tickets', s)
    writeStoredTab(tab, s)
    expect(readStoredTab(s)).toBeNull()
  })
})
