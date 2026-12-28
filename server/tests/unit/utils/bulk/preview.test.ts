import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  type BulkOperationDefinition,
  emptyBulkOperationDefinition
} from '../../../../../shared/bulk-operations'
import { previewMessage, previewQuery } from '../../../../utils/bulk/preview'
import { selectFallbackRoute } from '../../../../utils/bulk/route-policy'
import { insertContactIfAbsent } from '../../../../utils/contacts'
import { withTestDatastore } from '../../../helpers/with-test-datastore'

withTestDatastore('bulk_operations_preview', {
  scope: 'each',
  afterInit: (p) => {
    const db = new Database(p.database)
    db.run(`
      CREATE TABLE ecritures_locataires (
        id_bail TEXT, exigible_le TEXT, variation_dette_ttc_en_euros REAL
      )
    `)
    db.run(`
      CREATE TABLE baux (
        id_bail TEXT, id_client TEXT, id_lot_principal TEXT, noms_titulaires TEXT,
        emails_titulaires TEXT, telephones_titulaires TEXT
      )
    `)
    db.run(`
      CREATE TABLE patrimoine (
        id_lot TEXT, id_bail_occupant TEXT, adresse_voie TEXT,
        loyer_mensuel_hors_charges_en_euros REAL, charges_mensuelles_en_euros REAL
      )
    `)
    db.run(
      `INSERT INTO ecritures_locataires VALUES
        ('RCS', '2026-01-01', 100),
        ('EMAIL', '2026-01-01', 50),
        ('NONE', '2026-01-01', 20)`
    )
    db.run(
      `INSERT INTO lease_balances VALUES
        ('RCS', 10000),
        ('EMAIL', 5000),
        ('NONE', 2000)`
    )
    db.run(
      `INSERT INTO baux VALUES
        ('RCS', 'C1', 'L1', 'Ada', 'ada@example.org', '+33611111111'),
        ('EMAIL', 'C2', 'L2', 'Bob', 'bob@example.org', NULL),
        ('NONE', 'C3', 'L3', 'Eve', NULL, NULL)`
    )
    db.run(
      `INSERT INTO patrimoine VALUES
        ('L1', 'RCS', '1 rue A', 80, 20),
        ('L2', 'EMAIL', '2 rue B', 80, 20),
        ('L3', 'NONE', NULL, 80, 20)`
    )
    insertContactIfAbsent(db, '+33611111111', 'rcs_compatible')
    insertContactIfAbsent(db, 'ada@example.org', 'ok')
    insertContactIfAbsent(db, 'bob@example.org', 'ok')
    db.close()
  }
})

function fallback(): BulkOperationDefinition {
  return {
    ...emptyBulkOperationDefinition(),
    delivery: {
      kind: 'fallback',
      steps: [
        {
          medium: 'rcs',
          action: 'RCS',
          body: 'Bonjour {{nom}}',
          placeholderBindings: { nom: 'noms_titulaires' }
        },
        {
          medium: 'email',
          action: 'Courriel',
          subject: 'Relance {{id}}',
          body: 'Bonjour {{nom}}',
          placeholderBindings: { id: 'id_bail', nom: 'noms_titulaires' }
        }
      ]
    }
  }
}

describe('bulk preview', () => {
  it('resolves fallback routes without copying content into rows', () => {
    const preview = previewQuery({ definition: fallback() })
    expect(preview.rows.find((row) => row.id_bail === 'RCS')?.route).toEqual({
      kind: 'fallback',
      medium: 'rcs',
      stepIndex: 0
    })
    expect(preview.rows.find((row) => row.id_bail === 'EMAIL')?.route).toEqual({
      kind: 'fallback',
      medium: 'email',
      stepIndex: 1
    })
    expect(preview.rows.find((row) => row.id_bail === 'EMAIL')?.skippedSteps[0]).toEqual({
      medium: 'rcs',
      stepIndex: 0,
      reasons: [{ code: 'missing_destination' }]
    })
    expect(preview.rows.find((row) => row.id_bail === 'NONE')?.route).toBeNull()
  })

  it('uses the same route policy for preview and execution', () => {
    const definition = fallback()
    const preview = previewQuery({ definition })
    if (definition.delivery.kind !== 'fallback') throw new Error('fallback attendu')
    for (const row of preview.rows) {
      const executionSelection = selectFallbackRoute(row, definition.delivery.steps)
      expect(row.route).toEqual(executionSelection.route)
      expect(executionSelection.skippedSteps).toEqual(row.skippedSteps)
    }
  })

  it('renders inline text through explicit bindings', async () => {
    const result = await previewMessage({
      definition: fallback(),
      id_bail: 'EMAIL'
    })
    expect(result).toMatchObject({
      kind: 'text',
      medium: 'email',
      subject: 'Relance EMAIL',
      rendered: 'Bonjour Bob'
    })
  })

  it('requires RCS compatibility and renders any rich node recursively', async () => {
    const definition: BulkOperationDefinition = {
      ...emptyBulkOperationDefinition(),
      delivery: {
        kind: 'rich_rcs',
        action: 'Relancer',
        replyTimeoutHours: 72,
        placeholderBindings: { nom: 'noms_titulaires' },
        nodes: [
          {
            id: 'message_1',
            body: 'Bonjour {{nom}}',
            richContent: {
              conversation: [
                {
                  text: 'Bonjour {{nom}}',
                  suggestions: [{ action: 'Reply', label: 'Suite', postbackdata: 'suite' }]
                }
              ]
            },
            transitions: { suite: 'message_2' }
          },
          {
            id: 'message_2',
            body: 'Suite pour {{nom}}',
            richContent: { conversation: [{ text: 'Suite {{nom}}' }] },
            transitions: {}
          }
        ]
      }
    }
    expect(previewQuery({ definition }).totals).toEqual({
      total: 3,
      eligible: 1,
      noUsableRoute: 2,
      channels: { rcs: 1 }
    })
    const page = previewQuery({ definition, offset: 2 })
    expect(page.rows).toHaveLength(1)
    expect(page.totals.total).toBe(3)
    expect(page.offset).toBe(2)
    const result = await previewMessage({
      definition,
      id_bail: 'RCS',
      nodeId: 'message_2'
    })
    expect(result).toMatchObject({
      kind: 'rich_rcs',
      nodeId: 'message_2',
      body: 'Suite pour Ada',
      richContent: { conversation: [{ text: 'Suite Ada' }] }
    })
  })
})
