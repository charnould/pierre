import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { emptyRepaymentCaseFile } from '../../../../shared/repayment-case-file'
import { create_activity, create_trusted_activity } from '../../../utils/activities/write'
import { import_rows } from '../../../utils/knowledge/sqlite-table-import'
import {
  get_ledger_column_facets,
  list_ledger_balances,
  list_ledger_movements
} from '../../../utils/ledger/query'
import { LedgerPaginationQuery, LedgerQueryError } from '../../../utils/ledger/schema'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('ledger_query', { scope: 'each' })

const seed = async (
  movements: Record<string, unknown>[],
  baux: Record<string, unknown>[] = [],
  patrimoine: Record<string, unknown>[] = []
): Promise<void> => {
  const db = new Database(datastorePaths().database)
  try {
    await import_rows(db, 'comptes', movements)
    if (baux.length > 0) await import_rows(db, 'baux', baux)
    if (patrimoine.length > 0) await import_rows(db, 'patrimoine', patrimoine)
  } finally {
    db.close()
  }
}

const movement = (
  idLocataire: string,
  amount: unknown,
  date: string,
  extra: Record<string, unknown> = {}
) => ({
  id_client: `CLIENT-${idLocataire}`,
  id_locataire: idLocataire,
  montant_en_euros: amount,
  date_exigibilite: date,
  date_extraction: '2030-01-31',
  ...extra
})

describe('ledger SQL queries', () => {
  it('aggregates positive balances by dossier and uses the latest movement', async () => {
    await seed(
      [
        movement('LOC-1', 500, '2030-01-01', { id_lot: 'LOT-1', categorie: 'loyer' }),
        movement('LOC-1', -100, '2030-01-12', { id_lot: 'LOT-1', categorie: 'paiement' }),
        movement('LOC-2', 100, '2030-01-01'),
        movement('LOC-2', -100, '2030-01-02')
      ],
      [
        {
          id_client: 'CLIENT-LOC-1',
          id_locataire: 'LOC-1',
          id_lot: 'LOT-1',
          debut_bail: '2029-01-01'
        }
      ],
      [
        {
          id_lot: 'LOT-1',
          id_locataire: 'LOC-1',
          loyer_mensuel_hors_charges_en_euros: 650,
          charges_mensuelles_en_euros: 150
        }
      ]
    )

    const result = list_ledger_balances({
      ...LedgerPaginationQuery.parse({}),
      filters: {}
    })

    expect(result.data).toEqual([
      expect.objectContaining({
        id_locataire: 'LOC-1',
        solde_locataire: 400,
        categorie: 'paiement',
        statut: 'client',
        ratio_dette_loyer: 0.5,
        debut_bail: '2029-01-01'
      })
    ])
    expect(result.meta).toMatchObject({ total: 1, snapshotDate: '2030-01-31' })
  })

  it('aggregates French money exactly to cents and ignores invalid values', async () => {
    await seed([
      movement('LOC-1', '199,09', '2030-01-01'),
      movement('LOC-1', '1\u202f000,91', '2030-01-02'),
      movement('LOC-1', 'invalid', '2030-01-03'),
      movement('LOC-1', '1,2,3', '2030-01-04')
    ])

    const result = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} })
    expect(result.data[0]?.['solde_locataire']).toBe(1_200)
  })

  it('computes solde exigible by excluding movements with date_exigibilite after date_extraction', async () => {
    await seed([
      movement('LOC-1', 500, '2030-01-01', { date_extraction: '2030-01-31' }),
      movement('LOC-1', 700, '2030-02-05', { date_extraction: '2030-01-31' }),
      movement('LOC-2', 400, '2030-02-05', { date_extraction: '2030-01-31' })
    ])

    const result = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} })
    expect(result.data).toEqual([
      expect.objectContaining({
        id_locataire: 'LOC-1',
        solde_locataire: 500
      })
    ])
  })

  it('uses chronological ISO/French date keys for latest movement and timeline order', async () => {
    await seed([
      movement('LOC-1', 10, '15/01/2030', { categorie: 'french', date_extraction: '2030-02-28' }),
      movement('LOC-1', 20, '2030-02-01', { categorie: 'iso', date_extraction: '2030-02-28' }),
      movement('LOC-1', 30, 'not-a-date', { categorie: 'invalid', date_extraction: '2030-02-28' })
    ])

    const balance = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} })
    expect(balance.data[0]?.['categorie']).toBe('iso')
    expect(list_ledger_movements('LOC-1').data.map((row) => row['categorie'])).toEqual([
      'iso',
      'french',
      'invalid'
    ])
  })

  it('marks former occupants as ex-client using patrimoine.id_locataire and computes rent CC ratio', async () => {
    await seed(
      [
        movement('LOC-OLD', 400, '2030-01-01', { id_lot: 'LOT-1', categorie: 'loyer' }),
        movement('LOC-OTHER', 200, '2030-01-01', { id_lot: 'LOT-2', categorie: 'frais' })
      ],
      [
        {
          id_client: 'CLIENT-OLD',
          id_locataire: 'LOC-OLD',
          id_lot: 'LOT-1',
          debut_bail: '01/01/2021',
          fin_bail: '31/12/2024'
        },
        {
          id_client: 'CLIENT-NEW',
          id_locataire: 'LOC-NEW',
          id_lot: 'LOT-1',
          debut_bail: '01/01/2025',
          fin_bail: null
        }
      ],
      [
        {
          id_lot: 'LOT-1',
          id_locataire: 'LOC-NEW',
          loyer_mensuel_hors_charges_en_euros: '800,00',
          charges_mensuelles_en_euros: '200,00'
        }
      ]
    )

    const firstPage = list_ledger_balances({
      ...LedgerPaginationQuery.parse({ limit: 1 }),
      filters: {}
    })
    const full = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} })
    expect(firstPage.data).toHaveLength(1)
    expect(firstPage.meta.total).toBe(2)
    expect(full.data).toHaveLength(2)
    expect(full.data.find((row) => row['id_locataire'] === 'LOC-OLD')).toEqual(
      expect.objectContaining({
        statut: 'ex-client',
        ratio_dette_loyer: 0.4,
        debut_bail: '01/01/2021',
        fin_bail: '31/12/2024'
      })
    )
    expect(get_ledger_column_facets({ column: 'statut' })).toMatchObject({
      values: ['ex-client'],
      total: 1
    })
  })

  it('uses id_locataire as a stable tie-break on every ledger sort', async () => {
    await seed([
      movement('LOC-C', 100, '2030-01-01'),
      movement('LOC-A', 100, '2030-01-01'),
      movement('LOC-B', 100, '2030-01-01')
    ])

    const page = (offset: number) =>
      list_ledger_balances({
        ...LedgerPaginationQuery.parse({ limit: 1, offset, sort: '-solde_locataire' }),
        filters: {}
      }).data[0]?.['id_locataire']
    expect([page(0), page(1), page(2)]).toEqual(['LOC-A', 'LOC-B', 'LOC-C'])
  })

  it('keeps sibling tenant dossiers isolated', async () => {
    await seed([
      movement('LOC-A', 120, '2030-01-01', { id_client: 'CLIENT-1' }),
      movement('LOC-B', 240, '2030-01-02', { id_client: 'CLIENT-1' })
    ])

    const movements = list_ledger_movements('LOC-A')
    expect(movements.data).toHaveLength(1)
    expect(movements.data[0]?.['id_locataire']).toBe('LOC-A')
  })

  it('overlays repayment phase, assignment and last completed action', async () => {
    await seed([movement('LOC-1', 300, '2030-01-01')])
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-1',
      type: 'case.group_changed',
      contenu: JSON.stringify({ version: 1, before: null, after: 'amiable' }),
      auteur: 'system:repayment'
    })
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-1',
      type: 'case.assignee_changed',
      contenu: JSON.stringify({
        version: 1,
        before: null,
        after: { id: 'user:agent@example.org', label: 'agent@example.org' }
      }),
      auteur: 'system:repayment'
    })
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-1',
      type: 'task.completed',
      contenu: JSON.stringify({
        version: 1,
        task: { title: 'Relancer', state: 'completed' }
      }),
      auteur: 'system:repayment'
    })

    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-1',
      type: 'case.tags_changed',
      contenu: JSON.stringify({ version: 1, before: [], after: ['Décès', '+65 ans'] }),
      auteur: 'system:repayment'
    })

    expect(
      list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} }).data[0]
    ).toEqual(
      expect.objectContaining({
        bucket: 'amiable',
        gestionnaire: 'agent@example.org',
        derniere_action_realisee: 'Relancer',
        repayment_tags: ['Décès', '+65 ans']
      })
    )
  })

  it('ignores ticket activities carrying the same id_locataire', async () => {
    await seed([movement('LOC-1', 300, '2030-01-01')])
    const db = new Database(datastorePaths().database)
    db.run(
      `INSERT INTO activites (
         date_creation, rattachement, auteur, id_locataire, type, mentions, contenu
       ) VALUES (?, ?, ?, ?, ?, '[]', ?)`,
      [
        '2030-02-01',
        'repayment:LOC-1',
        'system:repayment',
        'LOC-1',
        'case.group_changed',
        JSON.stringify({ version: 1, before: null, after: 'amiable' })
      ]
    )
    db.run(
      `INSERT INTO activites (
         date_creation, rattachement, auteur, id_locataire, type, mentions, contenu
       ) VALUES (?, ?, ?, ?, ?, '[]', ?)`,
      [
        '2030-03-01',
        'tickets:TICKET-1',
        'system:test',
        'LOC-1',
        'case.group_changed',
        JSON.stringify({ version: 1, before: 'amiable', after: 'contentieux' })
      ]
    )
    db.close()

    expect(
      list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} }).data[0]?.['bucket']
    ).toBe('amiable')
  })

  it('lists a repayment dossier when comptes is absent', () => {
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_client = 'CLI-9'
    forms.donnees_communes.identification.id_locataire = 'LOC-9'
    forms.donnees_communes.compte_locataire.solde_compte_en_euros = 300
    forms.donnees_communes.budget.charges_mensuelles[0]!.montant_en_euros = 100
    forms.donnees_communes.bail.debut_bail = '2024-01-01'
    forms.donnees_communes.foyer.adultes[0]!.prenom = 'Ada'
    forms.donnees_communes.foyer.adultes[0]!.nom = 'Lovelace'
    create_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-9',
      type: 'repayment_plan.created',
      contenu: JSON.stringify(forms),
      chronologie: []
    })
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-9',
      type: 'case.group_changed',
      contenu: JSON.stringify({ version: 1, before: null, after: 'amiable' }),
      auteur: 'system:repayment'
    })
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-9',
      type: 'case.assignee_changed',
      contenu: JSON.stringify({
        version: 1,
        before: null,
        after: { id: 'user:agent@example.org', label: 'agent@example.org' }
      }),
      auteur: 'system:repayment'
    })
    create_trusted_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-9',
      type: 'case.tags_changed',
      contenu: JSON.stringify({ version: 1, before: [], after: ['Décès', '+65 ans'] }),
      auteur: 'system:repayment'
    })

    const result = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} })
    expect(result.data).toEqual([
      expect.objectContaining({
        id_locataire: 'LOC-9',
        id_client: 'CLI-9',
        solde_locataire: 300,
        ratio_dette_loyer: 3,
        debut_bail: '2024-01-01',
        prenom: 'Ada',
        nom: 'Lovelace',
        statut: 'client',
        bucket: 'amiable',
        gestionnaire: 'agent@example.org',
        repayment_tags: ['Décès', '+65 ans']
      })
    ])
    expect(result.meta.total).toBe(1)
    expect(get_ledger_column_facets({ column: 'id_client' }).values).toEqual(['CLI-9'])
  })

  it('adds a repayment dossier that is absent from the ledger and does not duplicate one', async () => {
    await seed([movement('LOC-1', 400, '2030-01-01', { id_client: 'CLI-1' })])
    const accounted = emptyRepaymentCaseFile()
    accounted.donnees_communes.identification.id_client = 'CLI-1'
    accounted.donnees_communes.identification.id_locataire = 'LOC-1'
    accounted.donnees_communes.compte_locataire.solde_compte_en_euros = 1
    create_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-1',
      type: 'repayment_plan.created',
      contenu: JSON.stringify(accounted),
      chronologie: []
    })
    const manual = emptyRepaymentCaseFile()
    manual.donnees_communes.identification.id_client = 'CLI-2'
    manual.donnees_communes.identification.id_locataire = 'LOC-2'
    manual.donnees_communes.compte_locataire.solde_compte_en_euros = 50
    create_activity('agent@example.org', {
      contexte: 'repayment',
      ref: 'LOC-2',
      type: 'repayment_plan.created',
      contenu: JSON.stringify(manual),
      chronologie: []
    })

    const rows = list_ledger_balances({ ...LedgerPaginationQuery.parse({}), filters: {} }).data
    expect(rows.map((row) => row['id_locataire']).sort()).toEqual(['LOC-1', 'LOC-2'])
    expect(rows.find((row) => row['id_locataire'] === 'LOC-1')).toEqual(
      expect.objectContaining({ solde_locataire: 400, id_client: 'CLI-1' })
    )
    expect(rows.find((row) => row['id_locataire'] === 'LOC-2')).toEqual(
      expect.objectContaining({ solde_locataire: 50, id_client: 'CLI-2', statut: 'client' })
    )
  })

  it('filters, sorts and facets only declared output columns', async () => {
    await seed([
      movement('LOC-A', 100, '2030-01-01', { categorie: 'loyer' }),
      movement('LOC-B', 200, '2030-01-02', { categorie: 'frais' })
    ])

    const result = list_ledger_balances({
      ...LedgerPaginationQuery.parse({ sort: 'solde_locataire' }),
      filters: { categorie: ['loyer'] }
    })
    expect(result.data.map((row) => row['id_locataire'])).toEqual(['LOC-A'])
    expect(get_ledger_column_facets({ column: 'categorie' }).values).toEqual(['frais', 'loyer'])
    expect(() =>
      list_ledger_balances({
        ...LedgerPaginationQuery.parse({}),
        filters: { 'categorie" OR 1=1 --': ['loyer'] }
      })
    ).toThrow(LedgerQueryError)
  })
})
