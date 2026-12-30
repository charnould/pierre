import { expect, test } from 'bun:test'

import { AiContextSchema, type ChatbotConfig } from '../../../utils/_schema'

const config: ChatbotConfig = {
  id: 'default',
  display: 'PIERRE',
  capabilities: ['knowledge:reference', 'knowledge:public'],
  trace: 'none',
  attachments: false,
  greetings: ['Bonjour'],
  examples: ['Question'],
  disclaimer: 'Vérifier.'
}

test('AiContextSchema keeps LLM fields and fills defaults', async () => {
  expect(
    await AiContextSchema.parseAsync({
      role: 'user',
      conv_id: '22222',
      config,
      content: 'bonjour'
    })
  ).toEqual({
    config,
    content: 'bonjour',
    conv_id: '22222',
    conversation: [],
    user_email: null,
    role: 'user'
  })
})
