import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import type { TasksRailTab } from '@/features/activity/lib/ActivityRailContext'

setupDesktopTestDom()

async function renderTrigger() {
  const { act, useEffect } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { ActivityRailProvider, useActivityRailPanel } =
    await import('@/features/activity/lib/ActivityRailContext')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { ActivityTasksTrigger } =
    await import('@/features/activity/components/ActivityTasksTrigger')

  const rail: { tasksOpen: boolean; tasksTab: TasksRailTab } = {
    tasksOpen: false,
    tasksTab: 'mine'
  }
  function Probe() {
    const { tasksOpen, tasksTab } = useActivityRailPanel()
    useEffect(() => {
      rail.tasksOpen = tasksOpen
      rail.tasksTab = tasksTab
    })
    return null
  }

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <ActivityRailProvider>
          <Probe />
          <ActivityTasksTrigger />
        </ActivityRailProvider>
      </TooltipProvider>
    )
  })

  return {
    act,
    host,
    rail,
    async unmount() {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  }
}

describe('ActivityTasksTrigger', () => {
  test('opens the tasks rail on mine and toggles it shut', async () => {
    const trigger = await renderTrigger()
    const button = trigger.host.querySelector<HTMLButtonElement>('button')

    expect(button?.getAttribute('aria-label')).toBe('Tâches')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
    expect(trigger.rail.tasksOpen).toBe(false)
    await trigger.act(async () => button?.click())
    expect(trigger.rail.tasksOpen).toBe(true)
    expect(trigger.rail.tasksTab).toBe('mine')
    expect(button?.getAttribute('aria-pressed')).toBe('true')
    expect(button?.className).toContain('aria-pressed:bg-muted')
    await trigger.act(async () => button?.click())
    expect(trigger.rail.tasksOpen).toBe(false)
    expect(button?.getAttribute('aria-pressed')).toBe('false')

    await trigger.unmount()
  })
})
