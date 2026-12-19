import { afterEach, describe, expect, mock, test } from 'bun:test'

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { mockServerApi } from '../../../../test/dom-harness'
import { clearIntakeLogoCache, useIntakeLogo } from './use-intake-logo'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function Harness({
  url,
  intakeId,
  version,
  enabled = true
}: {
  url?: string
  intakeId?: string
  version?: string | null
  enabled?: boolean
}) {
  const src = useIntakeLogo(url, intakeId, version, enabled)
  return <div data-logo={src ?? ''} />
}

let container: HTMLDivElement | null = null
let root: Root | null = null
let restoreApi: (() => void) | undefined

function mount(element: React.ReactNode) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(element)
  })
  return container
}

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount()
    })
    root = null
  }
  container?.remove()
  container = null
  clearIntakeLogoCache()
  restoreApi?.()
  restoreApi = undefined
})

describe('useIntakeLogo', () => {
  test('deduplicates concurrent loads, caches by version, and ignores stale responses after clearIntakeLogoCache', async () => {
    const first = deferred<ArrayBuffer | null>()
    const second = deferred<ArrayBuffer | null>()
    let calls = 0
    const getIntakeLogo = mock(() => {
      calls += 1
      return calls === 1 ? first.promise : second.promise
    })
    restoreApi = mockServerApi({ getIntakeLogo })

    const host = mount(
      <>
        <Harness url="https://pierre.test" intakeId="intake-1" version="v1" />
        <Harness url="https://pierre.test" intakeId="intake-1" version="v1" />
      </>
    )
    expect(getIntakeLogo).toHaveBeenCalledTimes(1)

    // Simulate logout before the in-flight request settles: it must not repopulate the cache.
    clearIntakeLogoCache()
    await act(async () => {
      first.resolve(new Uint8Array([1, 2, 3]).buffer)
      await first.promise
    })
    expect(host.querySelector('[data-logo]')?.getAttribute('data-logo')).toBe('')

    // Next mount after re-login fetches fresh data and caches it.
    act(() => {
      root!.render(<Harness url="https://pierre.test" intakeId="intake-1" version="v2" />)
    })
    expect(getIntakeLogo).toHaveBeenCalledTimes(2)

    await act(async () => {
      second.resolve(new Uint8Array([4, 5, 6]).buffer)
      await second.promise
    })
    const expected = 'data:image/png;base64,BAUG'
    expect(host.querySelector('[data-logo]')?.getAttribute('data-logo')).toBe(expected)

    // Subsequent mount with same version hits the cache synchronously without another IPC call.
    act(() => {
      root!.render(
        <>
          <Harness url="https://pierre.test" intakeId="intake-1" version="v2" />
          <Harness url="https://pierre.test" intakeId="intake-1" version="v2" />
        </>
      )
    })
    expect(getIntakeLogo).toHaveBeenCalledTimes(2)
  })
})
