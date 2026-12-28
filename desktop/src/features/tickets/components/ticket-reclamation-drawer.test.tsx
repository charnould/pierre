import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem } from '@pierre/shared/activities'
import type { TimelineResponse } from '@pierre/shared/timeline'
import { mockServerApi, setupDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'

let restoreApi: (() => void) | undefined

afterEach(() => {
  restoreApi?.()
  restoreApi = undefined
})

setupDesktopTestDom()
beforeAll(() => {
  loadCustomizationFixture()
})

const sampleActivities: ActivityListItem[] = [
  {
    id: 101,
    threadId: null,
    module: 'reclamations',
    type: 'note',
    targetRef: 'REC-500',
    id_bail: 'BAIL-500',
    id_lot: 'LOT-500',
    id_reclamation: 'REC-500',
    id_client: 'CLI-500',
    occurredAt: '2026-06-12T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'Plombier contacté sur REC-500',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    my: null,
    read: true,
    reaction: null,
    reactions: {}
  }
]

const sampleTimeline: TimelineResponse = {
  a_la_date: '2026-06-15T12:00:00Z',
  cible: { type: 'bail', id: 'BAIL-500' },
  lot: {
    id_lot: 'LOT-500'
  },
  bail: {
    id_bail: 'BAIL-500',
    id_client: 'CLI-500',
    id_lot_principal: 'LOT-500',
    statut: 'actif',
    debut_bail_le: '2024-01-01'
  },
  autres_baux: [
    {
      id_bail: 'BAIL-499',
      id_lot_principal: 'LOT-499',
      statut: 'termine',
      debut_bail_le: '2020-01-01',
      fin_juridique_bail_le: '2023-12-31'
    }
  ],
  en_cours: {
    echeances: [],
    communications: [],
    reclamations: [],
    commandes_travaux: [],
    taches: []
  },
  evenements: [
    {
      date: '2026-06-12T10:00:00Z',
      type: 'note',
      acteur: '@alice',
      ref: 'REC-500',
      module: 'reclamations',
      id_activite: 101,
      contenu: 'Plombier contacté sur REC-500'
    },
    {
      date: '2026-06-10T09:00:00Z',
      type: 'reclamation.creee',
      acteur: 'erp',
      ref: 'REC-500',
      domaine: 'technique',
      motif: 'canalisation_fuite',
      metiers: ['plomberie'],
      message_initial: 'Fuite importante sous évier'
    },
    {
      date: '2026-06-08T14:00:00Z',
      type: 'commande.emise',
      acteur: 'erp',
      ref: 'BDC-2026-009',
      contexte_intervention: 'entretien_courant',
      nom_prestataire: 'SARL Dupont',
      montant_engage_ht_en_euros: 350
    },
    {
      date: '2024-01-01',
      type: 'bail.debut',
      acteur: 'erp',
      ref: 'BAIL-500'
    },
    {
      date: '2026-05-01T11:00:00Z',
      type: 'note',
      acteur: '@bob',
      ref: 'BAIL-500',
      module: 'impayes',
      id_activite: 202,
      contenu: 'Relance loyer de mai'
    }
  ]
}

describe('TicketReclamationDrawer', () => {
  test('affiche le contexte CARL complet, la timeline /timeline par défaut et les filtres multi-sources sensibles aux modules', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { Drawer, DrawerContent } = await import('@/shared/components/ui/drawer')
    const { TicketReclamationDrawer } = await import('./ticket-reclamation-drawer')

    const getTimeline = mock(async () => sampleTimeline)
    restoreApi?.()
    restoreApi = mockServerApi({
      getActivities: async () => ({ data: sampleActivities }),
      getTimeline: getTimeline
    })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <UiSettingsProvider>
          <Drawer open onOpenChange={() => {}} swipeDirection="right">
            <DrawerContent variant="inspector">
              <TicketReclamationDrawer
                url="https://tickets-drawer.test"
                userLogin="alice"
                open
                onOpenChange={() => {}}
                sheetOpenToken={1}
                embedded
                ticket={{
                  id_reclamation: 'REC-500',
                  id_bail: 'BAIL-500',
                  id_lot: 'LOT-500',
                  date_heure_creation: '2026-06-10T09:00:00Z',
                  pierre_tags: ['Sécurité des personnes'],
                  domaine: 'technique',
                  motif: 'canalisation_fuite',
                  integrite: 'menacee',
                  ton: 'agressif',
                  metiers: ['plomberie'],
                  ouvrages: ['canalisation'],
                  lieux: ['logement'],
                  espaces: ['cuisine'],
                  imputations: ['bailleur'],
                  signaux: []
                }}
                initialComposeMode={null}
                onPostNote={async () => 1}
              />
            </DrawerContent>
          </Drawer>
        </UiSettingsProvider>
      )
      await new Promise((resolve) => window.setTimeout(resolve, 120))
    })

    try {
      expect(getTimeline).toHaveBeenCalledTimes(1)

      // Contexte displays ticket ID as card title + copy buttons + tags & CARL
      const context = document.querySelector('[data-inspector-context]')?.textContent ?? ''
      expect(context).toContain('REC-500')
      expect(context).toContain('BAIL-500')
      expect(context).toContain('CLI-500')
      expect(context).toContain('LOT-500')
      expect(context).toContain('Sécurité des personnes')
      expect(context).toContain('Technique')
      expect(context).toContain('Plomberie')
      expect(context).toContain('Menacée')
      expect(context).toContain('Agressif')
      expect(document.querySelector('[aria-label="Copier REC-500"]')).not.toBeNull()
      expect(document.querySelector('[data-inspector-pane="history"]')?.className).toContain(
        'rounded-md'
      )

      // Timeline shows all /timeline events by default without duplicating activity 101
      const history = document.querySelector('[data-inspector-pane="history"]')
      const historyText = history?.textContent ?? ''
      expect(historyText).toContain('Plombier contacté sur REC-500')
      expect(historyText).toContain('Fuite importante sous évier')
      expect(historyText).toContain('Technique')
      expect(historyText).toContain('Plomberie')
      expect(history?.querySelectorAll('[data-icon="inline-start"]').length).toBeGreaterThanOrEqual(
        3
      )
      expect(historyText).toContain('SARL Dupont')
      expect(historyText).toContain('Prise d’effet du bail')
      expect(historyText).toContain('Relance loyer de mai')
      expect(history?.querySelectorAll('[data-activity-id="101"]')).toHaveLength(1)

      // Filter by Réclamations -> shows reclamation.creee AND note#101 (module: 'reclamations'), hides Travaux & Comptes
      const recFilter = [...document.querySelectorAll('button')].find((btn) =>
        btn.textContent?.startsWith('Réclamations')
      )
      await act(async () => {
        recFilter?.click()
      })
      const afterRec = history?.textContent ?? ''
      expect(afterRec).toContain('Plombier contacté sur REC-500')
      expect(afterRec).toContain('Fuite importante sous évier')
      expect(afterRec).not.toContain('SARL Dupont')
      expect(afterRec).not.toContain('Relance loyer de mai')

      // Multi-select: add Travaux -> shows Réclamations + Travaux together
      const workFilter = [...document.querySelectorAll('button')].find((btn) =>
        btn.textContent?.startsWith('Travaux')
      )
      await act(async () => {
        workFilter?.click()
      })
      const afterRecAndWork = history?.textContent ?? ''
      expect(afterRecAndWork).toContain('Plombier contacté sur REC-500')
      expect(afterRecAndWork).toContain('SARL Dupont')
      expect(afterRecAndWork).not.toContain('Relance loyer de mai')

      // Filter by Comptes -> shows repayment note (module: 'repayment')
      const allFilter = [...document.querySelectorAll('button')].find((btn) =>
        btn.textContent?.startsWith('Tout')
      )
      const comptesFilter = [...document.querySelectorAll('button')].find((btn) =>
        btn.textContent?.startsWith('Comptes')
      )
      await act(async () => {
        allFilter?.click()
      })
      await act(async () => {
        comptesFilter?.click()
      })
      const afterComptes = history?.textContent ?? ''
      expect(afterComptes).toContain('Relance loyer de mai')
      expect(afterComptes).not.toContain('SARL Dupont')

      // Verb list opens inline compose shell
      const changeBucketButton = [...document.querySelectorAll('button')].find(
        (btn) => btn.textContent === 'Changer de panier'
      )
      await act(async () => {
        changeBucketButton?.click()
      })
      expect(document.querySelector('[data-inspector-compose-shell]')?.textContent).toContain(
        'Changer de panier'
      )
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  })
})
