import { describe, expect, it } from 'bun:test'

import type {
  Activity,
  ChangeActivity,
  NoteActivity,
  TaskActivity
} from '@pierre/shared/activities'
import { renderToStaticMarkup } from 'react-dom/server'

import { ActivityTimelineEvent } from '@/shared/components/timeline/activity-timeline-event'
import { TimelineStream } from '@/shared/components/timeline/timeline-envelope'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'

const base = {
  id: 1,
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: null,
  id_reclamation: null,
  id_client: 'CLI-1',
  occurredAt: '2026-08-21T10:00:00Z',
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

function noteRow(overrides: Partial<NoteActivity> = {}): NoteActivity {
  return {
    ...base,
    type: 'note',
    status: null,
    subject: null,
    content: 'Relance',
    details: null,
    ...overrides
  }
}

function renderEvent(activity: Activity) {
  return renderToStaticMarkup(
    <TimelineStream>
      <ActivityTimelineEvent
        row={activity}
        actor={parseActivityAuthor(activity.author)}
        dateTime={activity.occurredAt}
        dateLabel="21/08/2026 · 10h00"
      />
    </TimelineStream>
  )
}

describe('ActivityTimelineEvent', () => {
  it('renders a human note as a borderless stone aparté with serif prose and Swiss time gutter', () => {
    const html = renderEvent(noteRow())
    expect(html).toContain('data-timeline-row')
    expect(html).toContain('data-timeline-surface="note"')
    expect(html).toContain('data-timeline-voice="prose"')
    expect(html).toContain('a laissé une note')
    expect(html).toContain('Relance')
  })

  it('renders an @agent note with whisper cobalt AI surface', () => {
    const html = renderEvent(noteRow({ author: '@agent', content: 'Analyse automatique' }))
    expect(html).toContain('data-timeline-surface="ai"')
    expect(html).toContain('Analyse automatique')
  })

  it('renders a phase change as a lightweight Poids 1 line without a card shell', () => {
    const change: ChangeActivity = {
      ...base,
      type: 'changement',
      status: null,
      subject: 'etape',
      content: 'Échec des relances amiables.',
      details: { avant: 'amiable', apres: 'pre_contentieux' }
    }
    const html = renderEvent(change)
    expect(html).toContain('data-timeline-weight="line"')
    expect(html).not.toContain('data-timeline-surface="paper"')
    expect(html).toContain('a changé la phase')
    expect(html).toContain('amiable')
    expect(html).toContain('pre_contentieux')
    expect(html).toContain('Échec des relances amiables.')
  })

  it('renders an open task via TimelineTaskSurface without a duplicate actor header', () => {
    const task: TaskActivity = {
      ...base,
      type: 'tache',
      status: 'ouvert',
      dueOn: '2099-08-28',
      subject: 'Analyser un rejet',
      content: null,
      details: { assignes: ['@gregoire'] }
    }
    const html = renderEvent(task)
    expect(html).toContain('data-timeline-surface="paper"')
    expect(html).not.toContain('a créé une tâche')
    expect(html).toContain('Analyser un rejet')
    expect(html).toContain('Échéance 28/08/2099')
  })

  it('renders an overdue open task with the crimson overdue surface and pill', () => {
    const task: TaskActivity = {
      ...base,
      type: 'tache',
      status: 'ouvert',
      dueOn: '2020-01-01',
      subject: 'Rappeler Mme Martin',
      content: null,
      details: { assignes: ['@alice'] }
    }
    const html = renderEvent(task)
    expect(html).toContain('data-timeline-surface="overdue"')
    expect(html).toContain('En retard ·')
    expect(html).toContain('Rappeler Mme Martin')
  })

  it('collapses a reported @agent note by default', () => {
    const reported = noteRow({
      author: '@agent',
      status: 'signale',
      report: {
        by: '@alice',
        at: '2026-08-21T10:05:00Z',
        reason: 'Montant inexact'
      },
      content: 'Réponse erronée de Pierre'
    })
    const html = renderEvent(reported)
    expect(html).toContain('data-timeline-surface="muted"')
    expect(html).toContain('Réponse signalée par @alice · Montant inexact')
    expect(html).toContain('Afficher')
    expect(html).toContain('data-slot="collapsible"')
  })
})
