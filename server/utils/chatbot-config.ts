import { canUserAccessChatbot } from '../../shared/access'
import {
  type ChatbotConfig,
  ChatbotConfigSchema,
  isDefaultChatbotConfig,
  type User
} from './_schema'
import {
  chatbotAgents,
  defaultChatbotReady,
  internalChatbot,
  listInternalChatbots
} from './setup-store'

const CONFIG_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

export class ChatbotConfigError extends Error {
  readonly code: 'invalid_config' | 'config_not_found'
  readonly status: 400 | 404

  constructor(code: 'invalid_config' | 'config_not_found', message: string, status: 400 | 404) {
    super(message)
    this.code = code
    this.status = status
    this.name = 'ChatbotConfigError'
  }
}

function assertCanonicalChatbotId(value: string): string {
  const id = value.trim()
  if (!CONFIG_ID.test(id)) {
    throw new ChatbotConfigError('invalid_config', 'Invalid chatbot configuration', 400)
  }
  return id
}

function withoutInstructions(root: Record<string, unknown>): Record<string, unknown> {
  const { instructions: _instructions, reasoning_effort: _effort, ...config } = root
  return config
}

export function loadChatbotConfig(requestedId: string): Promise<ChatbotConfig> {
  return Promise.try(() => {
    const id = assertCanonicalChatbotId(requestedId)
    const root = id === 'default' ? defaultChatbotReady() : internalChatbot(id)
    if (!root)
      throw new ChatbotConfigError('config_not_found', 'Chatbot configuration not found', 404)
    const parsed = ChatbotConfigSchema.safeParse(withoutInstructions(root))
    if (!parsed.success || parsed.data.id !== id) {
      throw new ChatbotConfigError('invalid_config', 'Invalid chatbot configuration', 400)
    }
    if (id !== 'default') {
      return { ...parsed.data, access: parsed.data.access ?? 'all' }
    }
    return parsed.data
  })
}

export function chatbotInstructions(id: string): string {
  return chatbotAgents(id)
}

export async function listAccessibleChatbots(
  user: User,
  loadConfig: (id: string) => Promise<ChatbotConfig> = loadChatbotConfig,
  listInternalIds: () => readonly string[] = () => listInternalChatbots().map((c) => c.id)
): Promise<ChatbotConfig[]> {
  const configs: ChatbotConfig[] = []

  try {
    const publicConfig = await loadConfig('default')
    if (isDefaultChatbotConfig(publicConfig)) configs.push(publicConfig)
  } catch {
    // Public chatbot is absent until its pieces are ready.
  }

  for (const id of listInternalIds()) {
    if (id === 'default') continue
    try {
      const config = await loadConfig(id)
      if (canUserAccessChatbot(config.access, user)) {
        configs.push(config)
      }
    } catch {
      // Chatbot may have been removed or have an invalid configuration.
    }
  }

  return configs.toSorted((a, b) => a.display.localeCompare(b.display, 'fr'))
}
