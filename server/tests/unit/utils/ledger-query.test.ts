import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { toCsv } from '../../../../shared/csv'
import { emptyRepaymentCaseFile } from '../../../../shared/repayment-case-file'
import { insertActiviteRow } from '../../../utils/activities/rows'
import { createActivity, createTrustedActivity } from '../../../utils/activities/write'
import { importCoreDataSnapshot } from '../../../utils/knowledge/core-import'
import { listLedgerBalances, listLedgerMovements } from '../../../utils/ledger/query'
import { LedgerPaginationQuerySchema, LedgerQueryError } from '../../../utils/ledger/schema'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('ledger_query', { scope: 'each' })

function enc(text: string) {
  return new TextEncoder().encode(text)
}

function toStringRows(rows: Record<string, unknown>[], columns: string[]) {
  return rows.map((row) =>
    Object.fromEntries(
      columns.map((col) => {
        const val = row[col]
        const text =
          typeof val === 'string'
            ? val
            : typeof val === 'number' || typeof val === 'boolean'
              ? String(val)
              : ''
        return [col, text]
      })
    )
  )
}

async function seed(
  movements: Record<string, unknown>[],
  baux: Record<string, unknown>[] = [],
  patrimoine: Record<string, unknown>[] = [],
  dateRef = '2030-01-31'
): Promise<void> {
  const bauxCols = [
    ...new Set([
      'id_bail',
      'id_client',
      'id_lot_principal',
      'type_titulaire',
      'debut_bail_le',
      ...baux.flatMap((row) => Object.keys(row))
    ])
  ]
  const patCols = [
    ...new Set([
      'id_lot',
      'statut_patrimonial',
      'nature_du_lot',
      'code_commune_insee',
      ...patrimoine.flatMap((row) => Object.keys(row))
    ])
  ]
  const ecritCols = [
    ...new Set([
      'id_ecriture',
      'id_bail',
      'exigible_le',
      'variation_dette_ttc_en_euros',
      ...movements.flatMap((row) => Object.keys(row))
    ])
  ]

  const normBaux = baux.map((row, idx) => ({
    id_bail: `BAIL-${idx + 1}`,
    id_client: `CLI-${idx + 1}`,
    id_lot_principal: `LOT-${idx + 1}`,
    type_titulaire: 'personne_physique',
    debut_bail_le: '2025-01-01',
    ...row
  }))
  const normPat = patrimoine.map((row, idx) => ({
    id_lot: `LOT-${idx + 1}`,
    statut_patrimonial: 'en_exploitation',
    nature_du_lot: 'logement',
    code_commune_insee: '21231',
    ...row
  }))
  const normMovements = movements.map((row, idx) => ({
    id_ecriture: `EC-${idx + 1}`,
    ...row
  }))

  const files: Record<string, string> = {
    'core.patrimoine.csv': toCsv(patCols, toStringRows(normPat, patCols)),
    'core.baux.csv': toCsv(bauxCols, toStringRows(normBaux, bauxCols)),
    'core.communes.csv':
      'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n',
    'core.ecritures_locataires.csv': toCsv(ecritCols, toStringRows(normMovements, ecritCols))
  }
  const meta = JSON.stringify({
    version_standard: '1.0',
    fuseau_horaire_iana: 'Europe/Paris',
    extractions: Object.fromEntries(Object.keys(files).map((name) => [name, `${dateRef}T06:00:00`]))
  })

  await importCoreDataSnapshot({
    delivered: Object.entries(files).map(([name, text]) => ({
      name,
      bytes: enc(text)
    })),
    expectedCoreFilenames: new Set(Object.keys(files)),
    manifestBytes: enc(meta),
    validProfileIds: new Set(['default']),
    autoBuild: false
  })
}

function movement(
  idBail: string,
  amount: unknown,
  date: string,
  extra: Record<string, unknown> = {}
) {
  return {
    id_bail: idBail,
    variation_dette_ttc_en_euros: amount,
    exigible_le: date,
    ...extra
  }
}

describe('ledger SQL queries', () => {
  it('aggregates positive balances in lease_balances and enriches from baux/patrimoine/communes', async () => {
    await seed(
      [
        movement('BAIL-1', 500, '2030-01-01', {
          categorie_ecriture: 'loyer_principal'
        }),
        movement('BAIL-1', -100, '2030-01-12', {
          categorie_ecriture: 'encaissement_locataire'
        }),
        movement('BAIL-2', 100, '2030-01-01'),
        movement('BAIL-2', -100, '2030-01-02')
      ],
      [
        {
          id_client: 'CLIENT-BAIL-1',
          id_bail: 'BAIL-1',
          id_lot_principal: 'LOT-1',
          debut_bail_le: '2029-01-01'
        }
      ],
      [
        {
          id_lot: 'LOT-1',
          id_bail_occupant: 'BAIL-1',
          loyer_mensuel_hors_charges_en_euros: 650,
          charges_mensuelles_en_euros: 150
        }
      ]
    )

    const result = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    })

    expect(result.data).toEqual([
      expect.objectContaining({
        id_bail: 'BAIL-1',
        id_client: 'CLIENT-BAIL-1',
        solde_locataire: 400,
        statut: 'client',
        ratio_dette_loyer: 0.5,
        debut_bail_le: '2029-01-01',
        nom_commune: 'Dijon'
      })
    ])
    expect(result.meta).toMatchObject({ total: 1 })
    expect(result.meta).not.toHaveProperty('snapshotDate')
  })

  it('aggregates canonical decimal money exactly to cents', async () => {
    await seed([
      movement('BAIL-1', 199.09, '2030-01-01'),
      movement('BAIL-1', 1000.91, '2030-01-02')
    ])

    const result = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data[0]?.['solde_locataire']).toBe(1_200)
  })

  it('computes solde exigible by excluding movements with exigible_le after core.meta.json date_ref', async () => {
    await seed(
      [
        movement('BAIL-1', 500, '2030-01-01'),
        movement('BAIL-1', 700, '2030-02-05'),
        movement('BAIL-2', 400, '2030-02-05')
      ],
      [],
      [],
      '2030-01-31'
    )

    const result = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        id_bail: 'BAIL-1',
        solde_locataire: 500
      })
    ])
  })

  it('orders movements chronologically via ISO exigible_le and exposes variation_dette_ttc_en_euros', async () => {
    await seed(
      [
        movement('BAIL-1', 10, '2030-01-15', {
          categorie_ecriture: 'loyer_principal'
        }),
        movement('BAIL-1', 20, '2030-02-01', {
          categorie_ecriture: 'provisions_charges'
        }),
        {
          id_bail: 'BAIL-1',
          variation_dette_ttc_en_euros: 30,
          exigible_le: null,
          categorie_ecriture: 'frais'
        }
      ],
      [],
      [],
      '2030-02-28'
    )

    const movements = listLedgerMovements('BAIL-1').data
    expect(movements.map((row) => row['categorie_ecriture'])).toEqual([
      'provisions_charges',
      'loyer_principal',
      'frais'
    ])
    expect(movements.map((row) => row['variation_dette_ttc_en_euros'])).toEqual([20, 10, 30])
  })

  it('marks former occupants as ex-client using patrimoine.id_bail_occupant and computes rent CC ratio', async () => {
    await seed(
      [
        movement('BAIL-OLD', 400, '2030-01-01', {
          categorie_ecriture: 'loyer_principal'
        }),
        movement('BAIL-OTHER', 200, '2030-01-01', {
          categorie_ecriture: 'frais'
        })
      ],
      [
        {
          id_client: 'CLIENT-OLD',
          id_bail: 'BAIL-OLD',
          id_lot_principal: 'LOT-1',
          debut_bail_le: '2021-01-01',
          fin_juridique_bail_le: '2024-12-31'
        },
        {
          id_client: 'CLIENT-NEW',
          id_bail: 'BAIL-NEW',
          id_lot_principal: 'LOT-1',
          debut_bail_le: '2025-01-01',
          fin_juridique_bail_le: null
        }
      ],
      [
        {
          id_lot: 'LOT-1',
          id_bail_occupant: 'BAIL-NEW',
          loyer_mensuel_hors_charges_en_euros: 800,
          charges_mensuelles_en_euros: 200
        }
      ]
    )

    const firstPage = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({ limit: 1 }),
      filters: {}
    })
    const full = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(firstPage.data).toHaveLength(1)
    expect(firstPage.meta.total).toBe(2)
    expect(full.data).toHaveLength(2)
    expect(full.data.find((row) => row['id_bail'] === 'BAIL-OLD')).toEqual(
      expect.objectContaining({
        statut: 'ex-client',
        ratio_dette_loyer: 0.4,
        debut_bail_le: '2021-01-01',
        fin_juridique_bail_le: '2024-12-31'
      })
    )
  })

  it('uses id_bail as a stable tie-break on every ledger sort', async () => {
    await seed([
      movement('BAIL-C', 100, '2030-01-01'),
      movement('BAIL-A', 100, '2030-01-01'),
      movement('BAIL-B', 100, '2030-01-01')
    ])

    function page(offset: number) {
      return listLedgerBalances({
        ...LedgerPaginationQuerySchema.parse({
          limit: 1,
          offset,
          sort: '-solde_locataire'
        }),
        filters: {}
      }).data[0]?.['id_bail']
    }
    expect([page(0), page(1), page(2)]).toEqual(['BAIL-A', 'BAIL-B', 'BAIL-C'])
  })

  it('keeps sibling lease dossiers isolated', async () => {
    await seed([movement('BAIL-A', 120, '2030-01-01'), movement('BAIL-B', 240, '2030-01-02')])

    const movements = listLedgerMovements('BAIL-A')
    expect(movements.data).toHaveLength(1)
    expect(movements.data[0]?.['id_bail']).toBe('BAIL-A')
  })

  it('overlays repayment phase, assignment and last completed action', async () => {
    await seed([movement('BAIL-1', 300, '2030-01-01')])
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'changement',
      field: 'etape',
      after: 'amiable',
      author: 'systeme'
    })
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'changement',
      field: 'referents',
      after: ['@alice'],
      author: 'systeme'
    })
    createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'tache',
      status: 'termine',
      subject: 'Relancer'
    })
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'changement',
      field: 'etiquettes',
      after: ['Décès', '+65 ans'],
      author: 'systeme'
    })

    expect(
      listLedgerBalances({
        ...LedgerPaginationQuerySchema.parse({}),
        filters: {}
      }).data[0]
    ).toEqual(
      expect.objectContaining({
        bucket: 'amiable',
        gestionnaire: '@alice',
        derniere_action_realisee: 'Relancer',
        repayment_tags: ['Décès', '+65 ans']
      })
    )
  })

  it('ignores ticket activities carrying the same id_bail', async () => {
    await seed([movement('BAIL-1', 300, '2030-01-01')])
    const db = new Database(datastorePaths().database)
    insertActiviteRow(db, {
      date_heure: '2030-02-01T00:00:00Z',
      module: 'impayes',
      id_dossier: 'BAIL-1',
      auteur: 'systeme',
      facets: {
        id_client: null,
        id_bail: 'BAIL-1',
        id_lot: null,
        id_reclamation: null
      },
      type: 'changement',
      objet: 'etape',
      details: { avant: null, apres: 'amiable' }
    })
    insertActiviteRow(db, {
      date_heure: '2030-03-01T00:00:00Z',
      module: 'reclamations',
      id_dossier: 'TICKET-1',
      auteur: 'systeme',
      facets: {
        id_client: null,
        id_bail: 'BAIL-1',
        id_lot: null,
        id_reclamation: 'TICKET-1'
      },
      type: 'changement',
      objet: 'etape',
      details: { avant: 'amiable', apres: 'contentieux' }
    })
    db.close()

    expect(
      listLedgerBalances({
        ...LedgerPaginationQuerySchema.parse({}),
        filters: {}
      }).data[0]?.['bucket']
    ).toBe('amiable')
  })

  it('lists a repayment dossier when ecritures_locataires is absent', () => {
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_client = 'CLI-9'
    forms.donnees_communes.identification.id_bail = 'BAIL-9'
    forms.donnees_communes.compte_locataire.solde_compte_en_euros = 300
    forms.donnees_communes.budget.charges_mensuelles[0]!.montant_en_euros = 100
    forms.donnees_communes.bail.debut_bail_le = '2024-01-01'
    forms.donnees_communes.foyer.adultes[0]!.prenom = 'Ada'
    forms.donnees_communes.foyer.adultes[0]!.nom = 'Lovelace'
    createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-9',
      type: 'dossier_impayes',
      caseFile: forms
    })
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-9',
      type: 'changement',
      field: 'etape',
      after: 'amiable',
      author: 'systeme'
    })
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-9',
      type: 'changement',
      field: 'referents',
      after: ['@alice'],
      author: 'systeme'
    })
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-9',
      type: 'changement',
      field: 'etiquettes',
      after: ['Décès', '+65 ans'],
      author: 'systeme'
    })

    const result = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data).toEqual([
      expect.objectContaining({
        id_bail: 'BAIL-9',
        id_client: 'CLI-9',
        solde_locataire: 300,
        ratio_dette_loyer: 3,
        debut_bail_le: '2024-01-01',
        noms_titulaires: 'Lovelace Ada',
        statut: 'client',
        bucket: 'amiable',
        gestionnaire: '@alice',
        repayment_tags: ['Décès', '+65 ans']
      })
    ])
    expect(result.meta.total).toBe(1)
  })

  it('adds a repayment dossier that is absent from the ledger and does not duplicate one', async () => {
    await seed(
      [movement('BAIL-1', 400, '2030-01-01')],
      [{ id_client: 'CLI-1', id_bail: 'BAIL-1', id_lot_principal: 'LOT-1' }]
    )
    const accounted = emptyRepaymentCaseFile()
    accounted.donnees_communes.identification.id_client = 'CLI-1'
    accounted.donnees_communes.identification.id_bail = 'BAIL-1'
    accounted.donnees_communes.compte_locataire.solde_compte_en_euros = 1
    createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'dossier_impayes',
      caseFile: accounted
    })
    const manual = emptyRepaymentCaseFile()
    manual.donnees_communes.identification.id_client = 'CLI-2'
    manual.donnees_communes.identification.id_bail = 'BAIL-2'
    manual.donnees_communes.compte_locataire.solde_compte_en_euros = 50
    createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-2',
      type: 'dossier_impayes',
      caseFile: manual
    })

    const rows = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({}),
      filters: {}
    }).data
    expect(
      rows
        .map((row) => (typeof row['id_bail'] === 'string' ? row['id_bail'] : ''))
        .toSorted((a, b) => a.localeCompare(b))
    ).toEqual(['BAIL-1', 'BAIL-2'])
    expect(rows.find((row) => row['id_bail'] === 'BAIL-1')).toEqual(
      expect.objectContaining({ solde_locataire: 400, id_client: 'CLI-1' })
    )
    expect(rows.find((row) => row['id_bail'] === 'BAIL-2')).toEqual(
      expect.objectContaining({
        solde_locataire: 50,
        id_client: 'CLI-2',
        statut: 'client'
      })
    )
  })

  it('filters, sorts and facets only declared output columns from baux/patrimoine', async () => {
    await seed(
      [movement('BAIL-A', 100, '2030-01-01'), movement('BAIL-B', 200, '2030-01-02')],
      [
        { id_client: 'CLI-A', id_bail: 'BAIL-A', extra_agence: 'Nord' },
        { id_client: 'CLI-B', id_bail: 'BAIL-B', extra_agence: 'Sud' }
      ]
    )

    const result = listLedgerBalances({
      ...LedgerPaginationQuerySchema.parse({ sort: 'solde_locataire' }),
      filters: { extra_agence: ['Nord'] }
    })
    expect(result.data.map((row) => row['id_bail'])).toEqual(['BAIL-A'])
    expect(() =>
      listLedgerBalances({
        ...LedgerPaginationQuerySchema.parse({}),
        filters: { 'extra_agence" OR 1=1 --': ['nord'] }
      })
    ).toThrow(LedgerQueryError)
  })
})
