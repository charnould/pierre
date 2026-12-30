import { canUserAccessChatbot } from '../../shared/access'
import { type ChatbotConfig, isDefaultChatbotConfig, type User } from './_schema'
import { loadChatbotConfig } from './chatbot-config'

const CONFIG_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

export class ChatConfigAccessError extends Error {
  readonly code: 'invalid_config' | 'forbidden'
  readonly status: 400 | 403

  constructor(code: 'invalid_config' | 'forbidden', message: string, status: 400 | 403) {
    super(message)
    this.code = code
    this.status = status
    this.name = 'ChatConfigAccessError'
  }
}

export async function resolveAuthorizedChatConfig(
  requestedId: string,
  user: User | null | undefined,
  loadConfig: (configName: string) => Promise<unknown> = loadChatbotConfig
): Promise<ChatbotConfig> {
  if (!CONFIG_ID.test(requestedId)) {
    throw new ChatConfigAccessError('invalid_config', 'Invalid chatbot configuration', 400)
  }

  let config: ChatbotConfig
  try {
    config = (await loadConfig(requestedId)) as ChatbotConfig
  } catch {
    throw new ChatConfigAccessError('invalid_config', 'Invalid chatbot configuration', 400)
  }

  if (!config || config.id !== requestedId) {
    throw new ChatConfigAccessError('invalid_config', 'Invalid chatbot configuration', 400)
  }

  const isAllowed =
    requestedId === 'default'
      ? isDefaultChatbotConfig(config)
      : user != null && canUserAccessChatbot(config.access, user)

  if (!isAllowed) {
    throw new ChatConfigAccessError('forbidden', 'Chatbot configuration access denied', 403)
  }

  return config
}
