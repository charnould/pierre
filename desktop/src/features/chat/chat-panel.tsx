import type { ChatBoot } from '@pierre/shared/chat'
import {
  type DragEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState
} from 'react'

import {
  CHAT_COMPOSER_PLACEHOLDER,
  ChatComposer,
  type ChatComposerHandle,
  DESKTOP_CHAT_PLACEHOLDER
} from '@/features/chat/components/chat-composer'
import { ChatMessages } from '@/features/chat/components/chat-messages'
import { ChatPublicEmpty } from '@/features/chat/components/chat-public-empty'
import { QuestionCard } from '@/features/chat/components/question-card'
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
import {
  filesFromDataTransfer,
  hasDraggedFiles,
  mergeAttachmentFiles
} from '@/shared/lib/attachment-files'
import { cn } from '@/shared/lib/utils'

export type ChatPanelHandle = {
  focus: () => void
  sendPrompt: (text: string) => void
  stop: () => void
  clearMessages: () => void
  resetAfterAbortedStop: () => void
}
type PendingItem = { file: File; previewUrl?: string }
const MEASURE = 'w-full max-w-3xl'
function revokeUrls(items: PendingItem[]) {
  return items.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl))
}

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

export function ChatPanel({
  ref,
  onHasMessagesChange,
  ...p
}: {
  boot: ChatBoot
  transport: ChatTransport
  composerAccessory?: ReactNode
  composerAppearance?: 'paper' | 'form' | 'embedded'
  minimal?: boolean
  compactEmpty?: boolean
  onHasMessagesChange?: (hasMessages: boolean) => void
  scroll?: 'panel' | 'window'
  arrival?: boolean
  ref?: Ref<ChatPanelHandle>
}) {
  const windowScroll = p.scroll === 'window'
  const minimal = p.minimal ?? false
  const compactEmpty = p.compactEmpty ?? false
  const arrival = p.arrival ?? false
  const composerRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<ChatComposerHandle>(null)
  const dragDepthRef = useRef(0)
  const [composerHeight, setComposerHeight] = useState(88)
  const [pending, setPending] = useState<PendingItem[]>([])
  const [fileErrors, setFileErrors] = useState<string[]>([])
  const [dropActive, setDropActive] = useState(false)
  const [examplePreview, setExamplePreview] = useState<string | null>(null)
  const session = useChatSession(p.boot, p.transport)
  const { messages, status, sendMessage, stop, clearMessages, resetAfterAbortedStop } = session

  useImperativeHandle(
    ref,
    () => ({
      focus: () => focusRef.current?.focus(),
      sendPrompt: (text: string) => {
        void sendMessage(text)
        focusRef.current?.focus()
      },
      stop,
      clearMessages,
      resetAfterAbortedStop
    }),
    [sendMessage, stop, clearMessages, resetAfterAbortedStop]
  )

  const generating = isChatGenerating(status)
  const allowFiles = p.boot.attachments
  const isEmpty = !messages.length
  const showInvite = !minimal && isEmpty && !session.pendingQuestionnaire
  const showExamples = showInvite && p.boot.examples.length > 0
  const isCompactEmpty = isEmpty && compactEmpty && !session.pendingQuestionnaire
  const centeredEmpty = isEmpty && !isCompactEmpty
  const isEmbeddedDock = minimal && !isEmpty && !session.pendingQuestionnaire
  const appearance = minimal
    ? isEmpty && !compactEmpty
      ? 'form'
      : 'embedded'
    : (p.composerAppearance ?? 'paper')

  const revokePendingUrls = useEffectEvent(() => revokeUrls(pending))
  useEffect(() => {
    onHasMessagesChange?.(!isEmpty)
  }, [isEmpty, onHasMessagesChange])
  useEffect(() => () => revokePendingUrls(), [])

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

  function addFiles(incoming: File[]) {
    const res = mergeAttachmentFiles(
      pending.map((x) => x.file),
      incoming,
      session.attachmentUsage
    )
    setPending(
      res.files.map(
        (file) =>
          pending.find((x) => x.file === file) ?? {
            file,
            previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
          }
      )
    )
    setFileErrors(res.errors)
  }
  function dropFiles(index?: number) {
    setPending((prev) => {
      revokeUrls(index === undefined ? prev : prev[index] ? [prev[index]] : [])
      return index === undefined ? [] : prev.filter((_, i) => i !== index)
    })
    setFileErrors([])
  }
  function handleSend(text: string, files: File[] = []) {
    void sendMessage(text, { files: allowFiles ? files : [] })
    focusRef.current?.focus()
  }
  function onDrag(e: DragEvent<HTMLDivElement>, fn: () => void) {
    if (!hasDraggedFiles(e.dataTransfer)) return
    e.preventDefault()
    fn()
  }
  const dropHandlers = allowFiles
    ? {
        onDragEnter: (e: DragEvent<HTMLDivElement>) =>
          onDrag(e, () => !generating && ++dragDepthRef.current === 1 && setDropActive(true)),
        onDragOver: (e: DragEvent<HTMLDivElement>) =>
          onDrag(e, () => (e.dataTransfer.dropEffect = generating ? 'none' : 'copy')),
        onDragLeave: () => {
          if (dragDepthRef.current > 0 && --dragDepthRef.current === 0) setDropActive(false)
        },
        onDrop: (e: DragEvent<HTMLDivElement>) =>
          onDrag(e, () => {
            dragDepthRef.current = 0
            setDropActive(false)
            if (!generating) addFiles(filesFromDataTransfer(e.dataTransfer))
          })
      }
    : undefined

  const messagesEl = (
    <ChatMessages
      messages={messages}
      status={status}
      boot={p.boot}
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
      {...dropHandlers}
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
          centeredEmpty && 'min-h-0 flex-1',
          centeredEmpty && !windowScroll && 'overflow-y-auto',
          !isEmpty && 'shrink-0'
        )}
      >
        {centeredEmpty && (
          <div data-slot="chat-empty-rise" className="min-h-0 flex-1" aria-hidden />
        )}
        <div
          ref={composerRef}
          className={cn(
            windowScroll
              ? isEmpty
                ? 'px-6'
                : 'bg-background fixed inset-x-0 bottom-0 z-10 px-6 py-3'
              : isCompactEmpty
                ? 'w-full'
                : isEmbeddedDock
                  ? 'border-border/60 bg-control w-full border-t'
                  : cn('mx-auto flex flex-col px-6', MEASURE, !isEmpty && 'pb-6')
          )}
        >
          <div
            className={
              windowScroll
                ? cn('mx-auto flex flex-col', MEASURE)
                : isEmbeddedDock
                  ? cn('mx-auto flex flex-col px-1.5 py-1', MEASURE)
                  : 'contents'
            }
          >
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
                  files={allowFiles ? pending.map((x) => x.file) : []}
                  previewUrls={allowFiles ? pending.map((x) => x.previewUrl) : []}
                  fileErrors={allowFiles ? fileErrors : []}
                  dropActive={allowFiles && dropActive}
                  allowAttachments={allowFiles}
                  appearance={appearance}
                  autoFocus={!p.boot.embed}
                  rows={2}
                  className={minimal && isEmpty ? 'min-h-26' : undefined}
                  composerAccessory={p.composerAccessory}
                  placeholder={
                    minimal
                      ? DESKTOP_CHAT_PLACEHOLDER
                      : ((showExamples ? examplePreview : null) ?? CHAT_COMPOSER_PLACEHOLDER)
                  }
                  onSend={handleSend}
                  onAddFiles={allowFiles ? addFiles : undefined}
                  onRemoveFile={dropFiles}
                  onFilesSent={() => dropFiles()}
                  onStop={stop}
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
            {!minimal && !isEmpty && p.boot.disclaimer && (
              <p
                data-slot="chat-disclaimer"
                className="text-muted-foreground mt-2 text-center leading-4"
              >
                {p.boot.disclaimer}
              </p>
            )}
          </div>
        </div>
        {centeredEmpty && (
          <div data-slot="chat-empty-fall" className="min-h-0 flex-1" aria-hidden />
        )}
      </div>
    </div>
  )
}
