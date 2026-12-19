import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import type { OrgUser } from '@/shared/types/users'

setupDesktopTestDom()

const alice: OrgUser = {
  login: 'alice',
  email: 'alice@ex.fr',
  hasAvatar: false,
  avatarBytes: 0,
  avatarVersion: 0,
  displayName: 'Alice Martin'
}

describe('CollaboratorPopoverPicker', () => {
  test('affiche le collaborateur sélectionné sous un nom accessible', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { CollaboratorPopoverPicker } = await import('./collaborator-popover-picker')

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <CollaboratorPopoverPicker
          value={alice}
          users={[alice]}
          aria-label="Qui"
          onChange={() => {}}
        />
      )
    })

    const trigger = host.querySelector('[aria-label="Qui"]')
    expect(trigger).not.toBeNull()
    expect(trigger?.textContent).toContain('Alice Martin')
    expect(trigger?.textContent).toContain('alice')

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
})
