import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

setupDesktopTestDom()

describe('ActivityRailProvider', () => {
  test('keeps the Inspector target when the bell is closed', async () => {
    const { act, useEffect } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const {
      ActivityRailProvider,
      useActivityRailActions,
      useActivityRailContextTarget,
      useActivityRailPanel
    } = await import('./ActivityRailContext')

    let latest = ''
    function Probe() {
      const { openContextTarget, setOpen } = useActivityRailActions()
      const { contextTarget } = useActivityRailContextTarget()
      const { open } = useActivityRailPanel()
      useEffect(() => {
        latest = `${open}:${contextTarget?.view ?? 'none'}`
      })
      useEffect(() => {
        openContextTarget({ view: 'repayment', tenantId: 'LOC-1' })
        setOpen(false)
      }, [openContextTarget, setOpen])
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ActivityRailProvider>
          <Probe />
        </ActivityRailProvider>
      )
    })
    expect(latest).toBe('false:repayment')
    await act(async () => root.unmount())
    container.remove()
  })

  test('openRail sets the tab and opens the bell without an Inspector target', async () => {
    const { act, useEffect } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const {
      ActivityRailProvider,
      useActivityRailActions,
      useActivityRailContextTarget,
      useActivityRailPanel
    } = await import('./ActivityRailContext')

    let latest = ''
    function Probe() {
      const { openRail } = useActivityRailActions()
      const { contextTarget } = useActivityRailContextTarget()
      const { open, railTab } = useActivityRailPanel()
      useEffect(() => {
        latest = `${open}:${railTab}:${contextTarget?.view ?? 'none'}`
      })
      return (
        <button type="button" onClick={() => openRail('activities')}>
          open
        </button>
      )
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ActivityRailProvider>
          <Probe />
        </ActivityRailProvider>
      )
    })
    expect(latest).toBe('false:notifications:none')
    await act(async () => {
      container.querySelector('button')?.click()
    })
    expect(latest).toBe('true:activities:none')
    await act(async () => root.unmount())
    container.remove()
  })

  test('openTasksRail opens the tasks drawer and closes the bell', async () => {
    const { act, useEffect } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const {
      ActivityRailProvider,
      useActivityRailActions,
      useActivityRailContextTarget,
      useActivityRailPanel
    } = await import('./ActivityRailContext')

    let latest = ''
    function Probe() {
      const { openRail, openTasksRail } = useActivityRailActions()
      const { contextTarget } = useActivityRailContextTarget()
      const { open, tasksOpen, tasksTab } = useActivityRailPanel()
      useEffect(() => {
        latest = `${open}:${tasksOpen}:${tasksTab}:${contextTarget?.view ?? 'none'}`
      })
      return (
        <>
          <button type="button" data-open-bell="" onClick={() => openRail('notifications')}>
            bell
          </button>
          <button type="button" data-open-tasks="" onClick={() => openTasksRail('delegated')}>
            tasks
          </button>
        </>
      )
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ActivityRailProvider>
          <Probe />
        </ActivityRailProvider>
      )
    })
    expect(latest).toBe('false:false:mine:none')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-open-bell]')?.click()
    })
    expect(latest).toBe('true:false:mine:none')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-open-tasks]')?.click()
    })
    expect(latest).toBe('false:true:delegated:none')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-open-bell]')?.click()
    })
    expect(latest).toBe('true:false:delegated:none')
    await act(async () => root.unmount())
    container.remove()
  })

  test('isolates panel, contextTarget, and actions subscribers from unrelated updates', async () => {
    const { act, memo } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const {
      ActivityRailProvider,
      useActivityRailActions,
      useActivityRailContextTarget,
      useActivityRailPanel
    } = await import('./ActivityRailContext')

    const renders = { actions: 0, target: 0, panel: 0 }

    const ActionsOnly = memo(function ActionsOnly() {
      renders.actions += 1
      const { openRail, openContextTarget } = useActivityRailActions()
      return (
        <>
          <button type="button" data-rail="" onClick={() => openRail('notifications')}>
            rail
          </button>
          <button
            type="button"
            data-target=""
            onClick={() => openContextTarget({ view: 'repayment', tenantId: 'LOC-1' })}
          >
            target
          </button>
        </>
      )
    })

    const TargetOnly = memo(function TargetOnly() {
      renders.target += 1
      useActivityRailContextTarget()
      return null
    })

    const PanelOnly = memo(function PanelOnly() {
      renders.panel += 1
      useActivityRailPanel()
      return null
    })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <ActivityRailProvider>
          <ActionsOnly />
          <TargetOnly />
          <PanelOnly />
        </ActivityRailProvider>
      )
    })
    expect(renders).toEqual({ actions: 1, target: 1, panel: 1 })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-rail]')?.click()
    })
    expect(renders).toEqual({ actions: 1, target: 1, panel: 2 })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-target]')?.click()
    })
    expect(renders).toEqual({ actions: 1, target: 2, panel: 2 })

    await act(async () => root.unmount())
    container.remove()
  })
})
