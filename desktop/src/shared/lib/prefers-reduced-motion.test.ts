import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import {
  prefersReducedMotion,
  scrollBehavior,
  usePrefersReducedMotion
} from './prefers-reduced-motion'

setupDesktopTestDom()

describe('prefers-reduced-motion', () => {
  test('uses instant scroll when the user prefers reduced motion', () => {
    const original: typeof window.matchMedia = Reflect.get(window, 'matchMedia')
    window.matchMedia = (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false
      }
    })

    try {
      expect(prefersReducedMotion()).toBe(true)
      expect(scrollBehavior()).toBe('auto')
    } finally {
      window.matchMedia = original
    }
  })

  test('keeps smooth scroll when motion is allowed', () => {
    const original: typeof window.matchMedia = Reflect.get(window, 'matchMedia')
    window.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false
      }
    })

    try {
      expect(prefersReducedMotion()).toBe(false)
      expect(scrollBehavior()).toBe('smooth')
    } finally {
      window.matchMedia = original
    }
  })

  test('reacts when the media preference changes', async () => {
    const original: typeof window.matchMedia = Reflect.get(window, 'matchMedia')
    const listeners = new Set<() => void>()
    let matches = false
    window.matchMedia = ((query: string) => ({
      get matches() {
        return matches
      },
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener(_type: string, listener: () => void) {
        listeners.add(listener)
      },
      removeEventListener(_type: string, listener: () => void) {
        listeners.delete(listener)
      },
      dispatchEvent() {
        return false
      }
    })) as unknown as typeof window.matchMedia

    const { act, createElement } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    function Probe() {
      const reduceMotion = usePrefersReducedMotion()
      return createElement('span', { 'data-reduce-motion': reduceMotion })
    }

    try {
      await act(async () => root.render(createElement(Probe)))
      expect(host.querySelector('span')?.dataset.reduceMotion).toBe('false')

      matches = true
      await act(async () => {
        for (const listener of listeners) listener()
      })
      expect(host.querySelector('span')?.dataset.reduceMotion).toBe('true')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      window.matchMedia = original
    }
  })
})
