import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'
import type { ReactNode } from 'react'

import type {
  Activity,
  InboundMessageActivity,
  OutboundMessageActivity
} from '@/shared/types/activities'

setupDesktopTestDom()

function outbound(partial: Partial<OutboundMessageActivity> = {}): OutboundMessageActivity {
  return {
    id: 1,
    threadId: null,
    module: 'reclamations',
    type: 'message_sortant',
    targetRef: 'REC-1',
    id_bail: 'LOC-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: null,
    occurredAt: '2026-06-10T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: 'bob@locataire.fr',
    status: 'soumis',
    subject: null,
    content: 'Bonjour',
    details: { destinataire: 'locataire' },
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

function inbound(partial: Partial<InboundMessageActivity> = {}): InboundMessageActivity {
  return {
    id: 2,
    threadId: null,
    module: 'assurances',
    type: 'message_entrant',
    targetRef: 'BAIL-1',
    id_bail: 'BAIL-1',
    id_lot: 'LOT-1',
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-12-19T15:10:00Z',
    updatedAt: null,
    author: 'locataire',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: null,
    status: null,
    subject: 'Attestation assurance',
    content: 'Bonjour, veuillez trouver ci-joint mon attestation.',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

async function renderEnvelope(
  row: Activity,
  expandable = true,
  wrap?: (node: ReactNode) => ReactNode
) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { AgentIdentityProvider } = await import('@/contexts/agent-identity-context')
  const { TimelineCommunicationEnvelope } = await import('./timeline-communication-envelope')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const tree = (
    <AgentIdentityProvider name="Gustave">
      <TimelineCommunicationEnvelope row={row} expandable={expandable} />
    </AgentIdentityProvider>
  )
  await act(async () => {
    root.render(wrap ? wrap(tree) : tree)
  })
  return {
    container,
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('TimelineCommunicationEnvelope', () => {
  test('renders subject, recipient, emerald status pill and serif prose without redundant icon rail', async () => {
    const { container, cleanup } = await renderEnvelope(
      outbound({
        status: 'distribue',
        subject: 'Relance loyer',
        content: 'Merci de régulariser.'
      })
    )
    try {
      const text = container.textContent ?? ''
      expect(text).toContain('Relance loyer')
      expect(text).toContain('À bob@locataire.fr')
      expect(text).toContain('Livré')
      expect(text).toContain('Merci de régulariser.')
      expect(container.querySelector('[data-pill-tone="emerald"]')).not.toBeNull()
      expect(container.querySelector('[data-timeline-voice="prose"]')?.textContent).toBe(
        'Merci de régulariser.'
      )
      expect(container.querySelector('dl')).toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('does not repeat sender name on inbound tenant emails', async () => {
    const { container, cleanup } = await renderEnvelope(inbound())
    try {
      const text = container.textContent ?? ''
      expect(text).toContain('Attestation assurance')
      expect(text).toContain('Bonjour, veuillez trouver ci-joint mon attestation.')
      expect(text).not.toContain('Locataire')
    } finally {
      await cleanup()
    }
  })

  test('wraps long recipient addresses without hiding them', async () => {
    const long = 'service-logement-allocations-familiales.contact-tres-long@caf.example.fr'
    const { container, cleanup } = await renderEnvelope(
      outbound({
        recipient: long,
        subject: 'APL',
        content: 'Bonjour'
      })
    )
    try {
      expect(container.textContent).toContain(long)
      expect(container.textContent).not.toContain('•••')
    } finally {
      await cleanup()
    }
  })

  test('expands and collapses long prose cleanly without activating a parent button', async () => {
    const long = outbound({
      channel: 'sms',
      content: `${'bonjour '.repeat(40)}fin`
    })
    let parentClicks = 0
    const { createElement } = await import('react')
    const { container, act, cleanup } = await renderEnvelope(long, true, (node) =>
      createElement(
        'div',
        {
          role: 'button',
          tabIndex: 0,
          onClick: () => {
            parentClicks += 1
          }
        },
        node
      )
    )
    try {
      expect(container.textContent).not.toContain('fin')
      const toggle = container.querySelector<HTMLButtonElement>('button')
      expect(toggle?.textContent).toContain('Afficher la suite')
      expect(toggle?.getAttribute('aria-expanded')).toBe('false')
      await act(async () => {
        toggle?.click()
      })
      expect(parentClicks).toBe(0)
      expect(container.textContent).toContain('fin')
      expect(toggle?.textContent).toContain('Réduire')
      expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    } finally {
      await cleanup()
    }

    const preview = await renderEnvelope(long, false)
    try {
      expect(preview.container.textContent).toContain('…')
      expect(preview.container.querySelector('button')).toBeNull()
      expect(preview.container.textContent).not.toContain('fin')
    } finally {
      await preview.cleanup()
    }
  })

  test('shows RCS choices as badges and hides recipient on imported messages', async () => {
    const rcs = await renderEnvelope(
      outbound({
        channel: 'rcs',
        content: 'Pouvez-vous confirmer ?',
        details: {
          destinataire: 'locataire',
          choix_rcs: [
            { type: 'reply', label: 'Oui' },
            { type: 'reply', label: 'Non' }
          ]
        }
      })
    )
    try {
      expect(rcs.container.textContent).toContain('Pouvez-vous confirmer ?')
      const items = [...rcs.container.querySelectorAll('li')].map((item) => item.textContent)
      expect(items).toEqual(['Oui', 'Non'])
    } finally {
      await rcs.cleanup()
    }

    const imported = await renderEnvelope(
      outbound({
        status: 'importe',
        subject: 'Relance loyer',
        content: 'Merci de régulariser.',
        recipient: 'Bob <bob@locataire.fr>'
      })
    )
    try {
      expect(imported.container.textContent).toContain('Importé')
      expect(imported.container.textContent).not.toContain('Bob <bob@locataire.fr>')
    } finally {
      await imported.cleanup()
    }
  })

  test('strips redundant Objet line from body and renders crimson pill + failure footer on failed send', async () => {
    const { container, cleanup } = await renderEnvelope(
      outbound({
        status: 'echoue',
        subject: 'Dossier APL',
        content: 'Objet :\n\nMadame, Monsieur,\nEn réponse à votre demande.',
        details: {
          destinataire: 'locataire',
          motif_echec: 'Rebond boîte pleine'
        }
      })
    )
    try {
      const prose = container.querySelector('[data-timeline-voice="prose"]')?.textContent ?? ''
      expect(prose).toContain('Madame, Monsieur,')
      expect(prose).not.toMatch(/^Objet/)
      expect(container.querySelector('[data-pill-tone="crimson"]')?.textContent).toContain('Échoué')
      expect(container.textContent).toContain('Rebond boîte pleine')
    } finally {
      await cleanup()
    }
  })
})
