import { afterAll, afterEach } from 'bun:test'

import { applyWindowGlobals, createDomWindow } from './dom-harness'

/**
 * One happy-dom Window for the worker. React 19’s selection plugin reads the free
 * identifier `window`; suites that `delete globalThis.window` after unmount
 * leave a pending `selectionchange` that then throws `ReferenceError: window is not defined`.
 */
const win = createDomWindow('https://pierre.test')

applyWindowGlobals(win)
afterEach(() => applyWindowGlobals(win))
afterAll(() => {
  applyWindowGlobals(win)
  win.document.body.replaceChildren()
})
