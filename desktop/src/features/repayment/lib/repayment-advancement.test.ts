import { beforeEach, describe, expect, test } from 'bun:test'

import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type {
  ChangeActivity,
  NoteActivity,
  TaskActivity,
  TaskStatus
} from '@/shared/types/activities'

import { sortRepaymentActivitiesDesc } from './repayment-activity-order'
import {
  deriveRepaymentAdvancement,
  deriveRepaymentAdvancementFromSorted,
  deriveRepaymentGestionnaire,
  deriveRepaymentGestionnaireFromSorted
} from './repayment-advancement'

const base = {
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: null,
  id_reclamation: null,
  id_client: null,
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

function noteRow(id: number, occurredAt: string, content: string): NoteActivity {
  return {
    ...base,
    id,
    occurredAt,
    type: 'note',
    status: null,
    subject: null,
    content,
    details: null
  }
}

function changeRow(
  id: number,
  occurredAt: string,
  subject: 'etape' | 'referents',
  avant: string | string[] | null,
  apres: string | string[] | null
): ChangeActivity {
  return {
    ...base,
    id,
    occurredAt,
    type: 'changement',
    status: null,
    subject,
    content: null,
    details: { avant, apres }
  }
}

function taskRow(
  id: number,
  occurredAt: string,
  subject: string,
  status: TaskStatus = 'termine'
): TaskActivity {
  return {
    ...base,
    id,
    occurredAt,
    type: 'tache',
    status,
    subject,
    content: null,
    details: { assignes: [] }
  }
}

describe('deriveRepaymentAdvancement', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  test('ignore les champs ressemblants portés par une note', () => {
    expect(
      deriveRepaymentAdvancement([
        noteRow(1, '2026-06-12T12:00:00Z', 'action: relance, phase: amiable')
      ])
    ).toEqual({ bucket: null, action: null })
  })

  test('lit la phase et la dernière action réalisée', () => {
    expect(
      deriveRepaymentAdvancement([
        changeRow(1, '2026-06-10T10:00:00Z', 'etape', 'Non traités', 'Recouvrement amiable'),
        taskRow(2, '2026-06-11T11:00:00Z', 'Joindre le locataire', 'termine'),
        changeRow(3, '2026-06-09T09:00:00Z', 'etape', 'Recouvrement amiable', 'Contentieux')
      ])
    ).toEqual({ bucket: 'Recouvrement amiable', action: 'Joindre le locataire' })
  })

  test('FromSorted égale le wrapper après tri canonique', () => {
    const unsorted = [
      changeRow(1, '2026-06-10T10:00:00Z', 'etape', 'Non traités', 'Recouvrement amiable'),
      taskRow(2, '2026-06-11T11:00:00Z', 'Joindre le locataire', 'termine'),
      changeRow(3, '2026-06-09T09:00:00Z', 'etape', 'Recouvrement amiable', 'Contentieux')
    ]

    expect(deriveRepaymentAdvancementFromSorted(sortRepaymentActivitiesDesc(unsorted))).toEqual(
      deriveRepaymentAdvancement(unsorted)
    )
  })

  test('ignore les valeurs invalides et tâches non terminées', () => {
    expect(
      deriveRepaymentAdvancement([
        changeRow(1, '2026-06-10T10:00:00Z', 'etape', null, 'inconnu'),
        taskRow(2, '2026-06-11T11:00:00Z', 'Relancer', 'ouvert')
      ])
    ).toEqual({ bucket: null, action: null })
  })
})

describe('deriveRepaymentGestionnaire', () => {
  test('retourne null sans affectation', () => {
    expect(deriveRepaymentGestionnaire([])).toEqual({ handle: null, login: null })
  })

  test('lit la dernière affectation', () => {
    expect(
      deriveRepaymentGestionnaire([
        changeRow(1, '2026-06-10T10:00:00Z', 'referents', null, ['@old']),
        changeRow(2, '2026-06-11T11:00:00Z', 'referents', ['@old'], ['@cdubois'])
      ])
    ).toEqual({ handle: '@cdubois', login: 'cdubois' })
  })

  test('FromSorted égale le wrapper après tri canonique', () => {
    const unsorted = [
      changeRow(1, '2026-06-10T10:00:00Z', 'referents', null, ['@old']),
      changeRow(2, '2026-06-11T11:00:00Z', 'referents', ['@old'], ['@cdubois'])
    ]

    expect(deriveRepaymentGestionnaireFromSorted(sortRepaymentActivitiesDesc(unsorted))).toEqual(
      deriveRepaymentGestionnaire(unsorted)
    )
  })
})

describe('sortRepaymentActivitiesDesc', () => {
  test('ordonne par date puis id, les plus récents d’abord', () => {
    const older = noteRow(2, '2026-06-10T10:00:00Z', '')
    const newerLowId = noteRow(1, '2026-06-11T11:00:00Z', '')
    const newerHighId = noteRow(3, '2026-06-11T11:00:00Z', '')

    expect(
      sortRepaymentActivitiesDesc([older, newerLowId, newerHighId]).map((row) => row.id)
    ).toEqual([3, 1, 2])
  })

  test('ne mute pas le tableau d’entrée', () => {
    const first = noteRow(1, '2026-06-10T10:00:00Z', '')
    const second = noteRow(2, '2026-06-11T11:00:00Z', '')
    const input = [first, second]

    sortRepaymentActivitiesDesc(input)

    expect(input).toEqual([first, second])
    expect(input[0]).toBe(first)
    expect(input[1]).toBe(second)
  })
})
