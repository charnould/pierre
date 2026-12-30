import type { AiStreamMessage } from '../../../shared/ai-stream-events'
import type { AutomationRecord } from '../../../shared/automations'
import { prepareAiSession } from '../ai-access'
import { streamCopilot } from '../copilot-agent'
import { getUser } from '../handle-user'
import { destroyVm } from '../vm-registry'
import { WORKFLOW_USER_PROMPT } from '../workflow-payload'
import { AutomationsError } from './store'

type ReportStream = typeof streamCopilot

function messageText(message: AiStreamMessage): string {
  return message.content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('')
}

/** The stored report is the single article in the final assistant message. */
function reportArticle(text: string): string {
  const articles = [...text.matchAll(/<article\b([^>]*)>[\s\S]*?<\/article>/gi)].filter((match) =>
    /\bclass\s*=\s*["'][^"']*\breport\b/.test(match[1] ?? '')
  )
  if (articles.length !== 1) throw new AutomationsError('Rapport invalide.', 'unavailable')
  return articles[0]![0]
}

export async function executeAutomation(
  automation: AutomationRecord,
  context: { runToken: string; signal: AbortSignal },
  stream: ReportStream = streamCopilot
): Promise<{ kind: 'report'; content: string }> {
  const owner = await getUser(automation.owner)
  if (!owner) {
    throw new AutomationsError('Propriétaire de l’automatisation introuvable.', 'forbidden')
  }
  const convId = Bun.randomUUIDv7()
  const session = prepareAiSession({
    convId,
    surface: { kind: 'automation', automation },
    caller: { kind: 'automation', automation, owner }
  })
  let lastMessage = ''
  try {
    for await (const chunk of stream(
      convId,
      'report',
      WORKFLOW_USER_PROMPT,
      {
        session,
        automationPrompt: automation.config.prompt,
        usage: {
          operation: 'automation',
          userEmail: automation.owner,
          automationId: automation.id
        }
      },
      undefined,
      context.signal
    )) {
      if (chunk.type === 'message_end') lastMessage = messageText(chunk.message)
    }
  } finally {
    await destroyVm(convId).catch(() => {})
  }
  return { kind: 'report', content: reportArticle(lastMessage) }
}
