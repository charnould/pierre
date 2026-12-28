import { describe, expect, test } from 'bun:test'

import type { NoteActivity, OutboundMessageActivity, TaskActivity } from '@pierre/shared/activities'

import {
  buildRepaymentTimeline,
  computeMovementBalances,
  finalMovementBalance,
  mapLedgerMovementToEntry,
  mapNotificationToEntry,
  movementAmountLabel,
  movementCategoryLabel,
  movementOnOrAfterPeriod
} from './build-repayment-timeline'

const baseActivity = {
  id: 1,
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: 'LOT-1',
  id_reclamation: null,
  id_client: 'CLI-1',
  occurredAt: '2026-06-10T14:00:00Z',
  updatedAt: null,
  author: '@cdubois',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  mentions: [],
  idempotencyKey: null,
  externalId: null
}

function sampleNote(overrides: Partial<NoteActivity> = {}): NoteActivity {
  return {
    ...baseActivity,
    type: 'note',
    status: null,
    subject: null,
    content: 'Relance effectuée @amartin',
    details: null,
    ...overrides
  }
}

/** Open debt episode starting April 2026 (first unpaid). */
const openDebtMovements = [
  {
    exigible_le: '2026-04-05T09:00:00',
    variation_dette_ttc_en_euros: 500,
    categorie_ecriture: 'loyer_principal'
  },
  {
    exigible_le: '2026-05-05T09:00:00',
    variation_dette_ttc_en_euros: 500,
    categorie_ecriture: 'loyer_principal'
  },
  {
    exigible_le: '2026-06-05T09:00:00',
    variation_dette_ttc_en_euros: 500,
    categorie_ecriture: 'loyer_principal'
  },
  {
    exigible_le: '2026-06-12T11:00:00',
    variation_dette_ttc_en_euros: -200,
    categorie_ecriture: 'encaissement_locataire'
  }
]

describe('mapLedgerMovementToEntry', () => {
  test('maps movement fields', () => {
    const entry = mapLedgerMovementToEntry({
      exigible_le: '2026-06-05T09:00:00',
      variation_dette_ttc_en_euros: 500,
      categorie_ecriture: 'loyer_principal'
    })
    expect(entry.source).toBe('movement')
    expect(entry.id).toBe('movement:2026-06-05T09:00:00:500')
    expect(entry.date).toBe('2026-06-05T09:00:00')
  })
})

describe('movementCategoryLabel', () => {
  test('returns known label', () => {
    expect(movementCategoryLabel('loyer_principal')).toBe('Loyer principal')
  })

  test('humanizes unknown category', () => {
    expect(movementCategoryLabel('custom_categorie')).toBe('custom categorie')
  })
})

describe('movementAmountLabel', () => {
  test('formats signed amounts', () => {
    expect(movementAmountLabel({ variation_dette_ttc_en_euros: 500 })).toMatch(/^\+/)
    expect(movementAmountLabel({ variation_dette_ttc_en_euros: -200 })).toMatch(/^[−-]/)
    expect(movementAmountLabel({})).toBeNull()
  })
})

describe('movementOnOrAfterPeriod', () => {
  test('includes movements from the unpaid month onward', () => {
    expect(movementOnOrAfterPeriod({ exigible_le: '2026-04-05T09:00:00' }, '2026-04')).toBe(true)
    expect(movementOnOrAfterPeriod({ exigible_le: '2026-03-31T09:00:00' }, '2026-04')).toBe(false)
  })
})

describe('buildRepaymentTimeline', () => {
  test('keeps activities when there is no debt episode', () => {
    expect(buildRepaymentTimeline([], [sampleNote()]).map((item) => item.id)).toEqual([
      'activity:1'
    ])
    expect(
      buildRepaymentTimeline(
        [
          {
            exigible_le: '2026-01-05T09:00:00',
            variation_dette_ttc_en_euros: 100
          },
          {
            exigible_le: '2026-01-10T09:00:00',
            variation_dette_ttc_en_euros: -100
          }
        ],
        [sampleNote()],
        { currentBalance: 0 }
      ).map((item) => item.id)
    ).toEqual(['activity:1'])
  })

  test('keeps outbound messages with their embedded delivery status history', () => {
    const sent: OutboundMessageActivity = {
      ...baseActivity,
      id: 10,
      type: 'message_sortant',
      status: 'lu',
      channel: 'email',
      recipient: 'loc@exemple.fr',
      occurredAt: '2026-06-10T10:00:00Z',
      subject: 'Relance',
      content: 'Bonjour',
      details: {
        destinataire: 'locataire',
        historique_statuts: [
          { statut: 'distribue', date_heure: '2026-06-10T11:00:00Z' },
          { statut: 'lu', date_heure: '2026-06-10T12:00:00Z' }
        ]
      }
    }
    const failed: OutboundMessageActivity = {
      ...baseActivity,
      id: 20,
      type: 'message_sortant',
      status: 'echoue',
      channel: 'rcs',
      recipient: '+33600000000',
      occurredAt: '2026-06-09T10:00:00Z',
      subject: null,
      content: 'Bonjour',
      details: {
        destinataire: 'locataire',
        motif_echec: 'Destinataire inconnu'
      }
    }
    const items = buildRepaymentTimeline([], [failed, sent])

    expect(items.map((item) => item.id)).toEqual(['activity:10', 'activity:20'])
  })

  test('merges and sorts DESC by date within the unpaid episode', () => {
    const items = buildRepaymentTimeline(openDebtMovements, [
      sampleNote({ id: 10, occurredAt: '2026-06-13T10:00:00Z' })
    ])

    expect(items[0]?.source).toBe('activity')
    expect(items.some((item) => item.id === 'movement:2026-04-05T09:00:00:500')).toBe(true)
  })

  test('keeps every note as its own L1 entry by date', () => {
    const items = buildRepaymentTimeline(openDebtMovements, [
      sampleNote({ id: 10, occurredAt: '2026-06-13T10:00:00Z' }),
      sampleNote({
        id: 11,
        occurredAt: '2026-06-13T11:00:00Z',
        content: 'Réponse @amartin'
      })
    ])

    expect(items.some((item) => item.id === 'activity:11')).toBe(true)
    expect(items.some((item) => item.id === 'activity:10')).toBe(true)
    const later = items.find((item) => item.id === 'activity:11')
    const root = items.find((item) => item.id === 'activity:10')
    expect(later && root && items.indexOf(later) < items.indexOf(root)).toBe(true)
  })

  test('excludes movements before firstUnpaidPeriod but keeps earlier activities', () => {
    const priorSettled = [
      {
        exigible_le: '2025-01-05T09:00:00',
        variation_dette_ttc_en_euros: 100
      },
      {
        exigible_le: '2025-01-20T09:00:00',
        variation_dette_ttc_en_euros: -100
      },
      ...openDebtMovements
    ]
    const items = buildRepaymentTimeline(priorSettled, [
      sampleNote({ id: 1, occurredAt: '2025-01-10T10:00:00Z' }),
      sampleNote({ id: 2, occurredAt: '2026-06-10T10:00:00Z' })
    ])

    expect(items.some((item) => item.id === 'movement:2025-01-05T09:00:00:100')).toBe(false)
    expect(items.some((item) => item.id === 'movement:2025-01-20T09:00:00:-100')).toBe(false)
    expect(items.some((item) => item.id === 'movement:2026-04-05T09:00:00:500')).toBe(true)
    expect(items.some((item) => item.id === 'activity:1')).toBe(true)
    expect(items.some((item) => item.id === 'activity:2')).toBe(true)
  })

  test('keeps balanceAfter from full history when older movements are hidden', () => {
    const priorSettled = [
      {
        exigible_le: '2025-01-05T09:00:00',
        variation_dette_ttc_en_euros: 100
      },
      {
        exigible_le: '2025-01-20T09:00:00',
        variation_dette_ttc_en_euros: -100
      },
      ...openDebtMovements
    ]
    const items = buildRepaymentTimeline(priorSettled, [])
    const firstVisible = items.find((item) => item.id === 'movement:2026-04-05T09:00:00:500')
    expect(firstVisible?.source).toBe('movement')
    if (firstVisible?.source === 'movement') {
      // Full history settled to 0 before April, so April loyer → 500
      expect(firstVisible.balanceAfter).toBe(500)
    }
  })

  test('mapNotificationToEntry prefixes id', () => {
    const entry = mapNotificationToEntry(sampleNote({ id: 42 }))
    expect(entry.id).toBe('activity:42')
  })

  test('range un courriel importé sur sa date d’occurrence', () => {
    const imported: OutboundMessageActivity = {
      ...baseActivity,
      id: 9,
      type: 'message_sortant',
      status: 'importe',
      channel: 'email',
      recipient: 'loc@exemple.fr',
      occurredAt: '2026-08-27T12:00:00Z',
      subject: 'Relance',
      content: 'Bonjour',
      details: { destinataire: 'locataire' }
    }
    const entry = mapNotificationToEntry(imported)
    expect(entry.date).toBe('2026-08-27T12:00:00Z')
  })

  test('attaches running balance to movement entries', () => {
    const items = buildRepaymentTimeline(
      [
        {
          exigible_le: '2026-06-05T09:00:00',
          variation_dette_ttc_en_euros: 300,
          categorie_ecriture: 'loyer_principal'
        },
        {
          exigible_le: '2026-06-12T11:00:00',
          variation_dette_ttc_en_euros: -100,
          categorie_ecriture: 'encaissement_locataire'
        }
      ],
      []
    )

    const newest = items.find(
      (item) => item.source === 'movement' && item.id === 'movement:2026-06-12T11:00:00:-100'
    )
    const oldest = items.find(
      (item) => item.source === 'movement' && item.id === 'movement:2026-06-05T09:00:00:300'
    )

    expect(newest?.source).toBe('movement')
    if (newest?.source === 'movement') {
      expect(newest.balanceAfter).toBe(200)
      expect(newest.balanceDelta).toBe(-100)
    }
    if (oldest?.source === 'movement') {
      expect(oldest.balanceAfter).toBe(300)
      expect(oldest.balanceDelta).toBeNull()
    }
  })

  test('finalMovementBalance matches last running total', () => {
    expect(finalMovementBalance(openDebtMovements)).toBe(1300)
  })

  test('gives colliding ID-less movements stable unique keys without changing their order', () => {
    const first = {
      exigible_le: '2026-06-05T09:00:00',
      variation_dette_ttc_en_euros: 100,
      categorie_ecriture: 'loyer_principal'
    }
    const second = {
      exigible_le: '2026-06-05T09:00:00',
      variation_dette_ttc_en_euros: 100,
      categorie_ecriture: 'charges'
    }

    const firstBuild = buildRepaymentTimeline([first, second], [], {
      currentBalance: 200
    })
    const secondBuild = buildRepaymentTimeline([first, second], [], {
      currentBalance: 200
    })

    expect(firstBuild.map((item) => item.id)).toEqual(secondBuild.map((item) => item.id))
    expect(new Set(firstBuild.map((item) => item.id)).size).toBe(2)
    expect(firstBuild.map((item) => item.source === 'movement' && item.row)).toEqual([
      first,
      second
    ])
    expect(
      firstBuild.map((item) => (item.source === 'movement' ? item.balanceAfter : null))
    ).toEqual([100, 200])
  })
})

describe('computeMovementBalances', () => {
  test('cumulates montants in chronological order', () => {
    const balances = computeMovementBalances([
      { exigible_le: '2026-06-12', variation_dette_ttc_en_euros: -100 },
      { exigible_le: '2026-06-05', variation_dette_ttc_en_euros: 300 }
    ])

    expect(balances.get('movement:2026-06-05:300')).toEqual({
      balanceAfter: 300,
      balanceDelta: null
    })
    expect(balances.get('movement:2026-06-12:-100')).toEqual({
      balanceAfter: 200,
      balanceDelta: -100
    })
  })

  test('cumule dans l’ordre des dates comptables ISO', () => {
    const balances = computeMovementBalances([
      { exigible_le: '2024-01-05', variation_dette_ttc_en_euros: 100 },
      { exigible_le: '2024-02-28', variation_dette_ttc_en_euros: -40 },
      { exigible_le: '2024-03-10', variation_dette_ttc_en_euros: 25 }
    ])

    expect(balances.get('movement:2024-01-05:100')).toEqual({
      balanceAfter: 100,
      balanceDelta: null
    })
    expect(balances.get('movement:2024-02-28:-40')).toEqual({
      balanceAfter: 60,
      balanceDelta: -40
    })
    expect(balances.get('movement:2024-03-10:25')).toEqual({
      balanceAfter: 85,
      balanceDelta: 25
    })
  })

  test('solde un paiement intégral malgré la dérive flottante', () => {
    const balances = computeMovementBalances([
      { exigible_le: '2024-01-05', variation_dette_ttc_en_euros: 199.09 },
      { exigible_le: '2024-02-05', variation_dette_ttc_en_euros: 645.97 },
      { exigible_le: '2024-03-13', variation_dette_ttc_en_euros: -845.06 }
    ])

    expect(balances.get('movement:2024-02-05:645.97')?.balanceAfter).toBe(845.06)
    expect(balances.get('movement:2024-03-13:-845.06')?.balanceAfter).toBe(0)
  })
})

describe('buildRepaymentTimeline — ordre chronologique', () => {
  const movements = [
    { exigible_le: '2024-01-05', variation_dette_ttc_en_euros: 100 },
    { exigible_le: '2024-02-28', variation_dette_ttc_en_euros: -40 },
    { exigible_le: '2024-03-10', variation_dette_ttc_en_euros: 25 }
  ]

  test('range les mouvements du plus récent au plus ancien', () => {
    const items = buildRepaymentTimeline(movements, [])

    expect(items.map((item) => item.id)).toEqual([
      'movement:2024-03-10:25',
      'movement:2024-02-28:-40',
      'movement:2024-01-05:100'
    ])
  })

  test('affiche le solde après le paiement de février à 60 €', () => {
    const february = buildRepaymentTimeline(movements, []).find(
      (item) => item.id === 'movement:2024-02-28:-40'
    )

    expect(february?.source).toBe('movement')
    if (february?.source === 'movement') {
      expect(february.balanceAfter).toBe(60)
    }
  })

  test('entrelace une notification ISO et des mouvements datés en ISO', () => {
    const items = buildRepaymentTimeline(movements, [
      sampleNote({ id: 10, occurredAt: '2024-02-14T10:00:00Z' })
    ])

    expect(items.map((item) => item.id)).toEqual([
      'movement:2024-03-10:25',
      'movement:2024-02-28:-40',
      'activity:10',
      'movement:2024-01-05:100'
    ])
  })
})

describe('buildRepaymentTimeline open actions', () => {
  test('conserve tous les événements tache dans la timeline', () => {
    const openTask: TaskActivity = {
      ...baseActivity,
      id: 20,
      type: 'tache',
      status: 'ouvert',
      dueOn: '2026-08-25',
      subject: 'Appeler le locataire',
      content: null,
      details: { assignes: ['@alice'] }
    }
    const doneTask: TaskActivity = {
      ...baseActivity,
      id: 21,
      type: 'tache',
      status: 'termine',
      subject: 'Analyser le dossier',
      content: null,
      details: { assignes: [] }
    }
    const items = buildRepaymentTimeline(openDebtMovements, [openTask, doneTask])

    expect(items.filter((item) => item.source === 'activity').map((item) => item.id)).toEqual([
      'activity:21',
      'activity:20'
    ])
  })
})
