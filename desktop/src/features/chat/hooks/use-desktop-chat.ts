import type { ChatBoot } from '@pierre/shared/chat'
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'

import { moduleReady, subscribeCustomization } from '@/shared/lib/instance-customization'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'
import { warnRenderer } from '@/shared/lib/renderer-log'

async function fetchBoot(url: string, config?: string): Promise<ChatBoot | null> {
  try {
    return (await window.api.getChatBoot({ url, config })) ?? null
  } catch (error) {
    warnRenderer('useDesktopChat.boot', error)
    return null
  }
}

/**
 * La discussion générale du Desktop : une par session connectée, relue quand les droits changent.
 * La remplacer ou démonter le composant libère sa VM.
 */
export function useDesktopChat(url: string, accessSignature: string) {
  const isConfigured = useSyncExternalStore(subscribeCustomization, () => moduleReady('chatbot'))
  const [boot, setBoot] = useState<ChatBoot | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const bootRef = useRef<ChatBoot | null>(null)

  function replace(next: ChatBoot) {
    if (bootRef.current && bootRef.current.convId !== next.convId)
      releaseConversationVm(url, bootRef.current.convId)
    bootRef.current = next
    setBoot(next)
    setHasFailed(false)
  }

  const load = useEffectEvent(async (isCurrent: () => boolean) => {
    const current = bootRef.current
    // Un profil retiré à l’utilisateur ne répond plus : on revient alors au profil par défaut.
    const next = (current && (await fetchBoot(url, current.configId))) ?? (await fetchBoot(url))
    if (!isCurrent()) return
    if (next)
      replace(next.configId === current?.configId ? { ...next, convId: current.convId } : next)
    else setHasFailed(!current)
  })
  useEffect(() => {
    if (!isConfigured) return undefined
    let isCurrent = true
    void load(() => isCurrent)
    return () => {
      isCurrent = false
    }
  }, [isConfigured, accessSignature, attempt])
  useEffect(() => () => releaseConversationVm(url, bootRef.current?.convId), [url])

  return {
    isConfigured,
    boot: isConfigured ? boot : null,
    hasFailed: isConfigured && hasFailed,
    retry: () => {
      setHasFailed(false)
      setAttempt((n) => n + 1)
    },
    /** Prépare une discussion neuve, sans toucher à celle en cours. */
    prepare: (configId: string) => fetchBoot(url, configId),
    replace
  }
}
