import { describe, expect, test } from 'bun:test'

import type {
  Activity,
  ChangeActivity,
  InboundMessageActivity,
  OutboundMessageActivity
} from '@/shared/types/activities'

import { groupTimelineEpisodes, indexWorkOrderMeta } from './group-timeline-episodes'
import type { InspectorTimelineEntry } from './inspector-timeline'

function activityEntry(
  row: Activity,
  domain: InspectorTimelineEntry['domain'] = 'assurances'
): InspectorTimelineEntry {
  return {
    kind: 'activity',
    id: `activity:${row.id}`,
    date: row.occurredAt,
    domain,
    ref: row.targetRef,
    isCurrentCase: true,
    row
  }
}

const BASE = {
  threadId: null,
  module: 'assurances' as const,
  targetRef: 'BAIL-1',
  id_bail: 'BAIL-1',
  id_lot: 'LOT-1',
  id_reclamation: null,
  id_client: 'CLI-1',
  updatedAt: null,
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  externalId: null,
  idempotencyKey: null,
  mentions: []
}

function inboundEmail(
  id: number,
  occurredAt: string,
  threadId: number | null = null
): InboundMessageActivity {
  return {
    ...BASE,
    id,
    threadId,
    type: 'message_entrant',
    author: 'locataire',
    occurredAt,
    channel: 'email',
    status: null,
    subject: 'Attestation assurance',
    content: 'Bonjour, veuillez trouver ci-joint mon attestation.',
    details: null
  }
}

function outboundMsg(
  id: number,
  occurredAt: string,
  threadId: number,
  status: OutboundMessageActivity['status'] = 'distribue',
  channel: OutboundMessageActivity['channel'] = 'sms'
): OutboundMessageActivity {
  return {
    ...BASE,
    id,
    threadId,
    type: 'message_sortant',
    author: '@agent',
    occurredAt,
    channel,
    recipient: '+33600000000',
    status,
    subject: null,
    content: 'Relance attestation',
    details: { destinataire: 'locataire' }
  }
}

function changeRow(id: number, occurredAt: string, subject: string): ChangeActivity {
  return {
    ...BASE,
    id,
    type: 'changement',
    author: '@alice',
    occurredAt,
    status: null,
    subject,
    content: null,
    details: { avant: 'a', apres: 'b' }
  }
}

describe('groupTimelineEpisodes', () => {
  test('welds an attestation analysis with its triggering inbound tenant email without dividers', () => {
    const attestation: Extract<Activity, { type: 'attestation_assurance' }> = {
      ...BASE,
      id: 10,
      type: 'attestation_assurance',
      author: '@agent',
      occurredAt: '2026-12-20T15:12:00Z',
      status: 'a_valider',
      subject: 'AXA France IARD',
      content: 'Hors périmètre MRH',
      details: {
        piece_id: 'piece-1',
        source: 'pepin',
        assureur: 'AXA France IARD',
        controles: []
      }
    }
    const email = inboundEmail(9, '2026-12-19T15:10:00Z')

    const episodes = groupTimelineEpisodes([activityEntry(attestation), activityEntry(email)])
    expect(episodes.map((e) => e.kind)).toEqual(['attestation_bundle'])
    const bundle = episodes[0]
    expect(bundle?.showDay).toBe(true)
    expect(bundle?.newDay).toBe(false)
    if (bundle?.kind === 'attestation_bundle') {
      expect(bundle.attestation.id).toBe('activity:10')
      expect(bundle.inbound.id).toBe('activity:9')
    }
  })

  test('groups consecutive messages sharing a threadId into a thread_bundle', () => {
    const sms = outboundMsg(20, '2026-12-15T09:05:00Z', 55, 'distribue', 'sms')
    const rcs = outboundMsg(19, '2026-12-15T09:02:00Z', 55, 'echoue', 'rcs')

    const episodes = groupTimelineEpisodes([
      activityEntry(changeRow(21, '2026-12-18T10:00:00Z', 'etape')),
      activityEntry(sms),
      activityEntry(rcs)
    ])

    const thread = episodes.find((e) => e.kind === 'thread_bundle')
    expect(thread).toBeDefined()
    if (thread?.kind === 'thread_bundle') {
      expect(thread.entries).toHaveLength(2)
      expect(thread.defaultCollapsed).toBe(true)
    }
  })

  test('condenses consecutive changes by the same author within 15 minutes and expands when highlighted', () => {
    const c1 = changeRow(30, '2026-12-10T14:22:00Z', 'etiquettes')
    const c2 = changeRow(29, '2026-12-10T14:20:00Z', 'etape')
    const c3 = changeRow(28, '2026-12-10T14:19:00Z', 'referents')

    const collapsed = groupTimelineEpisodes([
      activityEntry(c1),
      activityEntry(c2),
      activityEntry(c3)
    ])
    const cluster = collapsed.find((e) => e.kind === 'mutation_cluster')
    expect(cluster?.kind).toBe('mutation_cluster')
    if (cluster?.kind === 'mutation_cluster') {
      expect(cluster.entries).toHaveLength(3)
      expect(cluster.defaultExpanded).toBe(false)
    }

    const highlighted = groupTimelineEpisodes(
      [activityEntry(c1), activityEntry(c2), activityEntry(c3)],
      { highlightActivityId: 29 }
    )
    const expandedCluster = highlighted.find((e) => e.kind === 'mutation_cluster')
    if (expandedCluster?.kind === 'mutation_cluster') {
      expect(expandedCluster.defaultExpanded).toBe(true)
    }
  })

  test('deduplicates left-gutter day per calendar day and flags newDay between distinct days', () => {
    const e1 = activityEntry(changeRow(40, '2026-11-30T10:00:00Z', 'etape'))
    const e2: InspectorTimelineEntry = {
      kind: 'timeline',
      id: 'timeline:bdc-7',
      date: '2026-11-30',
      domain: 'travaux',
      ref: 'BDC-2026-0007',
      isCurrentCase: true,
      event: {
        date: '2026-11-30',
        type: 'bon_travaux.solde',
        acteur: 'erp',
        ref: 'BDC-2026-0007',
        montant_facture_ht_en_euros: 596.66
      }
    }
    const e3: InspectorTimelineEntry = {
      kind: 'timeline',
      id: 'timeline:lib',
      date: '2026-11-27',
      domain: 'baux',
      ref: 'BAIL-1',
      isCurrentCase: true,
      event: {
        date: '2026-11-27',
        type: 'bail.liberation_physique',
        acteur: 'erp',
        ref: 'BAIL-1',
        motif_fin_bail: 'conge_locataire'
      }
    }

    const episodes = groupTimelineEpisodes([e1, e2, e3])
    expect(episodes).toHaveLength(3)
    expect(episodes.map((e) => ({ showDay: e.showDay, newDay: e.newDay }))).toEqual([
      { showDay: true, newDay: false },
      { showDay: false, newDay: false },
      { showDay: true, newDay: true }
    ])
  })
})

describe('indexWorkOrderMeta', () => {
  test('extracts prestataire and contexte from bon_travaux.emis events by ref', () => {
    const entries: InspectorTimelineEntry[] = [
      {
        kind: 'timeline',
        id: 't1',
        date: '2026-11-25',
        domain: 'travaux',
        ref: 'BDC-2026-0006',
        isCurrentCase: true,
        event: {
          date: '2026-11-25',
          type: 'bon_travaux.termine',
          acteur: 'erp',
          ref: 'BDC-2026-0006',
          montant_facture_ht_en_euros: 498.44
        }
      },
      {
        kind: 'timeline',
        id: 't2',
        date: '2026-11-10',
        domain: 'travaux',
        ref: 'BDC-2026-0006',
        isCurrentCase: true,
        event: {
          date: '2026-11-10',
          type: 'bon_travaux.emis',
          acteur: 'erp',
          ref: 'BDC-2026-0006',
          nom_prestataire: 'SARL Durand',
          contexte_intervention: 'relocation',
          corps_etat: ['plomberie', 'electricite']
        }
      }
    ]
    const meta = indexWorkOrderMeta(entries)
    expect(meta.get('BDC-2026-0006')).toEqual({
      prestataire: 'SARL Durand',
      contexte: 'relocation',
      corps_etat: ['plomberie', 'electricite']
    })
  })
})
