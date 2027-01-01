import { describe, expect, mock, test } from 'bun:test'

import type { Activity, InboundMessageActivity } from '@pierre/shared/activities'
import { renderToStaticMarkup } from 'react-dom/server'

import { TimelineAttestationEnvelope } from './timeline-attestation-envelope'

const SAMPLE_ROW: Extract<Activity, { type: 'attestation_assurance' }> = {
  id: 7,
  threadId: null,
  module: 'assurances',
  targetRef: 'BAIL-0001',
  id_bail: 'BAIL-0001',
  id_lot: 'LOT-0001',
  id_reclamation: null,
  id_client: 'CLI-0001',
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
  subject: 'Analyse PÉPIN — MACIF',
  content: 'Suspicion de retouche PDF',
  details: {
    id_document: 'attestation-macif-mrh-falsifiee',
    source: 'pepin',
    assureur: 'MACIF',
    couverture_debut_le: '2027-01-01',
    couverture_fin_le: '2027-12-31',
    confiance: 0.42,
    controles: [
      {
        cle: 'authenticite',
        libelle: 'PDF réédité avec iLovePDF après émission',
        statut: 'fail'
      },
      {
        cle: 'nature_document',
        libelle: 'Attestation MRH MACIF',
        statut: 'pass'
      }
    ]
  },
  attestation: {
    attendu: {
      titulaire: 'BERNARD Lucas',
      adresse: '14 rue de Montchapet, Dijon',
      echeance: '2026-12-20'
    },
    lu: {
      titulaire: 'BERNARD Lucas',
      adresse: '14 rue de Montchapet, Dijon',
      assureur: 'MACIF',
      police: '7710294-MRH',
      periode: '2027-01-01 → 2027-12-31'
    },
    motif: 'Suspicion de retouche PDF',
    signaux: ['Métadonnée /Producer = iLovePDF détectée']
  }
}

const SAMPLE_INBOUND: InboundMessageActivity = {
  id: 6,
  threadId: null,
  module: 'assurances',
  targetRef: 'BAIL-0001',
  id_bail: 'BAIL-0001',
  id_lot: 'LOT-0001',
  id_reclamation: null,
  id_client: 'CLI-0001',
  occurredAt: '2026-12-19T13:55:00Z',
  updatedAt: null,
  author: 'locataire',
  updatedBy: null,
  dueOn: null,
  channel: 'email',
  recipient: null,
  externalId: null,
  idempotencyKey: null,
  mentions: [],
  type: 'message_entrant',
  status: null,
  subject: 'Attestation assurance',
  content: 'Bonjour, veuillez trouver ci-joint mon attestation.',
  details: null
}

describe('TimelineAttestationEnvelope', () => {
  test('renders inverted-pyramid verdict, unified diff, signals, collapsible pass controls and PDF tile', () => {
    const onOpen = mock(() => {})
    const html = renderToStaticMarkup(
      <TimelineAttestationEnvelope row={SAMPLE_ROW} onOpenDocument={onOpen} />
    )
    expect(html).toContain('data-slot="timeline-attestation"')
    expect(html).toContain('data-timeline-wash="crimson"')
    expect(html).toContain('Non conforme · 1 anomalie')
    expect(html).toContain('Confiance PÉPIN · 42 %')
    expect(html).toContain('MACIF')
    expect(html).toContain('Police 7710294-MRH')
    expect(html).toContain('Attendu (ERP)')
    expect(html).toContain('Lu (PÉPIN)')
    expect(html).toContain('14 rue de Montchapet, Dijon')
    expect(html).toContain('PDF réédité avec iLovePDF après émission')
    expect(html).toContain('Métadonnée /Producer = iLovePDF détectée')
    expect(html).toContain('1 contrôle conforme')
    expect(html).toContain('Ouvrir le PDF')
  })

  test('welds triggering inbound tenant email above the analysis inside the same paper envelope', () => {
    const onOpen = mock(() => {})
    const html = renderToStaticMarkup(
      <TimelineAttestationEnvelope
        row={SAMPLE_ROW}
        weldedInbound={SAMPLE_INBOUND}
        onOpenDocument={onOpen}
      />
    )
    expect(html).toContain('Attestation assurance')
    expect(html).toContain('Bonjour, veuillez trouver ci-joint mon attestation.')
    expect(html).toContain('data-timeline-divider="dashed"')
    expect(html.indexOf('Attestation assurance')).toBeLessThan(html.indexOf('Non conforme'))
  })
})
