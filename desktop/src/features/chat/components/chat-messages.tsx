import type { ChatBoot } from '@pierre/shared/chat'
import { Fragment, memo } from 'react'

import { resolveAssistantPhase } from '@/features/chat/lib/chat-assistant-phase'
import { messageText } from '@/features/chat/lib/chat-session-messages'
import type { ChatStatus, Message as ChatMessage } from '@/features/chat/lib/chat-session-types'
import { type ChatRenderGroup, groupChatParts } from '@/features/chat/lib/group-chat-parts'
import { AgentWorkTrace, GeneratedMarkdown } from '@/shared/components/agent-work-trace'
import { AttachmentItems } from '@/shared/components/attachment-items'
import { CopyIdButton } from '@/shared/components/inspector/copy-id-button'
import { Button } from '@/shared/components/ui/button'
import { Bubble, BubbleContent, Message, MessageContent } from '@/shared/components/ui/message'
import { MessageScrollerItem } from '@/shared/components/ui/message-scroller'

const ChatAssistantRow = memo(function ChatAssistantRowInner(p: {
  msg: ChatMessage
  isLast: boolean
  status: ChatStatus
  boot: ChatBoot
  copyable?: boolean
  onRegenerate?: () => void
}) {
  const hasContent = p.msg.parts.some((x) => x.type !== 'text' || x.text.trim().length > 0)
  const phase = resolveAssistantPhase(p.isLast, p.status, hasContent)
  const streaming = p.isLast && (p.status === 'submitted' || p.status === 'streaming')
  const groups = groupChatParts(p.msg.parts)
  const copyText = p.copyable && !streaming ? messageText(p.msg, '\n\n').trim() : ''
  const rows: ChatRenderGroup[] =
    !hasContent && (phase === 'error' || phase === 'stopped')
      ? []
      : !groups.length && streaming
        ? [{ type: 'work', parts: [] }]
        : groups
  const notice =
    phase === 'error'
      ? [
          hasContent
            ? 'La génération a échoué.'
            : "Une erreur s'est produite chez le fournisseur de modèle.",
          'Réessayer',
          hasContent ? 'text-destructive text-sm' : 'text-muted-foreground'
        ]
      : phase === 'stopped'
        ? [
            'Génération interrompue.',
            'Regénérer',
            hasContent ? 'text-muted-foreground text-sm' : 'text-muted-foreground'
          ]
        : null

  if (!rows.length && !notice) return null
  return (
    <Message align="start">
      <MessageContent streaming={streaming && rows.at(-1)?.type === 'text'}>
        {rows.map((g, i) =>
          g.type === 'text' ? (
            <GeneratedMarkdown
              key={g.part.contentIndex}
              animated={streaming}
              className="typeset-reply"
            >
              {g.part.text}
            </GeneratedMarkdown>
          ) : (
            <AgentWorkTrace
              key={`work-${i}`}
              parts={g.parts}
              display={p.boot.trace}
              active={streaming && i === rows.length - 1}
              duration={p.msg.reasoningDuration}
              hold
            />
          )
        )}
        {copyText && <CopyIdButton value={copyText} label="Copier la réponse" />}
        {notice && (
          <p className={notice[2]}>
            {notice[0]}{' '}
            <Button type="button" variant="inline-link" onClick={() => p.onRegenerate?.()}>
              {notice[1]}
            </Button>
          </p>
        )}
      </MessageContent>
    </Message>
  )
})

const ChatUserRow = memo(function ChatUserRowInner(p: { message: ChatMessage }) {
  const content = messageText(p.message, '')
  return (
    <Message align="end">
      <MessageContent className="items-end">
        {content && (
          <Bubble variant="muted" align="end">
            <BubbleContent dir="auto">{content}</BubbleContent>
          </Bubble>
        )}
        {p.message.attachments && (
          <AttachmentItems
            attachments={p.message.attachments}
            layout="chip"
            className="max-w-4/5"
          />
        )}
      </MessageContent>
    </Message>
  )
})

export function ChatMessages(p: {
  messages: ChatMessage[]
  status: ChatStatus
  boot: ChatBoot
  copyable?: boolean
  onRegenerate: () => void
  scroller?: boolean
}) {
  const scroller = p.scroller ?? true
  return (
    <>
      {p.messages.map((msg, i) => {
        const isLast = i === p.messages.length - 1
        const row =
          msg.role === 'user' ? (
            <ChatUserRow message={msg} />
          ) : (
            <ChatAssistantRow
              msg={msg}
              isLast={isLast}
              status={isLast ? p.status : 'ready'}
              boot={p.boot}
              copyable={p.copyable}
              onRegenerate={isLast ? p.onRegenerate : undefined}
            />
          )
        return scroller ? (
          <MessageScrollerItem key={msg.id} messageId={msg.id} scrollAnchor={msg.role === 'user'}>
            {row}
          </MessageScrollerItem>
        ) : (
          <Fragment key={msg.id}>{row}</Fragment>
        )
      })}
    </>
  )
}
