import { afterAll, beforeAll } from 'bun:test'

import { JSDOM } from 'jsdom'

import { serverApi } from '@/shared/api'

type ServerApi = typeof serverApi

function makeStubObserver() {
  return class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
    root = null
    rootMargin = ''
    scrollMargin = ''
    thresholds = []
  }
}

/**
 * Installs a minimal JSDOM global environment when absent and restores globals on cleanup.
 * Safe to call in `beforeAll`/`afterAll` without polluting suites expecting `document` absent.
 */
export function installDesktopTestDom(
  html = '<!DOCTYPE html><html><body></body></html>'
): () => void {
  const g = globalThis as Record<string, unknown>
  const existingWindow = g.window as
    { setTimeout?: unknown; addEventListener?: unknown } | undefined
  const hasWorkingDom =
    typeof g.document !== 'undefined' &&
    typeof existingWindow?.setTimeout === 'function' &&
    typeof existingWindow?.addEventListener === 'function' &&
    typeof g.Element === 'function'
  const prevAct = g.IS_REACT_ACT_ENVIRONMENT
  const saved: Array<[string, unknown, boolean]> = []
  const setGlobal = (key: string, value: unknown) => {
    saved.push([key, g[key], key in g])
    Object.defineProperty(g, key, { value, configurable: true, writable: true })
  }

  if (!hasWorkingDom) {
    const dom = new JSDOM(html, { url: 'http://localhost/' })
    dom.window.scrollTo = () => {}
    const raf = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0)
    const caf = (id: number) => clearTimeout(id)
    const entries: Array<[string, unknown]> = [
      ['window', dom.window],
      ['document', dom.window.document],
      ['navigator', dom.window.navigator],
      ['HTMLElement', dom.window.HTMLElement],
      ['HTMLInputElement', dom.window.HTMLInputElement],
      ['HTMLButtonElement', dom.window.HTMLButtonElement],
      ['HTMLTextAreaElement', dom.window.HTMLTextAreaElement],
      ['HTMLCanvasElement', dom.window.HTMLCanvasElement],
      ['HTMLImageElement', dom.window.HTMLImageElement],
      ['HTMLDivElement', dom.window.HTMLDivElement],
      ['Element', dom.window.Element],
      ['Node', dom.window.Node],
      ['Text', dom.window.Text],
      ['Event', dom.window.Event],
      ['InputEvent', dom.window.InputEvent],
      ['CustomEvent', dom.window.CustomEvent],
      ['KeyboardEvent', dom.window.KeyboardEvent],
      ['MouseEvent', dom.window.MouseEvent],
      ['PointerEvent', dom.window.PointerEvent],
      ['FocusEvent', dom.window.FocusEvent],
      ['MutationObserver', dom.window.MutationObserver],
      ['DOMParser', dom.window.DOMParser],
      ['NodeFilter', dom.window.NodeFilter],
      ['localStorage', dom.window.localStorage],
      ['sessionStorage', dom.window.sessionStorage],
      ['getComputedStyle', dom.window.getComputedStyle.bind(dom.window)],
      ['requestAnimationFrame', raf],
      ['cancelAnimationFrame', caf]
    ]
    for (const [key, value] of entries) {
      if (value !== undefined) setGlobal(key, value)
    }
  }
  if (typeof g.ResizeObserver !== 'function') setGlobal('ResizeObserver', makeStubObserver())
  if (typeof g.IntersectionObserver !== 'function') {
    setGlobal('IntersectionObserver', makeStubObserver())
  }
  const win = g.window as Record<string, unknown> | undefined
  if (win) {
    if (typeof win.requestAnimationFrame !== 'function') {
      win.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0)
    }
    if (typeof win.cancelAnimationFrame !== 'function') {
      win.cancelAnimationFrame = (id: number) => clearTimeout(id)
    }
    if (typeof win.matchMedia !== 'function') {
      win.matchMedia = (query: string) => ({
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
    }
  }
  g.IS_REACT_ACT_ENVIRONMENT = true

  return () => {
    if (prevAct === undefined) delete g.IS_REACT_ACT_ENVIRONMENT
    else g.IS_REACT_ACT_ENVIRONMENT = prevAct
    for (const [key, value, existed] of saved) {
      if (existed) Object.defineProperty(g, key, { value, configurable: true, writable: true })
      else delete g[key]
    }
  }
}

/**
 * Registers `beforeAll`/`afterAll` hooks ensuring a JSDOM environment for the suite.
 */
export function setupDesktopTestDom(html?: string): void {
  let restore: (() => void) | undefined
  beforeAll(() => {
    restore = installDesktopTestDom(html)
  })
  afterAll(() => {
    restore?.()
    restore = undefined
  })
}

/**
 * Temporarily overrides methods on `serverApi` for a test and restores originals on cleanup.
 */
export function mockServerApi(overrides: Partial<ServerApi>): () => void {
  const originals = new Map<keyof ServerApi, ServerApi[keyof ServerApi]>()
  const target = serverApi as Record<keyof ServerApi, ServerApi[keyof ServerApi]>
  for (const key of Object.keys(overrides) as Array<keyof ServerApi>) {
    const fn = overrides[key]
    if (fn === undefined) continue
    originals.set(key, target[key])
    target[key] = fn
  }
  return () => {
    for (const [key, orig] of originals) {
      target[key] = orig
    }
  }
}
