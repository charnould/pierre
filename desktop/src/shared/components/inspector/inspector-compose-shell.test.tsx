import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'
import { MessageSquare } from 'lucide-react'

setupDesktopTestDom()

describe('InspectorComposeShell', () => {
  test('associe le titre au groupe et n’empile pas de Card', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { InspectorComposeShell } = await import('./inspector-compose-shell')

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <InspectorComposeShell icon={MessageSquare} title="Laisser une note">
          <textarea aria-label="Note" />
        </InspectorComposeShell>
      )
    })

    const shell = host.querySelector('[data-inspector-compose-shell]')
    const title = host.querySelector('p')
    expect(shell).not.toBeNull()
    expect(title?.textContent).toBe('Laisser une note')
    expect(shell?.getAttribute('aria-labelledby')).toBe(title?.id)
    expect(host.querySelectorAll('[data-slot="card"]').length).toBe(0)
    expect(shell?.className).toContain('border-border/60')
    expect(shell?.className).toContain('rounded-md')

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
})
