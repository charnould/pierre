import { expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import { Toaster } from './toast'

setupDesktopTestDom()

test('keeps notifications above dialog and drawer layers through the public toaster', async () => {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)

  await act(async () => root.render(<Toaster />))
  expect(document.querySelector('[data-slot="toast-viewport"]')?.className).toContain('z-[100]')
  await act(async () => root.unmount())
  host.remove()
})
