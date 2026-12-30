import { expect, test } from 'bun:test'

import { ChatbotConfigSchema, chatbotSiteFields } from '../../../utils/_schema'

const publicShared = {
  display: 'X',
  capabilities: ['knowledge:reference', 'knowledge:public'] as const,
  trace: 'none' as const,
  attachments: false,
  greetings: ['Bonjour'],
  examples: ['Une question'],
  disclaimer: 'Vérifier.'
}

const internalShared = {
  ...publicShared,
  capabilities: ['records', 'knowledge:public', 'knowledge:internal'] as const,
  attachments: true
}

test('chatbot schema accepts valid configs and rejects unknown fields', () => {
  expect(ChatbotConfigSchema.safeParse({ id: 'default', ...publicShared }).success).toBe(true)
  expect(ChatbotConfigSchema.safeParse({ id: 'interne', ...internalShared }).success).toBe(true)
  expect(
    ChatbotConfigSchema.safeParse({ id: 'default', ...publicShared, enabled: true }).success
  ).toBe(false)
})

test('chatbot schema enforces hermetic rules on default chatbot', () => {
  expect(
    ChatbotConfigSchema.safeParse({ id: 'default', ...publicShared, attachments: true }).success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'default',
      ...publicShared,
      capabilities: ['records']
    }).success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'default',
      ...publicShared,
      capabilities: ['activities:write']
    }).success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'default',
      ...publicShared,
      capabilities: ['knowledge:internal']
    }).success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({ id: 'default', ...publicShared, access: 'all' }).success
  ).toBe(false)
})

test('chatbot schema validates access on internal chatbots', () => {
  expect(
    ChatbotConfigSchema.safeParse({ id: 'interne', ...internalShared, access: 'all' }).success
  ).toBe(true)
  expect(
    ChatbotConfigSchema.safeParse({ id: 'interne', ...internalShared, access: 'admin' }).success
  ).toBe(true)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'interne',
      ...internalShared,
      access: { modules: ['tickets', 'repayment'] }
    }).success
  ).toBe(true)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'interne',
      ...internalShared,
      access: { profiles: ['prof-1'] }
    }).success
  ).toBe(true)

  expect(
    ChatbotConfigSchema.safeParse({ id: 'interne', ...internalShared, access: { modules: [] } })
      .success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'interne',
      ...internalShared,
      access: { modules: ['unknown'] }
    }).success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({ id: 'interne', ...internalShared, access: { profiles: [] } })
      .success
  ).toBe(false)
  expect(
    ChatbotConfigSchema.safeParse({
      id: 'interne',
      ...internalShared,
      access: { profiles: ['  '] }
    }).success
  ).toBe(false)
})

test('chatbotSiteFields hides blank chrome', () => {
  expect(
    chatbotSiteFields({
      id: 'interne',
      ...internalShared,
      capabilities: [...internalShared.capabilities],
      greetings: ['  ', 'Bonjour'],
      examples: null,
      disclaimer: '  '
    }).greetings
  ).toEqual(['Bonjour'])
})
