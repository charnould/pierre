import { afterAll, beforeAll } from 'bun:test'

import { Window } from 'happy-dom'

import { serverApi } from '@/shared/api'

type ServerApi = typeof serverApi

const DOM_GLOBAL_KEYS = [
  'document',
  'navigator',
  'HTMLElement',
  'SVGElement',
  'HTMLInputElement',
  'HTMLButtonElement',
  'HTMLTextAreaElement',
  'HTMLCanvasElement',
  'HTMLImageElement',
  'HTMLDivElement',
  'HTMLBRElement',
  'Image',
  'Element',
  'Node',
  'Text',
  'DocumentFragment',
  'NodeFilter',
  'Range',
  'Event',
  'UIEvent',
  'InputEvent',
  'MouseEvent',
  'KeyboardEvent',
  'PointerEvent',
  'FocusEvent',
  'CustomEvent',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'DOMParser',
  'DOMRect',
  'localStorage',
  'sessionStorage'
] as const

const BOUND_WINDOW_METHODS = [
  'getComputedStyle',
  'matchMedia',
  'requestAnimationFrame',
  'cancelAnimationFrame'
] as const

export function createDomWindow(url = 'http://localhost/', html?: string): Window {
  const win = new Window({ url })
  // happy-dom implements `nodeName` on each subclass and leaves `Node.prototype.nodeName`
  // returning `""`; DOMPurify 3.5+ reads the `Node.prototype` getter directly.
  const elTagNameDesc = Object.getOwnPropertyDescriptor(win.Element.prototype, 'tagName')
  if (elTagNameDesc?.get) {
    Object.defineProperty(win.Node.prototype, 'nodeName', {
      configurable: true,
      get(this: Node) {
        switch (this.nodeType) {
          case 1:
            return elTagNameDesc.get!.call(this)
          case 2:
            return (this as unknown as Attr).name
          case 3:
            return '#text'
          case 4:
            return '#cdata-section'
          case 7:
            return (this as unknown as ProcessingInstruction).target
          case 8:
            return '#comment'
          case 9:
            return '#document'
          case 10:
            return (this as unknown as DocumentType).name
          case 11:
            return '#document-fragment'
          default:
            return ''
        }
      }
    })
  }
  if (html !== undefined) {
    win.document.open()
    win.document.write(html)
    win.document.close()
  }
  return win
}

export function applyWindowGlobals(
  win: Window,
  assign: (key: string, value: unknown) => void = (key, value) => {
    ;(globalThis as Record<string, unknown>)[key] = value
  }
): void {
  const record = win as unknown as Record<string, unknown>
  assign('window', win)
  for (const key of DOM_GLOBAL_KEYS) {
    if (record[key] !== undefined) assign(key, record[key])
  }
  for (const method of BOUND_WINDOW_METHODS) {
    const fn = record[method]
    if (typeof fn === 'function') assign(method, fn.bind(win))
  }
  assign('IS_REACT_ACT_ENVIRONMENT', true)
}

/**
 * Installs a happy-dom global environment when absent and restores globals on cleanup.
 * Safe to call in `beforeAll`/`afterAll` without polluting suites expecting `document` absent.
 */
export function installDesktopTestDom(
  html = '<!DOCTYPE html><html><body></body></html>'
): () => void {
  const g = globalThis as Record<string, unknown>
  const existingWindow = g['window'] as
    { setTimeout?: unknown; addEventListener?: unknown } | undefined
  const hasWorkingDom =
    typeof g['document'] !== 'undefined' &&
    typeof existingWindow?.setTimeout === 'function' &&
    typeof existingWindow?.addEventListener === 'function' &&
    typeof g['Element'] === 'function'
  const prevAct = g['IS_REACT_ACT_ENVIRONMENT']
  const saved: Array<[string, unknown, boolean]> = []
  let createdWin: Window | undefined

  if (!hasWorkingDom) {
    createdWin = createDomWindow('http://localhost/', html)
    applyWindowGlobals(createdWin, (key, value) => {
      saved.push([key, g[key], key in g])
      Object.defineProperty(g, key, {
        value,
        configurable: true,
        writable: true
      })
    })
  } else {
    g['IS_REACT_ACT_ENVIRONMENT'] = true
  }

  return () => {
    if (prevAct === undefined) delete g['IS_REACT_ACT_ENVIRONMENT']
    else g['IS_REACT_ACT_ENVIRONMENT'] = prevAct
    for (const [key, value, existed] of saved) {
      if (existed)
        Object.defineProperty(g, key, {
          value,
          configurable: true,
          writable: true
        })
      else delete g[key]
    }
    createdWin?.close()
  }
}

/**
 * Registers `beforeAll`/`afterAll` hooks ensuring a DOM environment for the suite.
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
