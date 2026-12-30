import { describe, expect, test } from 'bun:test'

import type { BusinessModuleId } from '../../../../shared/modules'
import type { ChatbotConfig, User } from '../../../utils/_schema'
import { resolveAuthorizedChatConfig } from '../../../utils/chat-config-access'

function makeUser(overrides: Partial<User> = {}): User {
  return {
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: [],
    profileId: null,
    ...overrides
  }
}

const publicOn: ChatbotConfig = {
  id: 'default',
  display: 'Public',
  capabilities: ['knowledge:reference', 'knowledge:public'],
  trace: 'none',
  attachments: false,
  examples: [],
  disclaimer: null
}

const allInternal: ChatbotConfig = {
  id: 'interne',
  display: 'Interne',
  access: 'all',
  capabilities: ['knowledge:public'],
  trace: 'none',
  attachments: false
}

const adminOnly: ChatbotConfig = {
  ...allInternal,
  id: 'direction',
  display: 'Direction',
  access: 'admin'
}

const byModules: ChatbotConfig = {
  ...allInternal,
  id: 'impayes-bot',
  display: 'Assistant Impayés',
  access: { modules: ['repayment'] as BusinessModuleId[] }
}

const byProfiles: ChatbotConfig = {
  ...allInternal,
  id: 'esf-bot',
  display: 'Assistant ESF',
  access: { profiles: ['prof-esf'] }
}

const byOrphanProfile: ChatbotConfig = {
  ...allInternal,
  id: 'orphan-bot',
  display: 'Orphelin',
  access: { profiles: ['deleted-profile'] }
}

function load(configs: Record<string, ChatbotConfig>) {
  return async (id: string): Promise<ChatbotConfig> => {
    const config = configs[id]
    if (!config) throw new Error('missing')
    return config
  }
}

describe('resolveAuthorizedChatConfig', () => {
  test('allows anonymous and session access to the public agent', async () => {
    const loader = load({ default: publicOn })
    expect(await resolveAuthorizedChatConfig('default', null, loader)).toEqual(publicOn)
    expect(await resolveAuthorizedChatConfig('default', makeUser(), loader)).toEqual(publicOn)
  })

  test('allows any staff member when access is "all" and rejects anonymous', async () => {
    const loader = load({ interne: allInternal })
    expect(await resolveAuthorizedChatConfig('interne', makeUser(), loader)).toEqual(allInternal)
    await expect(resolveAuthorizedChatConfig('interne', null, loader)).rejects.toMatchObject({
      status: 403
    })
  })

  test('enforces "admin" access rule', async () => {
    const loader = load({ direction: adminOnly })
    await expect(
      resolveAuthorizedChatConfig('direction', makeUser({ isAdministrator: false }), loader)
    ).rejects.toMatchObject({ status: 403 })
    expect(
      await resolveAuthorizedChatConfig('direction', makeUser({ isAdministrator: true }), loader)
    ).toEqual(adminOnly)
  })

  test('enforces { modules } access rule with admin bypass', async () => {
    const loader = load({ 'impayes-bot': byModules })
    expect(
      await resolveAuthorizedChatConfig(
        'impayes-bot',
        makeUser({ moduleIds: ['repayment'] }),
        loader
      )
    ).toEqual(byModules)
    await expect(
      resolveAuthorizedChatConfig('impayes-bot', makeUser({ moduleIds: ['tickets'] }), loader)
    ).rejects.toMatchObject({ status: 403 })
    expect(
      await resolveAuthorizedChatConfig(
        'impayes-bot',
        makeUser({ isAdministrator: true, moduleIds: [] }),
        loader
      )
    ).toEqual(byModules)
  })

  test('enforces { profiles } access rule with admin bypass, null profileId, and orphan profiles', async () => {
    const loader = load({ 'esf-bot': byProfiles, 'orphan-bot': byOrphanProfile })
    expect(
      await resolveAuthorizedChatConfig('esf-bot', makeUser({ profileId: 'prof-esf' }), loader)
    ).toEqual(byProfiles)
    await expect(
      resolveAuthorizedChatConfig('esf-bot', makeUser({ profileId: null }), loader)
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      resolveAuthorizedChatConfig('esf-bot', makeUser({ profileId: 'other-prof' }), loader)
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      resolveAuthorizedChatConfig('orphan-bot', makeUser({ profileId: 'prof-esf' }), loader)
    ).rejects.toMatchObject({ status: 403 })
    expect(
      await resolveAuthorizedChatConfig(
        'esf-bot',
        makeUser({ isAdministrator: true, profileId: null }),
        loader
      )
    ).toEqual(byProfiles)
  })
})
