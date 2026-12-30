import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { insertActiviteRow } from '../../../utils/activities/rows'
import { importRows } from '../../../utils/knowledge/sqlite-table-import'
import { writeSetup } from '../../../utils/setup-store'
import {
  DEFAULT_TICKETS_SORT,
  getTicketColumnFacets,
  listTickets,
  TicketsPaginationQuerySchema,
  TicketsQueryError,
  TicketsSchemaError
} from '../../../utils/tickets-query'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'

const paths = withTestDatastore('tickets_query', {
  scope: 'each',
  afterInit: () => seedInstanceSetup()
})
const DATASTORE_SQLITE = paths.database

const FIXTURE_ROWS = [
  {
    id_reclamation: 'REQ-1',
    id_bail: 'LOC-A',
    id_lot: 'LOT-1',
    motif: 'fuite',
    type_affaire: 'sinistre'
  },
  {
    id_reclamation: 'REQ-2',
    id_bail: 'LOC-A',
    id_lot: 'LOT-2',
    motif: 'chauffage',
    type_affaire: 'technique'
  },
  {
    id_reclamation: 'REQ-3',
    id_bail: 'LOC-B',
    id_lot: 'LOT-1',
    motif: 'fuite',
    type_affaire: 'sinistre'
  },
  {
    id_reclamation: 'REQ-4',
    id_bail: 'LOC-B',
    id_lot: 'LOT-3',
    motif: 'ascenseur',
    type_affaire: 'technique'
  }
]

async function seedTickets(rows: Array<Record<string, string>> = FIXTURE_ROWS): Promise<void> {
  const db = new Database(DATASTORE_SQLITE)
  try {
    await importRows(db, 'reclamations', rows)
  } finally {
    db.close()
  }
}

function tableColumns(): { name: string; type: string }[] {
  const db = new Database(DATASTORE_SQLITE, { readonly: true })
  try {
    return db.query<{ name: string; type: string }, []>('PRAGMA table_info("reclamations")').all()
  } finally {
    db.close()
  }
}

function insertTicketBucket(idReclamation: string, bucket: string, dateCreation: string): void {
  const db = new Database(DATASTORE_SQLITE)
  try {
    insertActiviteRow(db, {
      date_heure: dateCreation,
      module: 'reclamations',
      id_dossier: idReclamation,
      auteur: '@test',
      facets: {
        id_client: null,
        id_bail: null,
        id_lot: null,
        id_reclamation: idReclamation
      },
      type: 'changement',
      objet: 'etape',
      details: { avant: null, apres: bucket }
    })
  } finally {
    db.close()
  }
}

function insertTicketTags(idReclamation: string, tags: string[], dateCreation: string): void {
  const db = new Database(DATASTORE_SQLITE)
  try {
    insertActiviteRow(db, {
      date_heure: dateCreation,
      module: 'reclamations',
      id_dossier: idReclamation,
      auteur: '@test',
      facets: {
        id_client: null,
        id_bail: null,
        id_lot: null,
        id_reclamation: idReclamation
      },
      type: 'changement',
      objet: 'etiquettes',
      details: { avant: [], apres: tags }
    })
  } finally {
    db.close()
  }
}

describe('list_tickets', () => {
  it('returns empty list when tickets table is missing', () => {
    new Database(DATASTORE_SQLITE).close()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data).toEqual([])
    expect(result.meta).toEqual({
      total: 0,
      limit: 50,
      offset: 0,
      columns: [],
      defaultSort: DEFAULT_TICKETS_SORT
    })
  })

  it('returns schema meta when table exists but has no rows', () => {
    const db = new Database(DATASTORE_SQLITE)
    db.run(
      'CREATE TABLE reclamations (id_reclamation TEXT, id_bail TEXT, id_lot TEXT, motif TEXT, type_affaire TEXT)'
    )
    db.close()

    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data).toEqual([])
    expect(result.meta.total).toBe(0)
    expect(result.meta.columns.map((c) => c.name)).toEqual([
      'id_reclamation',
      'id_bail',
      'id_lot',
      'motif',
      'type_affaire',
      'domaine',
      'integrite',
      'ton',
      'metiers',
      'ouvrages',
      'lieux',
      'espaces',
      'imputations',
      'signaux'
    ])
    expect(result.meta.defaultSort).toBe(DEFAULT_TICKETS_SORT)
  })

  it('returns all rows without filters', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data).toHaveLength(4)
    expect(result.data.every((row) => row['pierre_bucket'] === 'non_traitees')).toBe(true)
    expect(result.data.every((row) => Array.isArray(row['pierre_tags']))).toBe(true)
    expect(result.meta.total).toBe(4)
    expect(result.meta.columns.slice(0, tableColumns().length)).toEqual(
      tableColumns().map(({ name, type }) => ({ name, type }))
    )
  })

  it('respects limit', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({ limit: 2 }),
      filters: {}
    })
    expect(result.data).toHaveLength(2)
    expect(result.meta.limit).toBe(2)
    expect(result.meta.total).toBe(4)
  })

  it('respects offset', async () => {
    await seedTickets()
    const sorted = listTickets({
      ...TicketsPaginationQuerySchema.parse({
        sort: 'id_reclamation',
        limit: 10
      }),
      filters: {}
    })
    const paged = listTickets({
      ...TicketsPaginationQuerySchema.parse({
        sort: 'id_reclamation',
        limit: 2,
        offset: 1
      }),
      filters: {}
    })
    expect(paged.data[0]?.['id_reclamation']).toBe(sorted.data[1]?.['id_reclamation'])
  })

  it('falls back to non_traitees for an unknown stored bucket', async () => {
    await seedTickets()
    insertTicketBucket('REQ-1', 'ancien_panier', '2026-01-01T10:00:00Z')

    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({ bucket: 'non_traitees' }),
      filters: {}
    })

    expect(result.data.map((row) => row['id_reclamation'])).toContain('REQ-1')
  })

  it('reads the latest bucket and tags', async () => {
    await writeSetup(
      'tickets',
      new TextEncoder().encode(
        JSON.stringify({
          buckets: [
            { id: 'non_traitees', label: 'Réclamations' },
            { id: 'en_cours', label: 'En cours' }
          ],
          actions: { dossier: ['Analyser le dossier'] },
          tags: ['Urgent']
        })
      )
    )
    await seedTickets()
    insertTicketBucket('REQ-1', 'en_cours', '2026-01-02T10:00:00Z')
    insertTicketTags('REQ-1', ['Urgent'], '2026-01-02T11:00:00Z')

    const moved = listTickets({
      ...TicketsPaginationQuerySchema.parse({ bucket: 'en_cours' }),
      filters: {}
    })
    expect(moved.data.map((row) => row['id_reclamation'])).toEqual(['REQ-1'])
    expect(moved.data[0]?.['pierre_tags']).toEqual(['Urgent'])

    const home = listTickets({
      ...TicketsPaginationQuerySchema.parse({ bucket: 'non_traitees' }),
      filters: {}
    })
    expect(home.data.map((row) => row['id_reclamation'])).not.toContain('REQ-1')
  })

  it('accepts an etape changement fixture', async () => {
    await seedTickets()
    insertTicketBucket('REQ-1', 'non_traitees', '2026-01-01T10:00:00Z')

    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({ bucket: 'non_traitees' }),
      filters: {}
    })

    expect(result.data.map((row) => row['id_reclamation'])).toContain('REQ-1')
  })

  it('rejects an unknown requested ticket bucket', async () => {
    await seedTickets()
    expect(() =>
      listTickets({
        ...TicketsPaginationQuerySchema.parse({ bucket: 'inconnu' }),
        filters: {}
      })
    ).toThrow(TicketsQueryError)
  })

  it('filters by id_reclamation', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: { id_reclamation: ['REQ-2'] }
    })
    expect(result.data).toHaveLength(1)
    expect(result.data[0]?.['id_reclamation']).toBe('REQ-2')
  })

  it('filters by schema column motif', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: { motif: ['fuite'] }
    })
    expect(result.data).toHaveLength(2)
    expect(result.data.every((r) => r['motif'] === 'fuite')).toBe(true)
  })

  it('filters with IN for multiple values on one column', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: { motif: ['fuite', 'chauffage'] }
    })
    expect(result.data).toHaveLength(3)
  })

  it('combines filters with AND logic', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: { id_bail: ['LOC-B'], motif: ['fuite'] }
    })
    expect(result.data).toHaveLength(1)
    expect(result.data[0]?.['id_reclamation']).toBe('REQ-3')
  })

  it('rejects unknown filter column', async () => {
    await seedTickets()
    expect(() =>
      listTickets({
        ...TicketsPaginationQuerySchema.parse({}),
        filters: { unknown_col: ['x'] }
      })
    ).toThrow(TicketsQueryError)
  })

  it('sorts descending by id_reclamation by default', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {}
    })
    expect(result.data.map((r) => r['id_reclamation'])).toEqual([
      'REQ-4',
      'REQ-3',
      'REQ-2',
      'REQ-1'
    ])
    expect(result.meta.defaultSort).toBe('-id_reclamation')
  })

  it('attaches the lot address and tenant contacts without adding table columns', async () => {
    await seedTickets()
    const db = new Database(DATASTORE_SQLITE)
    db.run(
      `CREATE TABLE patrimoine (
         id_lot TEXT PRIMARY KEY, adresse_voie TEXT, extra_code_postal TEXT, code_commune_insee TEXT
       )`
    )
    db.run(
      `INSERT INTO patrimoine (id_lot, adresse_voie, extra_code_postal, code_commune_insee) VALUES
         ('LOT-1', '20, rue des Pyramides', '21000', '21231')`
    )
    db.run(
      `CREATE TABLE communes (
         code_commune_insee TEXT PRIMARY KEY, nom_commune TEXT
       )`
    )
    db.run(
      `INSERT INTO communes (code_commune_insee, nom_commune) VALUES
         ('21231', 'Dijon')`
    )
    db.run(
      `CREATE TABLE baux (
         id_bail TEXT PRIMARY KEY, emails_titulaires TEXT, telephones_titulaires TEXT
       )`
    )
    db.run(
      `INSERT INTO baux (id_bail, emails_titulaires, telephones_titulaires) VALUES
         ('LOC-A', 'alice@example.fr\ncotit@example.fr', '+33611111111\n+33622222222')`
    )
    db.close()

    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {}
    })
    const lot1 = result.data.find((row) => row['id_reclamation'] === 'REQ-1')
    const missing = result.data.find((row) => row['id_reclamation'] === 'REQ-4')
    expect(lot1).toMatchObject({
      pierre_adresse: '20, rue des Pyramides',
      pierre_code_postal: '21000',
      pierre_ville: 'Dijon',
      pierre_email: 'alice@example.fr',
      pierre_telephone: '+33611111111'
    })
    expect(missing).toMatchObject({
      pierre_adresse: '',
      pierre_code_postal: '',
      pierre_ville: '',
      pierre_email: '',
      pierre_telephone: ''
    })
    expect(result.meta.columns.map((column) => column.name)).not.toContain('pierre_adresse')
    expect(result.data).toHaveLength(4)
  })

  it('sorts by schema column motif ascending', async () => {
    await seedTickets()
    const result = listTickets({
      ...TicketsPaginationQuerySchema.parse({ sort: 'motif' }),
      filters: {}
    })
    expect(result.data.map((r) => r['motif'])).toEqual(['ascenseur', 'chauffage', 'fuite', 'fuite'])
  })

  it('rejects sort on absent column', async () => {
    await seedTickets()
    expect(() =>
      listTickets({
        ...TicketsPaginationQuerySchema.parse({ sort: 'missing_col' }),
        filters: {}
      })
    ).toThrow(TicketsQueryError)
  })

  it('throws when core column is missing from schema', () => {
    const db = new Database(DATASTORE_SQLITE)
    db.run('CREATE TABLE reclamations (motif TEXT)')
    db.close()

    expect(() => listTickets({ ...TicketsPaginationQuerySchema.parse({}), filters: {} })).toThrow(
      TicketsSchemaError
    )
  })

  it('deserializes CARL array columns and filters & facets them atomically via json_each', async () => {
    await seedTickets()
    const db = new Database(DATASTORE_SQLITE)
    db.run(
      `INSERT INTO model_qualifications (table_name, item_id, model_version, output, date_heure) VALUES
        ('reclamations', 'REQ-1', 'carl-2.0.0', ?, '2026-06-01T10:00:00Z'),
        ('reclamations', 'REQ-2', 'carl-2.0.0', ?, '2026-06-01T10:00:00Z')`,
      [
        JSON.stringify({
          domaine: 'technique',
          motif: 'toiture_infiltration',
          integrite: 'intacte',
          ton: 'neutre',
          metiers: ['enveloppe', 'platrerie'],
          ouvrages: [],
          lieux: ['logement', 'toit_facade'],
          espaces: ['salle_de_bain', 'toiture'],
          imputations: ['bailleur'],
          signaux: ['sinistre']
        }),
        JSON.stringify({
          domaine: 'technique',
          motif: 'chauffage_panne',
          integrite: 'menacee',
          ton: 'agressif',
          metiers: ['chauffage'],
          ouvrages: ['chaudiere'],
          lieux: ['logement'],
          espaces: [],
          imputations: ['bailleur'],
          signaux: []
        })
      ]
    )
    db.close()

    const facets = getTicketColumnFacets({ column: 'metiers' })
    expect(facets.values).toEqual(['chauffage', 'enveloppe', 'platrerie'])
    expect(facets.total).toBe(3)
    expect(facets.filterable).toBe(true)

    const filtered = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: { metiers: ['platrerie'] }
    })
    expect(filtered.data.map((row) => row['id_reclamation'])).toEqual(['REQ-1'])
    expect(filtered.data[0]?.['metiers']).toEqual(['enveloppe', 'platrerie'])
    expect(filtered.data[0]?.['ouvrages']).toEqual([])

    const ruleFiltered = listTickets({
      ...TicketsPaginationQuerySchema.parse({}),
      filters: {},
      filter_rules: [{ kind: 'values', column: 'metiers', values: ['chauffage'] }]
    })
    expect(ruleFiltered.data.map((row) => row['id_reclamation'])).toEqual(['REQ-2'])
  })
})

describe('get_ticket_column_facets', () => {
  it('returns distinct motif values from full table', async () => {
    await seedTickets()
    const result = getTicketColumnFacets({ column: 'motif' })
    expect(result.values).toEqual(['ascenseur', 'chauffage', 'fuite'])
    expect(result.total).toBe(3)
    expect(result.filterable).toBe(true)
  })

  it('filters facet values with q prefix while total stays full-table distinct count', async () => {
    await seedTickets()
    const result = getTicketColumnFacets({ column: 'motif', q: 'f' })
    expect(result.values).toEqual(['fuite'])
    expect(result.total).toBe(3)
    expect(result.filterable).toBe(true)
  })

  it('returns filterable true at exactly 99 distinct values', async () => {
    const rows = Array.from({ length: 99 }, (_, i) => ({
      id_reclamation: `REQ-${i + 1}`,
      id_bail: 'LOC-A',
      id_lot: 'LOT-1',
      motif: `motif-${i + 1}`
    }))
    await seedTickets(rows)
    const result = getTicketColumnFacets({ column: 'motif' })
    expect(result.total).toBe(99)
    expect(result.filterable).toBe(true)
    expect(result.values).toHaveLength(99)
  })

  it('returns filterable false and empty values without q when distinct count exceeds 99', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id_reclamation: `REQ-${i + 1}`,
      id_bail: 'LOC-A',
      id_lot: 'LOT-1',
      motif: `motif-${i + 1}`
    }))
    await seedTickets(rows)
    const result = getTicketColumnFacets({ column: 'motif' })
    expect(result.total).toBe(100)
    expect(result.filterable).toBe(false)
    expect(result.values).toEqual([])
  })

  it('returns search results with q when distinct count exceeds 99', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id_reclamation: `REQ-${i + 1}`,
      id_bail: 'LOC-A',
      id_lot: 'LOT-1',
      motif: i === 50 ? 'fuite-special' : `motif-${i + 1}`
    }))
    await seedTickets(rows)
    const result = getTicketColumnFacets({ column: 'motif', q: 'fuite' })
    expect(result.filterable).toBe(false)
    expect(result.total).toBe(100)
    expect(result.values).toEqual(['fuite-special'])
  })

  it('returns filterable true with empty values when table is missing', () => {
    const db = new Database(DATASTORE_SQLITE)
    db.close()
    const result = getTicketColumnFacets({ column: 'motif' })
    expect(result).toEqual({
      column: 'motif',
      values: [],
      total: 0,
      filterable: true
    })
  })
})

describe('TicketsPaginationQuerySchema validation', () => {
  it.each<[string, Record<string, unknown>, boolean]>([
    ['rejects limit=0', { limit: 0 }, false],
    ['rejects limit=1001', { limit: 1001 }, false],
    ['accepts limit=378', { limit: 378 }, true],
    ['rejects negative offset', { offset: -1 }, false]
  ])('%s', (_label, input, expected) => {
    expect(TicketsPaginationQuerySchema.safeParse(input).success).toBe(expected)
  })

  it('applies pagination defaults when params are omitted', () => {
    const parsed = TicketsPaginationQuerySchema.parse({})
    expect(parsed.limit).toBe(50)
    expect(parsed.offset).toBe(0)
    expect(parsed.sort).toBeUndefined()
  })
})
