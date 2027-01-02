import { describe, expect, it } from 'bun:test'

import type { ChatTurn } from '../../../../shared/chat'
import type { AiContext } from '../../../utils/_schema'
import type { PreparedAiSession } from '../../../utils/ai-access'
import { streamChatAnswer } from '../../../utils/stream-chat'

const context: AiContext = {
  conv_id: '0198f1a0-7b6c-7000-8000-000000000001',
  config: {
    id: 'default',
    display: 'Pierre',
    capabilities: ['knowledge:public'],
    trace: 'none',
    attachments: false
  },
  role: 'user',
  content: 'Bonjour',
  user_email: null,
  conversation: []
}

const session: PreparedAiSession = {
  capabilities: ['knowledge:public'],
  projection: {
    projectionKey: 'public',
    includeRecords: false,
    allowedActivitesModules: [],
    includeReference: false,
    visibilities: ['public'],
    restrictedSourceIds: []
  },
  runtimeTools: { tools: ['read', 'sql', 'ask_user'], skills: [] },
  accessFingerprint: 'fp-public',
  dossierJson: null,
  inlineDossier: false,
  vmGrant: null,
  capabilitiesMarkdown: '',
  ownerKey: null
}

async function collect(answer: ReturnType<typeof streamChatAnswer>) {
  const lines: string[] = []
  for await (const line of answer.textStream) if (line) lines.push(line)
  return lines
}

describe('streamChatAnswer', () => {
  it('passes the previous turns on and persists the final reply', async () => {
    const history: ChatTurn[] = [{ role: 'user', text: 'Ma question d’avant' }]
    let saved = ''
    let replayed: unknown
    const lines = await collect(
      streamChatAnswer(context, session, history, undefined, undefined, undefined, {
        streamCopilot: async function* (_convId, _configId, _prompt, options) {
          replayed = options.history
          yield { type: 'done', fullContent: 'Réponse' }
        },
        saveReply: async (savedContext) => {
          saved = savedContext.content
        }
      })
    )
    expect(saved).toBe('Réponse')
    expect(replayed).toEqual(history)
    expect(lines.some((line) => line.includes('"stream_end"'))).toBe(true)
  })

  it('rolls attachments back and emits an error when the stream fails', async () => {
    let rolledBack = false
    const lines = await collect(
      streamChatAnswer(
        context,
        session,
        [],
        undefined,
        undefined,
        {
          claim() {},
          async rollback() {
            rolledBack = true
          }
        },
        {
          streamCopilot: async function* () {
            yield { type: 'thinking_delta', contentIndex: 0, delta: '…' }
            throw new Error('modèle indisponible')
          },
          saveReply: async () => {
            throw new Error('should not save')
          }
        }
      )
    )
    expect(rolledBack).toBe(true)
    expect(lines.at(-1)).toContain('"type":"error"')
  })
})
