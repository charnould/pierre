import { describe, expect, test } from 'bun:test'

import type {
  Activity,
  InboundMessageActivity,
  NoteActivity,
  OutboundMessageActivity
} from '@/shared/types/activities'

import { buildTicketTimeline } from './build-ticket-timeline'

function sampleNote(overrides: Partial<NoteActivity> = {}): NoteActivity {
  return {
    id: 1,
    threadId: null,
    module: 'reclamations',
    type: 'note',
    targetRef: 'REC-1',
    id_bail: 'BAIL-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: 'CLI-1',
    occurredAt: '2026-06-10T14:00:00Z',
    updatedAt: null,
    author: '@cdubois',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'Relance effectuée',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...overrides
  }
}

function sampleInbound(overrides: Partial<InboundMessageActivity> = {}): InboundMessageActivity {
  return {
    id: 9,
    threadId: null,
    module: 'reclamations',
    type: 'message_entrant',
    targetRef: 'REC-1',
    id_bail: 'BAIL-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: 'CLI-1',
    occurredAt: '2026-06-09T10:00:00Z',
    updatedAt: null,
    author: 'locataire',
    updatedBy: null,
    dueOn: null,
    channel: 'rcs',
    recipient: null,
    status: null,
    subject: null,
    content: 'SMS',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...overrides
  }
}

function sampleOutbound(overrides: Partial<OutboundMessageActivity> = {}): OutboundMessageActivity {
  return {
    id: 10,
    threadId: null,
    module: 'reclamations',
    type: 'message_sortant',
    targetRef: 'REC-1',
    id_bail: 'BAIL-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: 'CLI-1',
    occurredAt: '2026-06-10T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: 'locataire@exemple.fr',
    status: 'lu',
    subject: 'Suivi',
    content: 'Bonjour',
    details: {
      destinataire: 'locataire',
      historique_statuts: [
        { statut: 'distribue', date_heure: '2026-06-10T11:00:00Z' },
        { statut: 'lu', date_heure: '2026-06-10T12:00:00Z' }
      ]
    },
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...overrides
  }
}

describe('buildTicketTimeline', () => {
  test('sorts activities descending by date', () => {
    const items = buildTicketTimeline([
      sampleNote({ id: 1, occurredAt: '2026-06-01T10:00:00Z' }),
      sampleNote({ id: 2, occurredAt: '2026-06-10T14:00:00Z' })
    ])
    expect(items[0]?.row.id).toBe(2)
    expect(items[1]?.row.id).toBe(1)
  })

  test('keeps every note and message as its own L1 entry by date', () => {
    const items = buildTicketTimeline([
      sampleNote({ id: 10, occurredAt: '2026-06-10T14:00:00Z' }),
      sampleNote({
        id: 11,
        occurredAt: '2026-06-10T15:00:00Z',
        content: 'Réponse @cdubois'
      }),
      sampleInbound({
        id: 9,
        occurredAt: '2026-06-09T10:00:00Z'
      })
    ])
    expect(items.map((item) => item.row.id)).toEqual([11, 10, 9])
  })

  test('preserves outbound messages with their in-place status history', () => {
    const sent = sampleOutbound({
      id: 10,
      occurredAt: '2026-06-10T10:00:00Z'
    })
    const failed = sampleOutbound({
      id: 20,
      channel: 'rcs',
      status: 'echoue',
      occurredAt: '2026-06-09T10:00:00Z',
      details: {
        destinataire: 'locataire',
        motif_echec: 'Destinataire inconnu',
        historique_statuts: [{ statut: 'echoue', date_heure: '2026-06-09T11:00:00Z' }]
      }
    })
    const items = buildTicketTimeline([failed, sent] as Activity[])

    expect(items.map((item) => item.row.id)).toEqual([10, 20])
    expect(items[0]?.row.type === 'message_sortant' && items[0].row.status).toBe('lu')
    expect(
      items[0]?.row.type === 'message_sortant' && items[0].row.details.historique_statuts
    ).toEqual([
      { statut: 'distribue', date_heure: '2026-06-10T11:00:00Z' },
      { statut: 'lu', date_heure: '2026-06-10T12:00:00Z' }
    ])
    expect(items[1]?.row.type === 'message_sortant' && items[1].row.details.motif_echec).toBe(
      'Destinataire inconnu'
    )
  })

  test('always derives the initial reception as a received email with full content', () => {
    const message = 'Contenu intégral '.repeat(20)
    const items = buildTicketTimeline([], {
      id_reclamation: 'REC-1',
      id_bail: 'BAIL-1',
      date_heure_creation: '2026-06-01T08:30:00Z',
      message_initial: message
    })
    expect(items).toHaveLength(1)
    expect(items[0]?.source).toBe('initial-reception')
    expect(items[0]?.row.type).toBe('message_entrant')
    expect(items[0]?.row.channel).toBe('email')
    expect(items[0]?.date).toBe('2026-06-01T08:30:00Z')
    expect(items[0]?.row.content).toBe(message.trim())
  })

  test('supports an empty date when date_heure_creation is absent', () => {
    const items = buildTicketTimeline([], {
      id_reclamation: 'REC-2',
      message_initial: 'Message sans date'
    })
    expect(items[0]?.date).toBe('')
    expect(items[0]?.row.content).toBe('Message sans date')
  })
})
