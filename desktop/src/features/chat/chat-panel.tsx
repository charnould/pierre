import type { ChatBoot } from '@pierre/shared/chat'
import { useEffect, useRef, useState } from 'react'

import {
  CHAT_COMPOSER_PLACEHOLDER,
  ChatComposer,
  type ChatComposerHandle
} from '@/features/chat/components/chat-composer'
import { ChatMessages } from '@/features/chat/components/chat-messages'
import { ChatPublicEmpty } from '@/features/chat/components/chat-public-empty'
import { QuestionCard } from '@/features/chat/components/question-card'
import { useChatAttachments } from '@/features/chat/hooks/use-chat-attachments'
import { useChatSession } from '@/features/chat/hooks/use-chat-session'
import { isChatGenerating } from '@/features/chat/lib/chat-session-types'
import type { ChatTransport } from '@/features/chat/lib/chat-transport'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerProvider,
  MessageScrollerViewport
} from '@/shared/components/ui/message-scroller'
import { cn } from '@/shared/lib/utils'

const MEASURE = 'w-full max-w-3xl'
function EmptyGreeting(p: { greetings: string[]; large: boolean }) {
  const [line] = useState(
    () => p.greetings[Math.floor(Math.random() * p.greetings.length)] ?? p.greetings[0]
  )
  return (
    <p
      data-slot="chat-empty-greeting"
      className={cn(
        'px-3 font-serif tracking-normal',
        p.large ? 'text-4xl leading-tight' : 'text-2xl leading-8'
      )}
    >
      {line}
    </p>
  )
}

export function ChatPanel(p: {
  boot: ChatBoot
  transport: ChatTransport
  composerAppearance?: 'paper' | 'form'
  scroll?: 'panel' | 'window'
  arrival?: boolean
  placeholder?: string
  copyable?: boolean
}) {
  const windowScroll = p.scroll === 'window'
  const arrival = p.arrival ?? false
  const composerRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<ChatComposerHandle>(null)
  const [composerHeight, setComposerHeight] = useState(88)
  const [examplePreview, setExamplePreview] = useState<string | null>(null)
  const session = useChatSession(p.boot, p.transport)
  const { messages, status } = session
  const generating = isChatGenerating(status)
  const allowFiles = p.boot.attachments
  const isEmpty = !messages.length
  const showInvite = isEmpty && !session.pendingQuestionnaire
  const showExamples = showInvite && p.boot.examples.length > 0
  const attachments = useChatAttachments({
    isEnabled: allowFiles,
    isGenerating: generating,
    usage: session.attachmentUsage
  })

  useEffect(() => {
    const el = windowScroll && !isEmpty ? composerRef.current : null
    if (!el) {
      document.documentElement.style.scrollPaddingBottom = ''
      return
    }
    const target = el
    function update() {
      const h = Math.ceil(target.getBoundingClientRect().height)
      setComposerHeight(h)
      document.documentElement.style.scrollPaddingBottom = `${h}px`
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      observer.disconnect()
      document.documentElement.style.scrollPaddingBottom = ''
    }
  }, [isEmpty, windowScroll])

  useEffect(() => {
    if (!windowScroll) return
    const root = document.documentElement
    if (generating || window.innerHeight + window.scrollY >= root.scrollHeight - 96)
      window.scrollTo({ top: root.scrollHeight })
  }, [windowScroll, generating, messages])

  function handleSend(text: string, files: File[] = []) {
    void session.sendMessage(text, { files: allowFiles ? files : [] })
    focusRef.current?.focus()
  }

  const messagesEl = (
    <ChatMessages
      messages={messages}
      status={status}
      boot={p.boot}
      copyable={p.copyable}
      onRegenerate={session.regenerate}
      scroller={!windowScroll}
    />
  )

  return (
    <div
      className={cn(
        'relative mx-auto flex w-full flex-col',
        windowScroll ? (isEmpty ? 'min-h-dvh' : undefined) : 'min-h-0 flex-1'
      )}
      style={windowScroll && !isEmpty ? { paddingBottom: composerHeight } : undefined}
      {...attachments.dropHandlers}
    >
      {session.statusLiveRegion}
      {!isEmpty &&
        (windowScroll ? (
          <div
            className={cn('mx-auto flex flex-col gap-6 px-6 py-6', MEASURE)}
            aria-busy={generating}
          >
            {messagesEl}
          </div>
        ) : (
          <MessageScrollerProvider
            key={p.boot.configId}
            autoScroll
            defaultScrollPosition="last-anchor"
          >
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent
                  padded
                  className={cn('mx-auto', MEASURE)}
                  aria-busy={generating}
                >
                  {messagesEl}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        ))}
      <div
        data-slot={isEmpty ? 'chat-empty-stage' : undefined}
        className={cn(
          'flex flex-col',
          isEmpty ? 'min-h-0 flex-1' : 'shrink-0',
          isEmpty && !windowScroll && 'overflow-y-auto'
        )}
      >
        {isEmpty && <div data-slot="chat-empty-rise" className="min-h-0 flex-1" aria-hidden />}
        <div
          ref={composerRef}
          className={cn(
            windowScroll
              ? isEmpty
                ? 'px-6'
                : 'bg-background fixed inset-x-0 bottom-0 z-10 px-6 py-3'
              : cn('mx-auto flex flex-col px-6', MEASURE, !isEmpty && 'pb-6')
          )}
        >
          <div className={windowScroll ? cn('mx-auto flex flex-col', MEASURE) : 'contents'}>
            <div data-slot="chat-invitation" className="flex flex-col gap-4">
              {session.pendingQuestionnaire && (
                <QuestionCard
                  pending={session.pendingQuestionnaire}
                  error={session.questionnaireError}
                  onAnswer={session.submitQuestionnaire}
                />
              )}
              <div className={cn('flex flex-col', arrival ? 'gap-4' : 'gap-2')}>
                {showInvite && p.boot.greetings.length > 0 && (
                  <EmptyGreeting
                    key={p.boot.configId}
                    greetings={p.boot.greetings}
                    large={arrival && !p.boot.embed}
                  />
                )}
                <ChatComposer
                  ref={focusRef}
                  status={status}
                  files={attachments.files}
                  previewUrls={attachments.previewUrls}
                  fileErrors={attachments.errors}
                  dropActive={attachments.isDropActive}
                  allowAttachments={allowFiles}
                  appearance={p.composerAppearance ?? 'paper'}
                  autoFocus={!p.boot.embed}
                  placeholder={
                    (showExamples ? examplePreview : null) ??
                    p.placeholder ??
                    CHAT_COMPOSER_PLACEHOLDER
                  }
                  onSend={handleSend}
                  onAddFiles={attachments.add}
                  onRemoveFile={attachments.remove}
                  onFilesSent={attachments.clear}
                  onStop={session.stop}
                />
              </div>
              {showExamples && (
                <ChatPublicEmpty
                  examples={p.boot.examples}
                  onExample={handleSend}
                  onPreview={setExamplePreview}
                />
              )}
            </div>
            {!isEmpty && p.boot.disclaimer && (
              <p
                data-slot="chat-disclaimer"
                className="text-muted-foreground mt-2 text-center leading-4"
              >
                {p.boot.disclaimer}
              </p>
            )}
          </div>
        </div>
        {isEmpty && <div data-slot="chat-empty-fall" className="min-h-0 flex-1" aria-hidden />}
      </div>
    </div>
  )
}
