import { describe, expect, test } from 'bun:test'

import type { InboundMessageActivity, NoteActivity } from '@pierre/shared/activities'
import type { TimelineEvent } from '@pierre/shared/timeline'

import {
  countTimelineDomains,
  domainForTimelineEvent,
  filterInspectorTimeline,
  mergeInspectorTimeline,
  toggleTimelineDomainFilter
} from './inspector-timeline'

function noteRow(partial: Partial<NoteActivity> = {}): NoteActivity {
  return {
    id: 42,
    threadId: null,
    module: 'reclamations',
    type: 'note',
    targetRef: 'REC-1',
    id_bail: 'LOC-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: 'CLI-1',
    occurredAt: '2026-06-10T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'Note test',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

function inboundRow(partial: Partial<InboundMessageActivity> = {}): InboundMessageActivity {
  return {
    id: -1,
    threadId: null,
    module: 'reclamations',
    type: 'message_entrant',
    targetRef: 'REC-1',
    id_bail: 'LOC-1',
    id_lot: 'LOT-1',
    id_reclamation: 'REC-1',
    id_client: 'CLI-1',
    occurredAt: '2026-06-01T08:00:00Z',
    updatedAt: null,
    author: 'locataire',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: null,
    status: null,
    subject: 'Réclamation REC-1',
    content: 'Fuite cuisine',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    ...partial
  }
}

describe('inspector-timeline', () => {
  test('classifies ERP events and module-scoped activities into unified business domains', () => {
    const claim: TimelineEvent = {
      date: '2026-06-01',
      type: 'reclamation.creee',
      acteur: 'erp',
      ref: 'REC-1'
    }
    const ticketNote: TimelineEvent = {
      date: '2026-06-02',
      type: 'note',
      acteur: '@alice',
      ref: 'REC-2',
      module: 'reclamations',
      id_activite: 20
    }
    const lease: TimelineEvent = {
      date: '2024-01-01',
      type: 'bail.debut',
      acteur: 'erp',
      ref: 'LOC-1'
    }
    const work: TimelineEvent = {
      date: '2026-05-01',
      type: 'commande.emise',
      acteur: 'erp',
      ref: 'BDC-1'
    }
    const ledger: TimelineEvent = {
      date: '2026-05-15',
      type: 'compte.frais',
      acteur: 'erp',
      ref: 'ECR-1'
    }
    const repaymentTask: TimelineEvent = {
      date: '2026-05-16',
      type: 'tache.termine',
      acteur: '@bob',
      ref: 'LOC-1',
      module: 'impayes',
      id_activite: 21
    }
    const app: TimelineEvent = {
      date: '2023-12-01',
      type: 'candidature.decision_caleol',
      acteur: 'erp',
      ref: 'CAND-1'
    }

    expect(domainForTimelineEvent(claim)).toBe('reclamations')
    expect(domainForTimelineEvent(ticketNote)).toBe('reclamations')
    expect(domainForTimelineEvent(lease)).toBe('baux')
    expect(domainForTimelineEvent(work)).toBe('travaux')
    expect(domainForTimelineEvent(ledger)).toBe('comptes')
    expect(domainForTimelineEvent(repaymentTask)).toBe('comptes')
    expect(domainForTimelineEvent(app)).toBe('candidatures')
  })

  test('deduplicates interactive case activities by id_activite and replaces synthetic initial reception', () => {
    const note = noteRow({
      id: 42,
      module: 'reclamations',
      targetRef: 'REC-1'
    })
    const fallback = inboundRow({
      id: -1,
      module: 'reclamations',
      targetRef: 'REC-1'
    })

    const merged = mergeInspectorTimeline({
      currentRef: 'REC-1',
      currentModule: 'reclamations',
      caseActivities: [{ id: 'activity:42', date: note.occurredAt, row: note }],
      fallbackActivity: {
        id: 'initial-reception:REC-1',
        date: '2026-06-01T08:00:00Z',
        row: fallback
      },
      timelineEvents: [
        {
          date: '2026-06-10T10:00:00Z',
          type: 'note',
          acteur: '@alice',
          ref: 'REC-1',
          module: 'reclamations',
          id_activite: 42,
          contenu: 'Note test'
        },
        {
          date: '2026-06-01T08:00:00Z',
          type: 'reclamation.creee',
          acteur: 'erp',
          ref: 'REC-1',
          message_initial: 'Fuite cuisine',
          domaine: 'technique'
        },
        {
          date: '2026-06-05T09:00:00Z',
          type: 'commande.emise',
          acteur: 'erp',
          ref: 'BDC-77'
        },
        {
          date: '2025-05-20T12:00:00Z',
          type: 'note',
          acteur: '@bob',
          ref: 'REC-9',
          module: 'reclamations',
          id_activite: 99,
          contenu: 'Note autre ticket'
        }
      ]
    })

    // 4 unique items: note#42 (interactive), reclamation.creee REC-1, commande BDC-77, note#99 (other ticket)
    expect(merged).toHaveLength(4)
    expect(merged.filter((item) => item.kind === 'activity')).toHaveLength(1)
    expect(merged.some((item) => item.id === 'initial-reception:REC-1')).toBe(false)

    const counts = countTimelineDomains(merged)
    expect(counts.reclamations).toBe(3) // note#42 + reclamation.creee + note#99 (module: 'reclamations')
    expect(counts.travaux).toBe(1)

    // Filter strictly to current ticket
    const caseOnly = filterInspectorTimeline(merged, { mode: 'case' })
    expect(caseOnly.map((item) => item.ref)).toEqual(['REC-1', 'REC-1'])

    // Multi-select filtering: reclamations + travaux
    let filter = toggleTimelineDomainFilter({ mode: 'all' }, 'reclamations')
    expect(filterInspectorTimeline(merged, filter)).toHaveLength(3)
    filter = toggleTimelineDomainFilter(filter, 'travaux')
    expect(filterInspectorTimeline(merged, filter)).toHaveLength(4)
    // Untoggling all returns to 'all'
    filter = toggleTimelineDomainFilter(filter, 'reclamations')
    filter = toggleTimelineDomainFilter(filter, 'travaux')
    expect(filter.mode).toBe('all')
  })
})
