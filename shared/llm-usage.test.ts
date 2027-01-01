import { describe, expect, it } from 'bun:test'

import { llmRunLabel } from './llm-usage'

describe('llmRunLabel', () => {
  it('names the module of a workflow run only', () => {
    expect(llmRunLabel({ operation: 'workflow', configId: 'about' })).toBe(
      'Générations · Synthèses'
    )
    expect(llmRunLabel({ operation: 'workflow', configId: 'inconnu' })).toBe('Générations')
    expect(llmRunLabel({ operation: 'chat', configId: 'about' })).toBe('Conversations')
  })
})
