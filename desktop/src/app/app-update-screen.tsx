import { Download, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Spinner } from '@/shared/components/ui/spinner'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type { AppUpdateState } from '@/shared/types/window-api'

export function useAppUpdateState(): AppUpdateState {
  const [updateState, setUpdateState] = useState<AppUpdateState>({
    status: 'idle'
  })

  useEffect(() => {
    let active = true
    let receivedPush = false
    const unsubscribe = window.api?.onAppUpdateState?.((next) => {
      receivedPush = true
      if (active) setUpdateState(next)
    })
    void window.api
      ?.getAppUpdateState?.()
      .then((current) => {
        if (active && !receivedPush && current) setUpdateState(current)
      })
      .catch((error) => {
        warnRenderer('App.updateState', error)
      })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  return updateState
}

type ActiveAppUpdateState = Exclude<AppUpdateState, { status: 'idle' }>

type AppUpdateScreenProps = {
  state: ActiveAppUpdateState
  onInstall: () => Promise<boolean>
  onRetry: () => void
  onDismiss: () => void
}

function buildScreenContent(
  state: ActiveAppUpdateState,
  restarting: boolean,
  actions: {
    onInstall: () => void
    onRetry: () => void
    onDismiss: () => void
  }
) {
  switch (state.status) {
    case 'downloading':
      return {
        icon: <Download />,
        title: 'Mise à jour en cours',
        description:
          'Téléchargement de la nouvelle version. L’application vous invitera à redémarrer dès qu’elle sera prête.',
        content: (
          <Button type="button" disabled>
            <Spinner data-icon="inline-start" aria-hidden />
            Téléchargement…
          </Button>
        )
      }
    case 'downloaded':
      return {
        icon: <Download />,
        title: state.version ? `Mise à jour ${state.version} prête` : 'Mise à jour prête',
        description: 'Redémarrez l’application pour installer la nouvelle version.',
        content: (
          <Button type="button" disabled={restarting} onClick={actions.onInstall}>
            {restarting ? <Spinner data-icon="inline-start" aria-hidden /> : null}
            {restarting ? 'Redémarrage…' : 'Redémarrer'}
          </Button>
        )
      }
    case 'error':
      return {
        icon: <TriangleAlert />,
        title: 'Échec de la mise à jour',
        description:
          'Impossible de télécharger la nouvelle version. Vérifiez votre connexion et réessayez.',
        content: (
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={actions.onDismiss}>
              Plus tard
            </Button>
            <Button type="button" onClick={actions.onRetry}>
              Réessayer
            </Button>
          </div>
        )
      }
  }
}

export function AppUpdateScreen({ state, onInstall, onRetry, onDismiss }: AppUpdateScreenProps) {
  const [restarting, setRestarting] = useState(false)

  async function handleInstall() {
    setRestarting(true)
    try {
      const ok = await onInstall()
      if (!ok) setRestarting(false)
    } catch {
      setRestarting(false)
    }
  }

  const { icon, title, description, content } = buildScreenContent(state, restarting, {
    onInstall: () => void handleInstall(),
    onRetry,
    onDismiss
  })

  return (
    <div className="bg-background flex h-full flex-col overflow-hidden">
      <header
        className="drag bg-background relative z-20 flex h-(--titlebar-height) w-full shrink-0 items-center"
        data-pierre-titlebar=""
      />
      <main className="bg-background flex min-h-0 flex-1 flex-col">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">{icon}</EmptyMedia>
            <EmptyTitle>{title}</EmptyTitle>
            <EmptyDescription>{description}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{content}</EmptyContent>
        </Empty>
      </main>
    </div>
  )
}
