import { describe, expect, test } from 'bun:test'

import {
  AI_READABLE_ACTIVITY_MODULES,
  AI_WRITABLE_MODULES,
  automationOwnerKey,
  canUserAccessChatbot,
  type Capability,
  type ChatbotAccess,
  DEFAULT_INTERNAL_CAPABILITIES,
  DEFAULT_PUBLIC_CAPABILITIES,
  isAiReadableActivityModule,
  isAiWritableModule,
  type KnowledgeVisibility,
  type ModuleCapabilitiesMap,
  normalizeCapabilities,
  staffOwnerKey,
  STATIC_CAPABILITIES,
  type StaticCapability
} from './access'

describe('shared/access contracts', () => {
  test('exposes canonical static capabilities and default capability sets', () => {
    const firstStatic: StaticCapability = STATIC_CAPABILITIES[0]
    expect(firstStatic).toBe('records')
    expect(STATIC_CAPABILITIES).toEqual([
      'records',
      'activities:write',
      'knowledge:reference',
      'knowledge:public',
      'knowledge:internal'
    ])
    expect(DEFAULT_PUBLIC_CAPABILITIES).toEqual(['knowledge:reference', 'knowledge:public'])
    expect(DEFAULT_INTERNAL_CAPABILITIES).toEqual([
      'records',
      'knowledge:reference',
      'knowledge:public',
      'knowledge:internal'
    ])
    const visibility: KnowledgeVisibility = 'restricted'
    const map: ModuleCapabilitiesMap = { about: ['records'] }
    expect(visibility).toBe('restricted')
    expect(map.about).toEqual(['records'])
  })

  test('classifies AI-readable and AI-writable activity modules', () => {
    for (const module of AI_READABLE_ACTIVITY_MODULES) {
      expect(isAiReadableActivityModule(module)).toBe(true)
    }
    expect(isAiReadableActivityModule('collectes')).toBe(false)
    expect(isAiReadableActivityModule('automatisations')).toBe(false)

    for (const module of AI_WRITABLE_MODULES) {
      expect(isAiWritableModule(module)).toBe(true)
    }
    expect(isAiWritableModule('a_qualifier')).toBe(false)
    expect(isAiWritableModule('campagnes')).toBe(false)
    expect(isAiWritableModule('collectes')).toBe(false)
    expect(isAiWritableModule('automatisations')).toBe(false)
  })

  test('normalizes, deduplicates, orders, and strips forbidden public capabilities', () => {
    const raw: Capability[] = [
      'source:z-guide',
      'knowledge:internal',
      'records',
      'activities:write',
      'knowledge:public',
      'source:a-guide',
      'source:a-guide',
      'knowledge:reference',
      'source:   '
    ]

    expect(normalizeCapabilities(raw, 'internal')).toEqual([
      'records',
      'activities:write',
      'knowledge:reference',
      'knowledge:public',
      'knowledge:internal',
      'source:a-guide',
      'source:z-guide'
    ])

    expect(normalizeCapabilities(raw, 'public')).toEqual([
      'knowledge:reference',
      'knowledge:public',
      'source:a-guide',
      'source:z-guide'
    ])
  })

  test('evaluates ChatbotAccess rules across all variants including admin bypass and orphan profiles', () => {
    const basicUser = {
      isAdministrator: false,
      moduleIds: ['tickets'] as const,
      profileId: 'prof-1'
    }
    const noProfileUser = {
      isAdministrator: false,
      moduleIds: [] as const,
      profileId: null
    }
    const adminUser = {
      isAdministrator: true,
      moduleIds: [] as const,
      profileId: null
    }

    expect(canUserAccessChatbot(undefined, noProfileUser)).toBe(true)
    expect(canUserAccessChatbot('all', noProfileUser)).toBe(true)

    expect(canUserAccessChatbot('admin', basicUser)).toBe(false)
    expect(canUserAccessChatbot('admin', adminUser)).toBe(true)

    const byModules: ChatbotAccess = { modules: ['tickets', 'repayment'] }
    expect(canUserAccessChatbot(byModules, basicUser)).toBe(true)
    expect(canUserAccessChatbot(byModules, noProfileUser)).toBe(false)
    expect(canUserAccessChatbot(byModules, adminUser)).toBe(true)

    const byProfiles: ChatbotAccess = { profiles: ['prof-1'] }
    expect(canUserAccessChatbot(byProfiles, basicUser)).toBe(true)
    expect(canUserAccessChatbot(byProfiles, noProfileUser)).toBe(false)
    expect(canUserAccessChatbot({ profiles: ['deleted-orphan-profile'] }, basicUser)).toBe(false)
    expect(canUserAccessChatbot(byProfiles, adminUser)).toBe(true)
  })

  test('formats canonical owner keys', () => {
    expect(staffOwnerKey(' Alice@Example.ORG ')).toBe('staff:alice@example.org')
    expect(automationOwnerKey('auto-1')).toBe('automation:auto-1')
  })
})
