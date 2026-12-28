import { describe, expect, it } from 'bun:test'

import type { SettingsStore } from '../services/settings-store'
import { assertConfiguredServerUrl } from './assert-server-origin'

function fakeStore(url?: string): SettingsStore {
  return {
    readSettings: () => (url !== undefined ? { url } : {})
  } as unknown as SettingsStore
}

describe('assertConfiguredServerUrl', () => {
  it('returns the configured server URL when requested URL matches origin', () => {
    expect(
      assertConfiguredServerUrl(fakeStore('https://pierre.hlm.fr/'), 'https://pierre.hlm.fr')
    ).toBe('https://pierre.hlm.fr')
  })

  it('throws when requested URL origin differs from configured server origin', () => {
    expect(() =>
      assertConfiguredServerUrl(fakeStore('https://pierre.hlm.fr'), 'http://127.0.0.1:8080')
    ).toThrow('origin')
  })

  it('throws when no server URL is configured', () => {
    expect(() => assertConfiguredServerUrl(fakeStore(), 'https://pierre.hlm.fr')).toThrow(
      'not configured'
    )
  })
})
