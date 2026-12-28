import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'
import { useState } from 'react'

import { AgentIdentityProvider } from '@/contexts/agent-identity-context'
import { mascotBodyPath } from '@/mascot/profiles'
import { MentionText } from '@/shared/components/inspector/mention-text'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { clearOrgUsersCache } from '@/shared/lib/org-users-cache'

setupDesktopTestDom()
beforeAll(() => {
  if (!globalThis.HTMLElement.prototype.scrollIntoView) {
    globalThis.HTMLElement.prototype.scrollIntoView = () => {}
  }
})

afterEach(() => {
  clearOrgUsersCache()
  document.body.replaceChildren()
})

function Harness() {
  const [value, setValue] = useState('')
  return (
    <AgentIdentityProvider name="Pierre">
      <MentionTextarea
        value={value}
        onChange={setValue}
        aria-label="Note"
        url="https://pierre.test"
      />
    </AgentIdentityProvider>
  )
}

async function typeMention(
  act: (callback: () => void | Promise<void>) => Promise<void>,
  textarea: HTMLTextAreaElement,
  value: string
) {
  await act(async () => {
    const native = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
    native?.set?.call(textarea, value)
    textarea.setSelectionRange(value.length, value.length)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0))
  })
}

describe('MentionTextarea', () => {
  test('selects the configured agent with the keyboard', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => root.render(<Harness />))
    const textarea = host.querySelector('textarea')!
    await typeMention(act, textarea, '@pi')

    const option = document.querySelector('[role="option"]')
    expect(option?.textContent).toContain('Pierre')
    expect(option?.querySelector('svg')).toBeTruthy()

    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(textarea.value).toBe('@pierre ')

    await act(async () => root.unmount())
  })

  test('selects the configured agent with the mouse', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => root.render(<Harness />))
    const textarea = host.querySelector('textarea')!
    await typeMention(act, textarea, '@pier')

    const option = document.querySelector<HTMLElement>('[role="option"]')
    expect(option).toBeTruthy()
    await act(async () => option?.click())
    expect(textarea.value).toBe('@pierre ')

    await act(async () => root.unmount())
  })

  test('renders the agent mention with its configured name and companion avatar', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <AgentIdentityProvider name="Pierre">
          <MentionText text="Avec @pierre" />
          <MentionText text="Pour @pierre" inline mentionVariant="inline" />
        </AgentIdentityProvider>
      )
    })

    expect(host.textContent).toContain('Avec Pierre')
    expect(host.textContent).toContain('Pour Pierre')
    const svg = host.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe('-50 -50 100 100')
    expect(host.innerHTML).toContain(mascotBodyPath('cercle'))

    await act(async () => root.unmount())
  })
})
