import type { ChatBoot } from '../../shared/chat'
import type { ChatbotConfig } from './_schema'
import { chatbotSiteFields } from './_schema'

export type { ChatBoot }

export function buildChatBoot(
  activeConfig: ChatbotConfig,
  displayable: Array<{ id: string; display: string }>,
  embed = false
): ChatBoot {
  const site = chatbotSiteFields(activeConfig)
  return {
    convId: Bun.randomUUIDv7(),
    configId: activeConfig.id,
    greetings: site.greetings,
    disclaimer: site.disclaimer,
    examples: site.examples,
    displayableConfigs: displayable.map((c) => ({
      id: c.id,
      display: c.display,
      isActive: c.id === activeConfig.id
    })),
    trace: activeConfig.trace,
    attachments: activeConfig.id === 'default' ? false : activeConfig.attachments,
    embed
  }
}
