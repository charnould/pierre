import { afterEach, describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'
import { createElement } from 'react'

import {
  consumeSetupRequest,
  requestSetup,
  setSetupAdministrator,
  useSetupAdministrator,
  useSetupRequest
} from './open-setup'

setupDesktopTestDom()

afterEach(() => {
  consumeSetupRequest()
  setSetupAdministrator(false)
  document.body.replaceChildren()
})

describe('open-setup store', () => {
  test('requestSetup and consumeSetupRequest notify subscribers so Retour clears the active target', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    const seen: Array<string | null> = []
    function Probe() {
      const target = useSetupRequest()
      seen.push(target)
      return createElement('div', { 'data-target': target ?? 'none' })
    }

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(createElement(Probe))
    })
    expect(host.querySelector('[data-target]')?.getAttribute('data-target')).toBe('none')

    await act(async () => {
      requestSetup('knowledge')
    })
    expect(host.querySelector('[data-target]')?.getAttribute('data-target')).toBe('knowledge')

    await act(async () => {
      expect(consumeSetupRequest()).toBe('knowledge')
    })
    expect(host.querySelector('[data-target]')?.getAttribute('data-target')).toBe('none')
    expect(seen).toEqual([null, 'knowledge', null])

    // Calling consumeSetupRequest when empty is a no-op and does not re-render.
    await act(async () => {
      expect(consumeSetupRequest()).toBeNull()
    })
    expect(seen).toEqual([null, 'knowledge', null])

    await act(async () => root.unmount())
  })

  test('setSetupAdministrator updates subscribers only when the value changes', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    const seen: boolean[] = []
    function Probe() {
      const admin = useSetupAdministrator()
      seen.push(admin)
      return createElement('div', { 'data-admin': String(admin) })
    }

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(createElement(Probe))
    })
    await act(async () => {
      setSetupAdministrator(true)
    })
    await act(async () => {
      setSetupAdministrator(true)
    })
    await act(async () => {
      setSetupAdministrator(false)
    })

    expect(seen).toEqual([false, true, false])

    await act(async () => root.unmount())
  })
})
