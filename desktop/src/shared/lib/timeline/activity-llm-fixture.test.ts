import { describe, expect, test } from 'bun:test'

import { ACTIVITY_DETAILS_SCHEMAS } from '@pierre/shared/activities'
import type { Activity } from '@pierre/shared/activities'
import { emptyRepaymentCaseFile, splitRepaymentCaseFile } from '@pierre/shared/repayment-case-file'

import {
  deriveCaseAssignment,
  deriveCaseBucket,
  deriveCaseTags
} from '@/shared/lib/activities/case-activities'

import { parseTimelineCommunication } from './timeline-communication'

const BASE = {
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: 'LOT-1',
  id_reclamation: null,
  id_client: 'CLI-1',
  updatedAt: null,
  author: '@alice',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  mentions: [],
  idempotencyKey: null,
  externalId: null
}

const caseFile = emptyRepaymentCaseFile()

const fixture: Activity[] = [
  {
    ...BASE,
    id: 1,
    occurredAt: '2026-06-10T11:00:00Z',
    type: 'changement',
    status: null,
    subject: 'etape',
    content: null,
    details: { avant: 'non_traites', apres: 'amiable' }
  },
  {
    ...BASE,
    id: 2,
    occurredAt: '2026-06-10T12:00:00Z',
    type: 'changement',
    status: null,
    subject: 'referents',
    content: null,
    details: { avant: [], apres: ['@bob'] }
  },
  {
    ...BASE,
    id: 3,
    occurredAt: '2026-06-10T13:00:00Z',
    type: 'changement',
    status: null,
    subject: 'etiquettes',
    content: null,
    details: { avant: [], apres: ['relance', 'plan'] }
  },
  {
    ...BASE,
    id: 4,
    occurredAt: '2026-06-10T14:00:00Z',
    type: 'tache',
    status: 'ouvert',
    dueOn: '2026-06-20',
    subject: 'Appeler le locataire',
    content: null,
    details: { assignes: ['@bob'] }
  },
  {
    ...BASE,
    id: 5,
    occurredAt: '2026-06-10T15:00:00Z',
    type: 'tache',
    status: 'termine',
    dueOn: '2026-06-15',
    subject: 'Vérifier le solde',
    content: null,
    details: { assignes: ['@alice'], resultat: 'Solde confirmé' }
  },
  {
    ...BASE,
    id: 6,
    occurredAt: '2026-06-10T16:00:00Z',
    type: 'message_sortant',
    status: 'lu',
    channel: 'email',
    recipient: 'locataire@exemple.fr',
    subject: 'Relance',
    content: 'Merci de régulariser.',
    details: {
      destinataire: 'locataire',
      historique_statuts: [
        { statut: 'envoye', date_heure: '2026-06-10T16:00:00Z' },
        { statut: 'distribue', date_heure: '2026-06-10T16:01:00Z' },
        { statut: 'lu', date_heure: '2026-06-10T16:05:00Z' }
      ]
    }
  },
  {
    ...BASE,
    id: 7,
    occurredAt: '2026-06-10T17:00:00Z',
    type: 'message_entrant',
    author: 'locataire',
    status: null,
    channel: 'rcs',
    subject: null,
    content: 'Je vous rappelle demain.',
    details: null
  },
  {
    ...BASE,
    id: 8,
    occurredAt: '2026-06-10T18:00:00Z',
    type: 'dossier_impayes',
    status: 'finalise',
    subject: null,
    content: null,
    details: splitRepaymentCaseFile(caseFile).details,
    caseFile
  },
  {
    ...BASE,
    id: 9,
    occurredAt: '2026-06-10T19:00:00Z',
    type: 'brouillon_ia',
    author: '@agent',
    status: 'brouillon',
    subject: 'Synthèse du dossier',
    content: 'Plan proposé sur 6 mois.',
    details: { competence: 'repayment', mission: 'synthese' }
  }
]

describe('LLM fixture', () => {
  test('valide chaque détail métier sur son schéma strict et lit le dossier sans heuristique', () => {
    for (const item of fixture) {
      const schema = ACTIVITY_DETAILS_SCHEMAS[item.type]
      expect(schema.safeParse(item.details).success).toBe(true)
    }

    const newestFirst = fixture.toReversed()
    expect(deriveCaseBucket(newestFirst, 'non_traites')).toBe('amiable')
    expect(deriveCaseAssignment(newestFirst)).toEqual({
      handle: '@bob',
      login: 'bob'
    })
    expect(deriveCaseTags(newestFirst)).toEqual(['relance', 'plan'])

    const tasks = fixture.filter((item) => item.type === 'tache')
    expect(tasks.map((task) => task.status)).toEqual(['ouvert', 'termine'])

    const sent = fixture.find((item) => item.type === 'message_sortant')!
    expect(sent.channel).toBe('email')
    expect(sent.content).toBe('Merci de régulariser.')
    expect(sent.details.historique_statuts?.map((entry) => entry.statut)).toEqual([
      'envoye',
      'distribue',
      'lu'
    ])
    expect(parseTimelineCommunication(sent)?.statusLine).toBe('Réussi · Lu')

    const received = fixture.find((item) => item.type === 'message_entrant')!
    expect(parseTimelineCommunication(received)).toMatchObject({
      direction: 'inbound',
      channel: 'rcs',
      body: 'Je vous rappelle demain.'
    })

    const plan = fixture.find((item) => item.type === 'dossier_impayes')!
    expect(plan.status).toBe('finalise')

    const draft = fixture.find((item) => item.type === 'brouillon_ia')!
    expect(draft.details.mission).toBe('synthese')
  })

  test('conserve un repli SMS distinct de son RCS d’origine', () => {
    const rcsFailed: Activity = {
      ...BASE,
      id: 40,
      occurredAt: '2026-06-10T10:00:00Z',
      type: 'message_sortant',
      status: 'echoue',
      channel: 'rcs',
      recipient: '+33600000000',
      subject: null,
      content: 'RCS',
      details: {
        destinataire: 'locataire',
        motif_echec: 'Indisponible'
      }
    }
    const smsFallback: Activity = {
      ...BASE,
      id: 42,
      threadId: 40,
      occurredAt: '2026-06-10T10:01:00Z',
      type: 'message_sortant',
      status: 'distribue',
      channel: 'sms',
      recipient: '+33600000000',
      subject: null,
      content: 'SMS',
      details: {
        destinataire: 'locataire',
        bascule_depuis: 'rcs',
        historique_statuts: [{ statut: 'distribue', date_heure: '2026-06-10T10:01:00Z' }]
      }
    }

    expect(parseTimelineCommunication(rcsFailed)).toMatchObject({
      channel: 'rcs',
      statusFailed: true,
      statusLine: 'Échoué · Indisponible'
    })
    expect(parseTimelineCommunication(smsFallback)).toMatchObject({
      channel: 'sms',
      statusFailed: false,
      statusLine: 'Réussi · Livré'
    })
  })
})
