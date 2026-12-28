import { describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem } from '@pierre/shared/activities'
import { setupDesktopTestDom } from '@test/dom-harness'

setupDesktopTestDom()

type NoteListItem = Extract<ActivityListItem, { type: 'note' }>
type CampaignListItem = Extract<ActivityListItem, { type: 'campagne' }>

function sampleNote(overrides: Partial<NoteListItem> = {}): NoteListItem {
  return {
    id: 7,
    threadId: null,
    module: 'impayes',
    type: 'note',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: 'CLI-1',
    occurredAt: '2026-08-17T10:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'Relance',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    my: null,
    read: true,
    reaction: null,
    reactions: {},
    ...overrides
  }
}

async function renderControl(activity: ActivityListItem, currentUser: string) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { ActivityBoostControl } = await import('./activity-boost-control')
  const onBoost = mock((_emoji: string | null) => {})

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <ActivityBoostControl activity={activity} currentUser={currentUser} onBoost={onBoost} />
    )
  })

  return {
    onBoost,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('ActivityBoostControl', () => {
  test('renders nothing on the current user’s own activity', async () => {
    const { cleanup } = await renderControl(sampleNote(), 'bob@exemple.fr')
    try {
      expect(document.querySelector('[aria-label="Booster"]')).toBeNull()
      expect(document.body.textContent).not.toContain('Boost')
    } finally {
      await cleanup()
    }
  })

  test('shows a boost trigger on another collaborator’s activity', async () => {
    const { cleanup } = await renderControl(sampleNote(), 'alice@exemple.fr')
    try {
      expect(document.querySelector('[aria-label="Booster"]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('shows a boost trigger on a colleague’s bulk campaign', async () => {
    const campaign: CampaignListItem = {
      id: 8,
      threadId: null,
      module: 'campagnes',
      type: 'campagne',
      targetRef: 'bulk-r1',
      id_bail: null,
      id_lot: null,
      id_reclamation: null,
      id_client: null,
      occurredAt: '2026-08-17T10:00:00Z',
      updatedAt: null,
      author: '@bob',
      updatedBy: null,
      dueOn: null,
      channel: null,
      recipient: null,
      status: 'reussi',
      subject: 'Courrier locataires',
      content: null,
      details: {
        source: 'ecritures_locataires',
        mode: 'envoi',
        totaux: { total: 10 }
      },
      mentions: [],
      idempotencyKey: null,
      externalId: null,
      my: null,
      read: true,
      reaction: null,
      reactions: {}
    }
    const { cleanup } = await renderControl(campaign, 'alice@exemple.fr')
    try {
      expect(document.querySelector('[aria-label="Booster"]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('opens large emoji cells and removes the current boost', async () => {
    const { act } = await import('react')
    const { cleanup, onBoost } = await renderControl(
      sampleNote({
        my: { actor: '@alice', role: 'mention' },
        reaction: '👍',
        reactions: { '@alice': '👍' }
      }),
      'alice@exemple.fr'
    )
    try {
      const trigger = [...document.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === 'Modifier le boost 👍'
      )
      expect(trigger).toBeTruthy()

      await act(async () => {
        trigger?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      const cells = [...document.querySelectorAll('button')].filter((button) =>
        button.getAttribute('aria-label')?.startsWith('Boost ')
      )
      expect(cells.length).toBeGreaterThan(0)
      expect(cells[0]?.className).toContain('size-8')
      expect(cells[0]?.className).toContain('text-xl')

      const remove = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retirer le boost'
      )
      expect(remove).toBeTruthy()

      await act(async () => {
        remove?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })

      expect(onBoost).toHaveBeenCalledWith(null)
    } finally {
      await cleanup()
    }
  })

  test('shows the projected reaction on the author’s own activity without a picker', async () => {
    const { cleanup } = await renderControl(
      sampleNote({
        author: '@alice',
        mentions: [{ actor: '@bob', role: 'mention' }],
        reaction: null,
        reactions: { '@bob': '🔥' }
      }),
      'alice@exemple.fr'
    )
    try {
      expect(document.querySelector('[aria-label="Booster"]')).toBeNull()
      expect(document.body.textContent).toContain('🔥')
    } finally {
      await cleanup()
    }
  })
})
