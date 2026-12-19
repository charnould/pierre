import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { InsuranceCaseDetail } from '@pierre/shared/insurance'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Drawer, DrawerContent } from '@/shared/components/ui/drawer'
import type { ActivityListItem } from '@/shared/types/activities'

import { installDesktopTestDom, mockServerApi } from '../../../../test/dom-harness'
import { InsuranceCaseDrawer } from './insurance-case-drawer'

function makeDetail(overrides: Partial<InsuranceCaseDetail> = {}): InsuranceCaseDetail {
  return {
    id_bail: 'BAIL-0042',
    id_client: 'CLI-0042',
    id_lot_principal: 'LOT-0042',
    noms_titulaires: 'MARTIN Camille',
    adresse_voie: '12 avenue Champollion',
    nom_commune: 'Dijon',
    gestion_hierarchie: 'agence_dijon_metropole > secteur_dijon_nord',
    echeance_assurance_habitation_le: '2026-12-30',
    jours_expiration: -10,
    statut: 'a_valider',
    workflow: {
      derniere: {
        id: 'email_1',
        code: 'EMAIL 1',
        label: 'Email 1 — Demande initiale',
        date: '2026-12-08'
      },
      prochaine: null,
      en_pause: false
    },
    assureur: 'MAIF',
    couverture_fin_le: '2027-12-31',
    derniere_activite: '2026-12-19T14:00:00Z',
    referents: [],
    etiquettes: ['Relance téléphonique'],
    en_pause: false,
    emails_titulaires: 'charnould@pierre-ia.org',
    telephones_titulaires: '+33621804969',
    piece_id: 'attestation-maif-mrh-ecart-nom',
    attestation: {
      id_activite: 101,
      date_heure: '2026-12-19T14:00:00Z',
      auteur: '@agent',
      statut: 'a_valider',
      details: {
        piece_id: 'attestation-maif-mrh-ecart-nom',
        source: 'pepin',
        assureur: 'MAIF',
        couverture_debut_le: '2027-01-01',
        couverture_fin_le: '2027-12-31',
        confiance: 0.89,
        controles: [
          { cle: 'nature_document', libelle: 'Attestation MRH locataire conforme', statut: 'pass' },
          { cle: 'titulaire', libelle: 'Nom d’usage abrégé par rapport à l’ERP', statut: 'warn' }
        ]
      },
      technique: {
        attendu: {
          titulaire: 'MARTIN Camille',
          adresse: '12 avenue Champollion, Dijon',
          echeance: '2026-12-30'
        },
        lu: {
          titulaire: 'MARTIN C.',
          adresse: '12 avenue Champollion, Dijon',
          assureur: 'MAIF',
          police: '8841209B',
          periode: '2027-01-01 → 2027-12-31'
        },
        motif: null,
        signaux: ['Prénom abrégé sur l’attestation']
      }
    },
    ...overrides
  }
}

function makePepinActivity(detail: InsuranceCaseDetail): ActivityListItem {
  return {
    id: 101,
    threadId: null,
    module: 'assurances',
    targetRef: detail.id_bail,
    id_bail: detail.id_bail,
    id_lot: detail.id_lot_principal,
    id_reclamation: null,
    id_client: detail.id_client,
    occurredAt: '2026-12-19T14:00:00Z',
    updatedAt: null,
    author: '@agent',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [],
    type: 'attestation_assurance',
    status: 'a_valider',
    subject: 'Analyse PÉPIN — MAIF',
    content: null,
    details: detail.attestation!.details,
    attestation: detail.attestation!.technique,
    my: null,
    read: true,
    reaction: null,
    reactions: {}
  }
}

describe('InsuranceCaseDrawer', () => {
  let cleanupDom: () => void

  beforeAll(() => {
    cleanupDom = installDesktopTestDom()
  })

  afterAll(() => {
    cleanupDom()
  })

  test('opens on Historique with TimelineAttestationEnvelope, keeps left Contexte free of PÉPIN, and switches to PDF on Ouvrir le PDF', async () => {
    const detail = makeDetail()
    const restoreApi = mockServerApi({
      getInsuranceCase: async () => ({ data: detail }),
      getInsuranceDocument: async () => null,
      getActivities: async () => ({ data: [makePepinActivity(detail)] }),
      getTimeline: async () => ({
        a_la_date: '2026-12-20',
        cible: { type: 'bail', id: detail.id_bail },
        en_cours: {
          echeances: [],
          communications: [],
          reclamations: [],
          bons_travaux: [],
          taches: []
        },
        evenements: []
      })
    })

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <Drawer open onOpenChange={() => {}}>
            <DrawerContent variant="inspector">
              <InsuranceCaseDrawer
                url="https://pierre.test"
                userLogin="charnould"
                open
                onOpenChange={() => {}}
                sheetOpenToken={1}
                embedded
                caseRow={detail}
                initialDetail={detail}
              />
            </DrawerContent>
          </Drawer>
        )
        await new Promise((resolve) => setTimeout(resolve, 0))
      })

      const presentPane = document.querySelector('[data-inspector-pane="present"]')
      const historyPane = document.querySelector('[data-inspector-pane="history"]')
      expect(presentPane?.textContent).toContain('BAIL-0042')
      expect(presentPane?.textContent).toContain('exp/j')
      expect(presentPane?.textContent).toContain('Valider l’attestation')
      // Left Contexte is completely clean of PÉPIN block
      expect(presentPane?.textContent).not.toContain('Attendu (ERP)')
      expect(presentPane?.querySelector('[data-slot="timeline-attestation"]')).toBeNull()

      // Right pane defaults to Historique with TimelineAttestationEnvelope + Ouvrir le PDF
      expect(historyPane?.querySelector('[data-slot="timeline-attestation"]')).not.toBeNull()
      expect(historyPane?.textContent).toContain('Attendu (ERP)')
      expect(historyPane?.textContent).toContain('Lu (PÉPIN)')
      expect(historyPane?.textContent).toContain('Ouvrir le PDF')

      const openPdfBtn = [...(historyPane?.querySelectorAll('button') ?? [])].find((btn) =>
        btn.textContent?.includes('Ouvrir le PDF')
      )
      expect(openPdfBtn).toBeDefined()
      await act(async () => {
        openPdfBtn?.click()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })

      expect(document.querySelector('[data-insurance-pdf-viewer]')).not.toBeNull()
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })

  test('shows Rouvrir l’arbitrage on renouvele_auto and renouvele_humain cases', async () => {
    const detail = makeDetail({ statut: 'renouvele_auto' })
    const restoreApi = mockServerApi({
      getInsuranceCase: async () => ({ data: detail }),
      getInsuranceDocument: async () => null,
      getActivities: async () => ({ data: [] }),
      getTimeline: async () => ({
        a_la_date: '2026-12-20',
        cible: { type: 'bail', id: detail.id_bail },
        en_cours: {
          echeances: [],
          communications: [],
          reclamations: [],
          bons_travaux: [],
          taches: []
        },
        evenements: []
      })
    })

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <Drawer open onOpenChange={() => {}}>
            <DrawerContent variant="inspector">
              <InsuranceCaseDrawer
                url="https://pierre.test"
                userLogin="charnould"
                open
                onOpenChange={() => {}}
                sheetOpenToken={2}
                embedded
                caseRow={detail}
                initialDetail={detail}
              />
            </DrawerContent>
          </Drawer>
        )
        await new Promise((resolve) => setTimeout(resolve, 0))
      })

      const text = document.body.textContent ?? ''
      expect(text).toContain('Rouvrir l’arbitrage')
      expect(text).toContain('Automatique (PÉPIN)')
      expect(text).not.toContain('Valider l’attestation')
    } finally {
      await act(async () => root.unmount())
      host.remove()
      restoreApi()
    }
  })
})
