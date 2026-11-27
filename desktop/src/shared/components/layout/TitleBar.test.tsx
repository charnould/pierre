import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import type { Tab } from '@/shared/lib/tab-registry'
import type { UserPrincipal } from '@/shared/types/users'

setupDesktopTestDom()

const user: UserPrincipal = {
  email: 'a@b.c',
  isAdministrator: false,
  moduleIds: [],
  chatbotIds: [],
  preferredName: null
}

async function renderTitleBar(options: {
  user: UserPrincipal | null
  activeTab?: Tab
  onTabChange?: (tab: Tab) => void
  chatOpen?: boolean
  onChatToggle?: () => void
}) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { ChatWindowTrigger } = await import('@/features/chat/components/ChatWindowTrigger')
  const { TitleBar } = await import('./TitleBar')

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const onTabChange = options.onTabChange ?? (() => {})
  await act(async () => {
    root.render(
      <TooltipProvider>
        <TitleBar
          activeTab={options.activeTab ?? 'home'}
          user={options.user}
          onTabChange={onTabChange}
          notifications={<button type="button" aria-label="Notifications" />}
          tasks={<button type="button" aria-label="Tâches" />}
          chat={
            <ChatWindowTrigger
              open={options.chatOpen ?? false}
              onToggle={options.onChatToggle ?? (() => {})}
            />
          }
        />
      </TooltipProvider>
    )
  })

  return {
    act,
    host,
    async unmount() {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  }
}

describe('TitleBar', () => {
  test('shows no app controls when logged out', async () => {
    const view = await renderTitleBar({ user: null })
    expect(view.host.querySelectorAll('button')).toHaveLength(0)
    await view.unmount()
  })

  test('shows home, notifications and settings when logged in', async () => {
    const view = await renderTitleBar({ user })
    const labels = [...view.host.querySelectorAll('button')].map((button) =>
      button.getAttribute('aria-label')
    )
    expect(labels).toEqual([
      'Accueil',
      'Tâches',
      'Notifications',
      'Discussion rapide',
      'Paramètres',
      'Manuel'
    ])
    const header = view.host.querySelector('header[data-pierre-titlebar]')
    expect(header?.className).not.toContain('border-b')
    expect(header?.className).not.toContain('border-border')
    const home = view.host.querySelector('[aria-label="Accueil"]')
    expect(home?.getAttribute('aria-current')).toBe('page')
    expect(home?.className).toContain('aria-[current=page]:bg-muted')
    await view.unmount()
  })

  test('shows administration for administrators', async () => {
    const view = await renderTitleBar({
      user: { ...user, isAdministrator: true }
    })
    const labels = [...view.host.querySelectorAll('button')].map((button) =>
      button.getAttribute('aria-label')
    )
    expect(labels).toEqual([
      'Accueil',
      'Tâches',
      'Notifications',
      'Discussion rapide',
      'Paramètres',
      'Administration',
      'Manuel'
    ])
    await view.unmount()
  })

  test('navigates home from the Accueil control', async () => {
    const tabs: Tab[] = []
    const view = await renderTitleBar({
      user,
      activeTab: 'settings',
      onTabChange: (tab) => tabs.push(tab)
    })
    const home = view.host.querySelector<HTMLButtonElement>('[aria-label="Accueil"]')
    await view.act(async () => home?.click())
    expect(tabs).toEqual(['home'])
    await view.unmount()
  })

  test('toggles the persistent chat window', async () => {
    let toggles = 0
    const view = await renderTitleBar({
      user,
      chatOpen: true,
      onChatToggle: () => {
        toggles += 1
      }
    })
    const chat = view.host.querySelector<HTMLButtonElement>('[aria-label="Discussion rapide"]')
    expect(chat?.getAttribute('aria-expanded')).toBe('true')
    await view.act(async () => chat?.click())
    expect(toggles).toBe(1)
    await view.unmount()
  })

  test('opens the user manual in the default browser', async () => {
    const opened: string[] = []
    const previous = window.api
    window.api = {
      openExternal: async (url: string) => {
        opened.push(url)
        return true
      }
    } as unknown as typeof window.api
    const view = await renderTitleBar({ user })
    const manual = view.host.querySelector<HTMLButtonElement>('[aria-label="Manuel"]')
    await view.act(async () => manual?.click())
    expect(opened).toEqual([
      'https://github.com/charnould/pierre/tree/master/docs/src/05-user-manual'
    ])
    window.api = previous
    await view.unmount()
  })
})
