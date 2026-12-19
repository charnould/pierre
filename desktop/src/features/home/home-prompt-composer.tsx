import type { ChatBoot } from '@pierre/shared/chat'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { ChatComposer, DESKTOP_CHAT_PLACEHOLDER } from '@/features/chat/components/chat-composer'
import { ProfileSelector } from '@/features/chat/components/profile-selector'
import { moduleReady, subscribeCustomization } from '@/shared/lib/instance-customization'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { cn } from '@/shared/lib/utils'

type HomePromptComposerProps = {
  url?: string
  concealed?: boolean
  agentName: string
  chatbotIds: readonly string[]
  configId: string | null
  onConfigId: (configId: string) => void
  onSubmitPrompt: (text: string) => void
}

function preloadChatWindow(): void {
  void import('@/features/chat/chat-window')
}

export function HomePromptComposer({
  url,
  concealed = false,
  agentName,
  chatbotIds,
  configId,
  onConfigId,
  onSubmitPrompt
}: HomePromptComposerProps) {
  const [boot, setBoot] = useState<ChatBoot | null>(null)
  const chatbotReady = useSyncExternalStore(subscribeCustomization, () => moduleReady('chatbot'))
  const assigned = chatbotIds.join(',')

  useEffect(() => {
    if (!url || !window.api?.getChatBoot) return
    let cancelled = false
    void window.api.getChatBoot({ url }).then(
      (data) => {
        if (!cancelled) setBoot(data ?? null)
      },
      (error) => {
        if (!cancelled) warnRenderer('HomePromptComposer.boot', error)
      }
    )
    return () => {
      cancelled = true
    }
  }, [assigned, chatbotReady, url])

  const activeId = configId ?? boot?.configId ?? ''

  return (
    <div
      data-slot="home-composer"
      aria-hidden={concealed || undefined}
      className={cn('relative col-span-2 min-w-0', concealed && 'pointer-events-none invisible')}
      onPointerEnter={preloadChatWindow}
      onFocusCapture={preloadChatWindow}
    >
      <div className="absolute inset-x-0 top-0 z-10 flex min-h-full flex-col">
        <ChatComposer
          appearance="form"
          className="flex-1"
          status="ready"
          files={[]}
          previewUrls={[]}
          fileErrors={[]}
          dropActive={false}
          placeholder={DESKTOP_CHAT_PLACEHOLDER}
          composerAccessory={
            boot ? (
              <ProfileSelector
                configs={boot.displayableConfigs}
                activeId={activeId}
                agentName={agentName}
                onSelect={onConfigId}
              />
            ) : null
          }
          onSend={(text) => onSubmitPrompt(text)}
          onRemoveFile={() => {}}
          onFilesSent={() => {}}
          onStop={() => {}}
        />
      </div>
    </div>
  )
}
