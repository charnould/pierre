import { describe, expect, test } from 'bun:test'

import {
  canAccessTab,
  isGuestAccessibleTab,
  isTab,
  PANEL_FLAGS,
  TAB_REGISTRY
} from './tab-registry'

describe('tab-registry', () => {
  test('placeholder modules stay closed until their flag is removed', () => {
    expect(Object.keys(PANEL_FLAGS)).toEqual(['attributions', 'ventes'])
    const user = { isAdministrator: true, moduleIds: ['ventes', 'tickets'] as const }
    expect(canAccessTab('ventes', user)).toBe(false)
    expect(canAccessTab('tickets', user)).toBe(true)
  })

  test('automations and bulk have distinct home labels', () => {
    const byId = Object.fromEntries(TAB_REGISTRY.map((entry) => [entry.id, entry.identity.label]))
    expect(byId['automations']).toBe('Rapports')
    expect(byId['bulk']).toBe('Campagnes')
  })

  test('attributions and ventes have distinct home labels', () => {
    const byId = Object.fromEntries(TAB_REGISTRY.map((entry) => [entry.id, entry.identity.label]))
    expect(byId['attributions']).toBe('Attributions')
    expect(byId['ventes']).toBe('Ventes')
  })

  test('guest accessible tabs', () => {
    expect(isGuestAccessibleTab('settings')).toBe(true)
    expect(isGuestAccessibleTab('tickets')).toBe(false)
  })

  test('isTab accepts registry ids', () => {
    for (const { id } of TAB_REGISTRY) expect(isTab(id)).toBe(true)
    expect(isTab('request')).toBe(false)
  })

  test('enforces module and administrator access independently', () => {
    const collaborator = {
      isAdministrator: false,
      moduleIds: ['tickets'] as const
    }
    expect(canAccessTab('home', collaborator)).toBe(true)
    expect(canAccessTab('tickets', collaborator)).toBe(true)
    expect(canAccessTab('repayment', collaborator)).toBe(false)
    expect(canAccessTab('relocation', collaborator)).toBe(false)
    expect(
      canAccessTab('relocation', {
        ...collaborator,
        moduleIds: ['relocation']
      })
    ).toBe(true)
    expect(canAccessTab('administration', collaborator)).toBe(false)
    expect(
      canAccessTab('administration', {
        ...collaborator,
        isAdministrator: true
      })
    ).toBe(true)
    expect(canAccessTab('settings', null)).toBe(true)
  })
})
