import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import type { AppUpdateState } from '@/shared/types/ipc'

import { AppUpdateScreen, useAppUpdateState } from './AppUpdateScreen'

setupDesktopTestDom()

describe('AppUpdateScreen', () => {
  test('renders downloading state with a disabled progress button', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(
          <AppUpdateScreen
            state={{ status: 'downloading' }}
            onInstall={async () => true}
            onRetry={() => {}}
            onDismiss={() => {}}
          />
        )
      })

      expect(host.textContent).toContain('Mise à jour en cours')
      const button = host.querySelector('button')
      expect(button?.textContent).toContain('Téléchargement…')
      expect(button?.disabled).toBe(true)

      await act(async () => {
        root.unmount()
      })
    } finally {
      host.remove()
    }
  })

  test('renders downloaded state and locks restart button against double-click', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    let installCalls = 0
    let resolveInstall: ((ok: boolean) => void) | null = null
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(
          <AppUpdateScreen
            state={{ status: 'downloaded', version: '0.40.17' }}
            onInstall={() => {
              installCalls += 1
              return new Promise<boolean>((resolve) => {
                resolveInstall = resolve
              })
            }}
            onRetry={() => {}}
            onDismiss={() => {}}
          />
        )
      })

      expect(host.textContent).toContain('Mise à jour 0.40.17 prête')
      const button = host.querySelector('button')
      expect(button?.textContent).toBe('Redémarrer')

      await act(async () => {
        button?.click()
      })
      expect(installCalls).toBe(1)
      expect(button?.disabled).toBe(true)
      expect(button?.textContent).toContain('Redémarrage…')

      // Second click while restarting does nothing.
      await act(async () => {
        button?.click()
      })
      expect(installCalls).toBe(1)

      // If install fails, button unlocks cleanly.
      await act(async () => {
        resolveInstall?.(false)
      })
      expect(button?.disabled).toBe(false)
      expect(button?.textContent).toBe('Redémarrer')

      await act(async () => {
        root.unmount()
      })
    } finally {
      host.remove()
    }
  })

  test('renders error state with retry and dismiss actions', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    let retried = false
    let dismissed = false
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(
          <AppUpdateScreen
            state={{ status: 'error' }}
            onInstall={async () => true}
            onRetry={() => {
              retried = true
            }}
            onDismiss={() => {
              dismissed = true
            }}
          />
        )
      })

      expect(host.textContent).toContain('Échec de la mise à jour')
      const buttons = Array.from(host.querySelectorAll('button'))
      const dismissButton = buttons.find((b) => b.textContent?.trim() === 'Plus tard')
      const retryButton = buttons.find((b) => b.textContent?.trim() === 'Réessayer')

      await act(async () => {
        dismissButton?.click()
        retryButton?.click()
      })

      expect(dismissed).toBe(true)
      expect(retried).toBe(true)

      await act(async () => {
        root.unmount()
      })
    } finally {
      host.remove()
    }
  })
})

describe('useAppUpdateState', () => {
  test('ignores a stale initial snapshot if a push event arrived first', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    let resolveInitial: ((state: AppUpdateState) => void) | null = null
    let pushListener: ((state: AppUpdateState) => void) | null = null
    const previousApi = window.api
    window.api = {
      ...previousApi,
      getAppUpdateState: () =>
        new Promise<AppUpdateState>((resolve) => {
          resolveInitial = resolve
        }),
      onAppUpdateState: (cb) => {
        pushListener = cb
        return () => {
          pushListener = null
        }
      }
    } as Window['api']

    function Probe() {
      const state = useAppUpdateState()
      return <output>{JSON.stringify(state)}</output>
    }

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<Probe />)
      })

      await act(async () => {
        pushListener?.({ status: 'downloaded', version: '0.40.17' })
      })
      expect(host.textContent).toBe(JSON.stringify({ status: 'downloaded', version: '0.40.17' }))

      await act(async () => {
        resolveInitial?.({ status: 'downloading' })
      })
      expect(host.textContent).toBe(JSON.stringify({ status: 'downloaded', version: '0.40.17' }))

      await act(async () => {
        root.unmount()
      })
    } finally {
      window.api = previousApi
      host.remove()
    }
  })
})
