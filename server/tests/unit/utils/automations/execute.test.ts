import { describe, expect, it } from 'bun:test'

import type { AutomationRecord } from '../../../../../shared/automations'
import { assertCanonicalConversationId } from '../../../../utils/ai-attachments'
import { executeAutomation } from '../../../../utils/automations/execute'
import { insertAutomationPrompt } from '../../../../utils/copilot-agent'
import { WORKFLOW_USER_PROMPT } from '../../../../utils/workflow-payload'

const report = {
  id: 'auto-1',
  type: 'report',
  name: 'Points chauds',
  description: '',
  status: 'running',
  owner: 'alice@example.org',
  mentions: [],
  schedule: { frequency: 'weekly', days: [1], hour: 8, minute: 0 },
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: null,
  config: { prompt: 'Les impayés de la semaine.', maxReports: 6 }
} satisfies AutomationRecord

function run(
  content: Array<
    | { type: 'text'; text: string }
    | { type: 'toolCall'; id: string; name: string; arguments: unknown }
  >
) {
  return executeAutomation(
    report,
    { runToken: 'run-1', signal: new AbortController().signal },
    async function* () {
      yield {
        type: 'message_end' as const,
        message: { role: 'assistant' as const, content }
      }
    }
  )
}

describe('report consigne', () => {
  it('replaces the slot with the form prompt', () => {
    const consigne = 'Consignes.\n\n{{automation-prompt}}\n\nFin.'
    expect(insertAutomationPrompt(consigne, 'Les impayés.')).toBe(
      'Consignes.\n\nLes impayés.\n\nFin.'
    )
  })

  it('leaves the consigne unchanged when the slot is absent', () => {
    expect(insertAutomationPrompt('Consignes seules.', 'Les impayés.')).toBe('Consignes seules.')
  })
})

describe('report execution', () => {
  it('stores the single article from the final message and ignores earlier turns', async () => {
    let mission = ''
    let automationPrompt: string | undefined
    const result = await executeAutomation(
      report,
      { runToken: 'run-1', signal: new AbortController().signal },
      async function* (convId, configId, prompt, _model, _signal, _images, _effort, options) {
        expect(assertCanonicalConversationId(convId)).toBe(convId)
        expect(configId).toBe('report')
        mission = prompt
        automationPrompt = options?.automationPrompt
        yield {
          type: 'message_end' as const,
          message: {
            role: 'assistant' as const,
            content: [{ type: 'text' as const, text: 'Analyse en cours...' }]
          }
        }
        yield {
          type: 'message_end' as const,
          message: {
            role: 'assistant' as const,
            content: [
              {
                type: 'text' as const,
                text: 'Intro.\n<article class="report"><p>Les impayés.</p></article>\nFin.'
              }
            ]
          }
        }
      }
    )
    expect(mission).toBe(WORKFLOW_USER_PROMPT)
    expect(automationPrompt).toBe('Les impayés de la semaine.')
    expect(result.content).toBe('<article class="report"><p>Les impayés.</p></article>')
  })

  it('rejects a final message without exactly one report article', async () => {
    await expect(run([{ type: 'text', text: '<p>Pas d’article.</p>' }])).rejects.toThrow(
      'Rapport invalide.'
    )
    await expect(
      run([
        {
          type: 'text',
          text: '<article class="report"><p>Un</p></article><article class="report"><p>Deux</p></article>'
        }
      ])
    ).rejects.toThrow('Rapport invalide.')
  })
})
