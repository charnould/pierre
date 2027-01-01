import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'

import { installDesktopTestDom } from '@test/dom-harness'

let realUiSettingsContext: Record<string, unknown>
let restoreDom: (() => void) | undefined

beforeAll(async () => {
  realUiSettingsContext = {
    ...(await import('@/contexts/ui-settings-context'))
  }
  await mock.module('@/contexts/ui-settings-context', () => ({
    ...realUiSettingsContext,
    useResolvedUiSettings: () => ({ mascot: { badgeColor: '#ff6a45' } })
  }))
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await mock.module('@/contexts/ui-settings-context', () => realUiSettingsContext)
  restoreDom?.()
})

async function renderTrigger(unreadCount: number) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { ActivityRailProvider } = await import('@/features/activity/lib/activity-rail-context')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { ActivityNotificationsTrigger } =
    await import('@/features/activity/components/activity-notifications-trigger')

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  function view(count: number) {
    return (
      <TooltipProvider>
        <ActivityRailProvider>
          <ActivityNotificationsTrigger unreadCount={count} />
        </ActivityRailProvider>
      </TooltipProvider>
    )
  }
  await act(async () => {
    root.render(view(unreadCount))
  })

  return {
    act,
    host,
    async rerender(count: number) {
      await act(async () => {
        root.render(view(count))
      })
    },
    async unmount() {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  }
}

describe('ActivityNotificationsTrigger', () => {
  test('bursts only when unread increases and cancels before retriggering', async () => {
    const originalAnimate: typeof HTMLElement.prototype.animate = Reflect.get(
      HTMLElement.prototype,
      'animate'
    )
    const cancel = mock(() => {})
    const animate = mock(
      (_keyframes: Keyframe[], _options?: number | KeyframeAnimationOptions) =>
        ({ cancel }) as unknown as Animation
    )
    HTMLElement.prototype.animate = animate

    try {
      const trigger = await renderTrigger(0)
      expect(animate).not.toHaveBeenCalled()

      await trigger.rerender(1)
      expect(animate).toHaveBeenCalledTimes(1)
      expect(animate.mock.calls[0]?.[1]).toEqual({
        duration: 300,
        easing: 'cubic-bezier(0.77, 0, 0.175, 1)'
      })

      await trigger.rerender(2)
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(animate).toHaveBeenCalledTimes(2)

      await trigger.rerender(1)
      expect(animate).toHaveBeenCalledTimes(2)

      await trigger.act(async () =>
        trigger.host.querySelector<HTMLButtonElement>('button')?.click()
      )
      expect(animate).toHaveBeenCalledTimes(2)
      await trigger.unmount()
    } finally {
      HTMLElement.prototype.animate = originalAnimate
    }
  })

  test('does not burst when reduced motion is requested', async () => {
    const originalAnimate: typeof HTMLElement.prototype.animate = Reflect.get(
      HTMLElement.prototype,
      'animate'
    )
    const originalMatchMedia: typeof window.matchMedia = Reflect.get(window, 'matchMedia')
    const animate = mock(() => ({ cancel() {} }) as unknown as Animation)
    HTMLElement.prototype.animate = animate
    window.matchMedia = (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false
      }
    })

    try {
      const trigger = await renderTrigger(0)
      await trigger.rerender(1)
      expect(animate).not.toHaveBeenCalled()
      await trigger.unmount()
    } finally {
      HTMLElement.prototype.animate = originalAnimate
      window.matchMedia = originalMatchMedia
    }
  })

  test('toggles the notification center from the bell', async () => {
    const trigger = await renderTrigger(0)
    const button = trigger.host.querySelector<HTMLButtonElement>('button')

    expect(button?.getAttribute('aria-pressed')).toBe('false')
    await trigger.act(async () => button?.click())
    expect(button?.getAttribute('aria-pressed')).toBe('true')
    expect(button?.className).toContain('aria-pressed:bg-muted')
    await trigger.act(async () => button?.click())
    expect(button?.getAttribute('aria-pressed')).toBe('false')

    await trigger.unmount()
  })

  test('never fills the bell, unread or not', async () => {
    const unread = await renderTrigger(2)
    const unreadClass =
      unread.host.querySelector('svg')?.className.baseVal ??
      unread.host.querySelector('svg')?.getAttribute('class') ??
      ''
    expect(unreadClass).not.toContain('fill-unread')
    const unreadDot = unread.host.querySelector('[data-unread-dot]')
    expect(unread.host.querySelector('[data-slot="badge"]')).toBeNull()
    expect(unreadDot).not.toBeNull()
    expect((unreadDot as HTMLElement | null)?.style.getPropertyValue('--mascot-badge')).toBe(
      '#ff6a45'
    )
    expect(unread.host.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Notifications, 2 non-lues'
    )
    await unread.unmount()

    const read = await renderTrigger(0)
    const readClass =
      read.host.querySelector('svg')?.className.baseVal ??
      read.host.querySelector('svg')?.getAttribute('class') ??
      ''
    expect(readClass).not.toContain('fill-unread')
    expect(read.host.querySelector('[data-slot="badge"]')).toBeNull()
    expect(read.host.querySelector('[data-unread-dot]')).toBeNull()
    expect(read.host.querySelector('button')?.getAttribute('aria-label')).toBe('Notifications')
    await read.unmount()
  })
})
