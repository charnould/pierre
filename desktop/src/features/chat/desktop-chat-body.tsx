import type { ChatBoot } from '@pierre/shared/chat'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { ChatPanel, type ChatPanelHandle } from '@/features/chat/chat-panel'
import { ProfileSelector } from '@/features/chat/components/profile-selector'
import { createIpcChatTransport } from '@/features/chat/lib/ipc-chat-transport'
import { ModuleGate } from '@/shared/components/module-gate'
import { Spinner } from '@/shared/components/ui/spinner'
import { moduleReady, subscribeCustomization } from '@/shared/lib/instance-customization'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { cn } from '@/shared/lib/utils'

export type PendingChatPrompt = {
  id: number
  text: string
  configId: string | null
}
export type DesktopChatBodyProps = {
  url?: string
  agentName: string
  active: boolean
  accessSignature?: string
  configId?: string | null
  onConfigId?: (configId: string) => void
  pendingPrompt?: PendingChatPrompt | null
  onConsumePrompt?: (id: number) => void
  compactEmpty?: boolean
  onHasMessagesChange?: (hasMessages: boolean) => void
}
type BootState = { url: string; sig: string; data: ChatBoot | null }

export async function switchChatProfile(
  url: string,
  boot: ChatBoot,
  configId: string,
  panel: ChatPanelHandle | null
): Promise<ChatBoot | null> {
  if (configId === boot.configId) return boot
  panel?.stop()
  releaseConversationVm(url, boot.convId)
  try {
    const data = await window.api.getChatBoot({ url, config: configId })
    if (data) {
      panel?.clearMessages()
      return data
    }
  } catch (error) {
    warnRenderer('DesktopChatBody.profile', error)
  }
  panel?.resetAfterAbortedStop()
  return null
}

export function DesktopChatBody(p: DesktopChatBodyProps) {
  const {
    url,
    active,
    accessSignature = '',
    configId = null,
    onConfigId,
    pendingPrompt,
    onConsumePrompt,
    compactEmpty = false
  } = p
  const panelRef = useRef<ChatPanelHandle>(null)
  const consumedIdRef = useRef<number | null>(null)
  const convRef = useRef<{ url: string; convId: string } | null>(null)
  const attemptedRef = useRef<string | null>(null)
  const [failedConfigId, setFailedConfigId] = useState<string | null>(null)
  const [bootState, setBootState] = useState<BootState | null>(null)
  const ready = useSyncExternalStore(subscribeCustomization, () => moduleReady('chatbot'))
  const sig = `${url ?? ''}\0${ready ? '1' : '0'}\0${accessSignature}`
  const boot = bootState && bootState.url === url ? bootState.data : null
  const transport = useMemo(() => (url ? createIpcChatTransport(url) : null), [url])

  useEffect(
    () => () => {
      if (convRef.current) releaseConversationVm(convRef.current.url, convRef.current.convId)
    },
    []
  )
  useEffect(() => {
    if (boot && url) convRef.current = { url, convId: boot.convId }
    if (boot) onConfigId?.(boot.configId)
    if (!active) return
    const frame = requestAnimationFrame(() => panelRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [active, boot, onConfigId, url])

  useEffect(() => {
    if (!active) {
      attemptedRef.current = null
      return
    }
    if (!url || !window.api?.getChatBoot || attemptedRef.current === sig) return
    if (bootState?.url === url && bootState.sig === sig && bootState.data) return
    attemptedRef.current = sig
    let cancelled = false
    void (async () => {
      let data: ChatBoot | null = null
      try {
        data = (await window.api.getChatBoot({ url })) ?? null
      } catch (err) {
        if (!cancelled) warnRenderer('DesktopChatBody.boot', err)
      }
      if (cancelled) return
      setBootState((c) => {
        if (!data) return c?.data ? c : { url, sig, data: null }
        const convId =
          c?.url === url && c.data?.configId === data.configId ? c.data.convId : data.convId
        return { url, sig, data: { ...data, convId } }
      })
    })()
    return () => {
      cancelled = true
    }
  }, [active, bootState, sig, url])

  useEffect(() => {
    if (!active || !boot || !url) return undefined
    const target = pendingPrompt?.configId || configId
    if (target && target !== boot.configId && failedConfigId !== target) {
      let cancelled = false
      void switchChatProfile(url, boot, target, panelRef.current).then((data) => {
        if (cancelled) return
        if (data?.configId === target) {
          setFailedConfigId(null)
          setBootState({ url, sig, data })
          return
        }
        setFailedConfigId(target)
        if (pendingPrompt?.configId === target && consumedIdRef.current !== pendingPrompt.id) {
          consumedIdRef.current = pendingPrompt.id
          onConsumePrompt?.(pendingPrompt.id)
        }
      })
      return () => {
        cancelled = true
      }
    }
    if (
      !transport ||
      !pendingPrompt ||
      !panelRef.current ||
      consumedIdRef.current === pendingPrompt.id
    )
      return undefined
    if (pendingPrompt.configId && pendingPrompt.configId !== boot.configId) return undefined
    consumedIdRef.current = pendingPrompt.id
    panelRef.current.sendPrompt(pendingPrompt.text)
    onConsumePrompt?.(pendingPrompt.id)
    return undefined
  }, [active, boot, configId, failedConfigId, onConsumePrompt, pendingPrompt, sig, transport, url])

  const loading = Boolean(url && active && bootState?.url !== url)
  const statusText = !url
    ? 'Configurez et connectez-vous pour accéder au chatbot.'
    : loading
      ? 'Chargement du chatbot…'
      : 'Impossible de charger le chatbot.'

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ModuleGate entry="chatbot">
        <div
          data-chat-chrome="desktop"
          className={cn(
            'relative flex min-h-0 flex-1 flex-col overflow-hidden',
            compactEmpty ? 'bg-transparent' : 'bg-background'
          )}
        >
          {!url || !boot || !transport ? (
            <div className="flex min-h-26 flex-1 items-center justify-center px-4">
              <div className="flex max-w-sm flex-col items-center gap-2" role="status">
                {loading && <Spinner aria-hidden role="presentation" />}
                <p className="text-muted-foreground text-center text-balance">{statusText}</p>
              </div>
            </div>
          ) : (
            <ChatPanel
              ref={panelRef}
              boot={boot}
              composerAppearance="form"
              minimal
              compactEmpty={compactEmpty}
              onHasMessagesChange={p.onHasMessagesChange}
              transport={transport}
              composerAccessory={
                <ProfileSelector
                  configs={boot.displayableConfigs}
                  activeId={boot.configId}
                  agentName={p.agentName}
                  onSelect={async (newConfigId) => {
                    const data = await switchChatProfile(url, boot, newConfigId, panelRef.current)
                    if (data && data !== boot) setBootState({ url, sig, data })
                  }}
                />
              }
            />
          )}
        </div>
      </ModuleGate>
    </div>
  )
}
