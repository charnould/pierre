import type { ChatBoot } from '@pierre/shared/chat'

import { ChatMessages } from '@/features/chat/components/chat-messages'
import {
  type ChatStatus,
  isChatGenerating,
  type Message
} from '@/features/chat/lib/chat-session-types'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerProvider,
  MessageScrollerViewport
} from '@/shared/components/ui/message-scroller'

/** Le fil du composer flottant. À part pour ne charger le rendu Markdown qu’au premier message. */
export function FloatingComposerThread(p: {
  boot: ChatBoot
  messages: Message[]
  status: ChatStatus
  onRegenerate: () => void
}) {
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
      <MessageScroller className="flex-auto">
        <MessageScrollerViewport>
          <MessageScrollerContent aria-busy={isChatGenerating(p.status)}>
            <ChatMessages
              messages={p.messages}
              status={p.status}
              boot={p.boot}
              onRegenerate={p.onRegenerate}
            />
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
