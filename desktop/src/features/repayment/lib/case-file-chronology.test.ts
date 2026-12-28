import { describe, expect, test } from 'bun:test'

import type { Activity, ChangeActivity, TaskActivity } from '@pierre/shared/activities'
import { emptyRepaymentCaseFile } from '@pierre/shared/repayment-case-file'

import {
  chronologyFromActivities,
  prepareChronologyForSave,
  sortChronology,
  toDocumentChronologyRows
} from './case-file-chronology'

function entry(key: string, date: string, origin: number, editable = true) {
  return {
    key,
    origin,
    editable,
    item: {
      kind: 'action' as const,
      action: 'Visiter à domicile',
      date_realisation: date,
      commentaire: null
    }
  }
}

const baseActivity = {
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: null,
  id_reclamation: null,
  id_client: 'CLI-1',
  updatedAt: null,
  author: '@alice',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  externalId: null,
  idempotencyKey: null,
  mentions: []
}

describe('case file chronology', () => {
  test('trie du plus ancien au plus récent et garde l’ordre d’insertion à date égale', () => {
    expect(
      sortChronology([
        entry('b', '2026-02-01', 2),
        entry('a', '2026-01-01', 1),
        entry('c', '2026-02-01', 3)
      ]).map((row) => row.key)
    ).toEqual(['a', 'b', 'c'])
  })

  test('reconstruit les actions du plan et fige le reste du dossier', () => {
    const caseFile = emptyRepaymentCaseFile()
    caseFile.chronologie = [
      {
        realisee_le: '2026-04-02',
        libelle_action: 'Saisir la CTESI',
        commentaire: 'Envoyé'
      }
    ]
    const task: TaskActivity = {
      ...baseActivity,
      id: 5,
      type: 'tache',
      status: 'termine',
      occurredAt: '2026-02-01T09:00:00Z',
      subject: 'Joindre le locataire',
      content: null,
      details: { assignes: [] }
    }
    const phaseChange: ChangeActivity = {
      ...baseActivity,
      id: 6,
      type: 'changement',
      status: null,
      occurredAt: '2026-02-15T12:00:00Z',
      subject: 'etape',
      content: 'Accord oral',
      details: { avant: 'Non traités', apres: 'Amiable' }
    }
    const rows = chronologyFromActivities(caseFile, [task, phaseChange] satisfies Activity[])

    expect(rows).toEqual([
      {
        key: 'task:5',
        origin: 5,
        editable: false,
        item: {
          kind: 'action',
          action: 'Joindre le locataire',
          date_realisation: '2026-02-01',
          commentaire: null
        }
      },
      {
        key: 'phase:6',
        origin: 6,
        editable: false,
        before: 'Non traités',
        item: {
          kind: 'phase',
          phase: 'Amiable',
          date_realisation: '2026-02-15',
          commentaire: 'Accord oral'
        }
      },
      {
        key: 'case-file-action:0:2026-04-02',
        origin: 0,
        editable: true,
        item: {
          kind: 'action',
          action: 'Saisir la CTESI',
          date_realisation: '2026-04-02',
          commentaire: 'Envoyé'
        }
      }
    ])

    expect(toDocumentChronologyRows(rows)).toEqual([
      {
        key: 'task:5',
        kind: 'action',
        label: 'Joindre le locataire',
        date: '2026-02-01',
        commentaire: null
      },
      {
        key: 'phase:6',
        kind: 'phase',
        label: 'Amiable',
        date: '2026-02-15',
        commentaire: 'Accord oral'
      },
      {
        key: 'case-file-action:0:2026-04-02',
        kind: 'action',
        label: 'Saisir la CTESI',
        date: '2026-04-02',
        commentaire: 'Envoyé'
      }
    ])
  })

  test('prépare les entrées éditables pour la sauvegarde', () => {
    const prepared = prepareChronologyForSave([
      {
        key: 'task:5',
        origin: 5,
        editable: false,
        item: {
          kind: 'action',
          action: 'Déjà enregistrée',
          date_realisation: '2026-02-01',
          commentaire: null
        }
      },
      {
        key: 'new-action',
        origin: 1,
        editable: true,
        item: {
          kind: 'action',
          action: '  Saisir la CTESI ',
          date_realisation: '2026-04-02',
          commentaire: '  Envoyé '
        }
      },
      {
        key: 'new-phase',
        origin: 2,
        editable: true,
        item: {
          kind: 'phase',
          phase: ' Amiable ',
          date_realisation: '2026-03-10',
          commentaire: ' Accord oral '
        }
      }
    ])
    expect(prepared).toEqual({
      ok: true,
      actions: [
        {
          realisee_le: '2026-04-02',
          libelle_action: 'Saisir la CTESI',
          commentaire: 'Envoyé'
        }
      ],
      historicalStages: [
        {
          etape: 'Amiable',
          date: '2026-03-10',
          note: 'Accord oral'
        }
      ]
    })
  })
})
