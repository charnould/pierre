import { describe, expect, test } from 'bun:test'

import type { NoteActivity, TaskActivity, TaskStatus } from '@pierre/shared/activities'

import {
  actionTimelineDate,
  buildActionActivity,
  listOpenActions,
  mapDoneActionForm,
  mapTodoForm,
  parseActionActivity
} from '@/shared/lib/activities/action-activity'

function taskRow({
  id,
  status,
  subject,
  dueOn = null,
  assignees = []
}: {
  id: number
  status: TaskStatus
  subject: string
  dueOn?: string | null
  assignees?: string[]
}): TaskActivity {
  const ts = `2026-08-${String(20 + id).padStart(2, '0')}T10:00:00Z`
  return {
    id,
    threadId: null,
    module: 'impayes',
    type: 'tache',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: 'CLI-1',
    occurredAt: ts,
    updatedAt: null,
    author: '@charles',
    updatedBy: null,
    dueOn,
    channel: null,
    recipient: null,
    status,
    subject,
    content: null,
    details: { assignes: assignees },
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
}

describe('action-activity', () => {
  test('mappe les formulaires de création et de réalisation', () => {
    expect(
      mapTodoForm({
        action: '',
        assignee: 'alice',
        dueOn: '2026-08-24',
        note: 'note'
      })
    ).toBeNull()
    expect(
      mapTodoForm({
        action: 'Joindre le locataire',
        assignee: 'bob@example.org',
        dueOn: '2026-08-24',
        note: 'relance'
      })
    ).toEqual({
      mode: 'planifier',
      action: 'Joindre le locataire',
      assignee: 'bob@example.org',
      dueOn: '2026-08-24',
      note: 'relance'
    })
    expect(mapDoneActionForm({ action: '', commentaire: 'appel ok' })).toBeNull()
    expect(
      mapDoneActionForm({
        action: 'Joindre le locataire',
        commentaire: 'appel ok'
      })
    ).toEqual({
      mode: 'enregistrer',
      action: 'Joindre le locataire',
      resultat: 'appel ok'
    })
  })

  test('construit une tâche ouverte avec assigné normalisé et échéance', () => {
    const activity = buildActionActivity('impayes', 'LOC-1', {
      mode: 'planifier',
      action: 'Contacter le garant',
      assignee: 'alice@example.org',
      dueOn: '2026-08-30',
      note: 'Le garant est joignable le matin.'
    })

    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'tache',
      status: 'ouvert',
      subject: 'Contacter le garant',
      dueOn: '2026-08-30',
      assignees: ['@alice'],
      content: 'Le garant est joignable le matin.'
    })
  })

  test('construit une tâche déjà réalisée', () => {
    const activity = buildActionActivity('impayes', 'LOC-1', {
      mode: 'enregistrer',
      action: 'Contacter le garant',
      resultat: 'Garant joint'
    })
    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'tache',
      status: 'termine',
      subject: 'Contacter le garant',
      result: 'Garant joint'
    })
  })

  test('filtre les tâches ouvertes et trie par échéance', () => {
    const later = taskRow({
      id: 1,
      status: 'ouvert',
      subject: 'Plus tard',
      dueOn: '2026-09-10'
    })
    const sooner = taskRow({
      id: 2,
      status: 'ouvert',
      subject: 'Plus tôt',
      dueOn: '2026-08-25'
    })
    const completed = taskRow({
      id: 3,
      status: 'termine',
      subject: 'Déjà faite'
    })

    expect(listOpenActions([later, sooner, completed]).map((item) => item.row.subject)).toEqual([
      'Plus tôt',
      'Plus tard'
    ])
  })

  test('parse le statut et le créateur de la tâche', () => {
    const created = taskRow({
      id: 4,
      status: 'ouvert',
      subject: 'Analyser le rejet'
    })
    expect(parseActionActivity(created)).toMatchObject({
      event: 'tache',
      state: 'ouvert',
      createdBy: '@charles'
    })
    const note: NoteActivity = {
      id: 5,
      threadId: null,
      module: 'impayes',
      type: 'note',
      targetRef: 'LOC-1',
      id_bail: 'LOC-1',
      id_lot: null,
      id_reclamation: null,
      id_client: 'CLI-1',
      occurredAt: '2026-08-24T10:00:00Z',
      updatedAt: null,
      author: '@charles',
      updatedBy: null,
      dueOn: null,
      channel: null,
      recipient: null,
      status: null,
      subject: null,
      content: 'Une note',
      details: null,
      mentions: [],
      idempotencyKey: null,
      externalId: null
    }
    expect(parseActionActivity(note)).toBeNull()
  })

  test('date chaque événement avec la date de sa ligne', () => {
    const row = taskRow({
      id: 7,
      status: 'termine',
      subject: 'Analyser le dossier'
    })
    expect(actionTimelineDate(row)).toBe(row.occurredAt)
  })
})
