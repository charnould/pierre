import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  type BulkOperationQueryDefinition,
  emptyBulkOperationQueryDefinition
} from '../../../../../shared/bulk-operations'
import {
  BulkOperationQueryDefinitionSchema,
  compile_query,
  execute_query
} from '../../../../utils/bulk/query'
import type { LedgerColumnMeta } from '../../../../utils/ledger/schema'
import { build_ledger_view_sql } from '../../../../utils/ledger/view'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

withTestDatastore('bulk_query_schema', {
  init: 'migrate',
  afterInit: () => seedInstanceSetup()
})

const movementColumns = [
  'id_locataire',
  'id_client',
  'id_lot',
  'date_exigibilite',
  'date_extraction',
  'montant_en_euros'
]
const movementColumnSet = new Set(movementColumns)
const bauxColumns = [
  'id_locataire',
  'id_client',
  'id_lot',
  'email_locataire',
  'telephone_locataire',
  'debut_bail',
  'fin_bail'
]
const bauxColumnSet = new Set(bauxColumns)
const patrimoineColumns = [
  'id_lot',
  'id_locataire',
  'adresse',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros'
]
const patrimoineColumnSet = new Set(patrimoineColumns)

const toMeta = (names: string[]): LedgerColumnMeta[] =>
  names.map((name) => ({ name, type: 'TEXT' }))

const base = (): BulkOperationQueryDefinition => emptyBulkOperationQueryDefinition()

const database = (): Database => {
  const db = new Database(':memory:')
  db.run(`CREATE TABLE comptes (
    id_locataire TEXT, id_client TEXT, id_lot TEXT, date_exigibilite TEXT,
    date_extraction TEXT, montant_en_euros REAL
  )`)
  db.run(`CREATE TABLE baux (
    id_locataire TEXT, id_client TEXT, id_lot TEXT,
    email_locataire TEXT, telephone_locataire TEXT,
    debut_bail TEXT, fin_bail TEXT
  )`)
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT, id_locataire TEXT, adresse TEXT,
    loyer_mensuel_hors_charges_en_euros REAL, charges_mensuelles_en_euros REAL
  )`)
  db.run('CREATE TABLE contacts (value TEXT PRIMARY KEY, status TEXT, checked_at TEXT)')
  db.run(`CREATE TABLE activites (
    id INTEGER PRIMARY KEY, id_locataire TEXT, id_client TEXT, type TEXT, date_creation TEXT,
    contenu TEXT, rattachement TEXT
  )`)
  return db
}

const run = (db: Database, definition: BulkOperationQueryDefinition) =>
  execute_query(
    db,
    compile_query(definition, movementColumnSet, true, bauxColumnSet, patrimoineColumnSet, true)
  )

describe('BulkOperationQueryDefinitionSchema', () => {
  it('valide strictement les bornes', () => {
    for (const range of [{ from: 'Infinity' }, { from: 'abc' }, { from: '2', to: '1' }]) {
      expect(() =>
        BulkOperationQueryDefinitionSchema.parse({ ...base(), amountRange: range })
      ).toThrow()
    }
    expect(
      BulkOperationQueryDefinitionSchema.parse({
        ...base(),
        amountRange: { from: '1,5', to: '2' }
      }).amountRange
    ).toEqual({ from: '1,5', to: '2' })
  })

  it('valide les tags contre le catalogue, sans doublon ni intersection', () => {
    expect(() =>
      BulkOperationQueryDefinitionSchema.parse({ ...base(), requiredTags: ['inconnu'] })
    ).toThrow(/Tag inconnu/)
    expect(() =>
      BulkOperationQueryDefinitionSchema.parse({
        ...base(),
        requiredTags: ['décès', 'décès']
      })
    ).toThrow(/dupliqué/)
    expect(() =>
      BulkOperationQueryDefinitionSchema.parse({
        ...base(),
        requiredTags: ['décès'],
        excludedTags: ['décès']
      })
    ).toThrow(/à la fois requis et exclu/)
  })
})

describe('compile_query', () => {
  it('encapsule exactement le builder SQL de la vue Impayés', () => {
    const ledger = build_ledger_view_sql(
      toMeta(movementColumns),
      toMeta(bauxColumns),
      toMeta(patrimoineColumns),
      true
    )
    const compiled = compile_query(
      base(),
      movementColumnSet,
      true,
      bauxColumnSet,
      patrimoineColumnSet
    )
    expect(compiled.sql).toContain(`FROM (${ledger}) ledger`)
    expect(compiled.sql.replace(ledger, '')).not.toContain('LIMIT')
  })

  it('conserve solde positif, dernier mouvement, lot, coordonnées et ratio arrondi', () => {
    const db = database()
    db.run(`INSERT INTO comptes VALUES
      ('LOC-1', 'CLI-1', 'LOT-1', '2026-01-01', '2026-02-28', 300),
      ('LOC-1', 'CLI-1', 'LOT-1', '2026-02-01', '2026-02-28', 155),
      ('LOC-0', 'CLI-0', 'LOT-0', '2026-01-01', '2026-02-28', 0)`)
    db.run(`INSERT INTO baux VALUES
      ('LOC-1', 'CLI-1', 'LOT-1', 'new@example.org', '+33612345678', '2025-01-01', NULL)`)
    db.run(`INSERT INTO patrimoine VALUES
      ('LOT-1', 'LOC-1', '1 rue Neuve', 250, 50)`)
    db.run(`INSERT INTO contacts VALUES
      ('new@example.org', 'ok', ''), ('+33612345678', 'rcs_compatible', '')`)

    const rows = run(db, base())
    expect(rows).toEqual([
      expect.objectContaining({
        id_locataire: 'LOC-1',
        solde_locataire: 455,
        ratio_dette_loyer: 1.5,
        id_client: 'CLI-1',
        email_locataire: 'new@example.org',
        telephone_locataire: '+33612345678',
        adresse: '1 rue Neuve',
        email_status: 'ok',
        telephone_status: 'rcs_compatible'
      })
    ])
    db.close()
  })

  it('applique les deux ranges inclusivement et exclut un ratio NULL quand actif', () => {
    const db = database()
    db.run(`INSERT INTO comptes VALUES
      ('MIN', 'C1', 'L1', '2026-01-01', '2026-01-31', 100),
      ('MAX', 'C2', 'L2', '2026-01-01', '2026-01-31', 200),
      ('NULL-RATIO', 'C3', 'L3', '2026-01-01', '2026-01-31', 150)`)
    db.run(`INSERT INTO patrimoine VALUES
      ('L1', 'MIN', NULL, 80, 20), ('L2', 'MAX', NULL, 100, 0)`)

    expect(
      run(db, {
        ...base(),
        amountRange: { from: '100', to: '200' },
        unpaidMonthsRange: { from: '1', to: '2' }
      }).map((row) => row['id_locataire'])
    ).toEqual(['MAX', 'MIN'])
    db.close()
  })

  it('applique requiredTags en ALL et excludedTags en NONE sur le dernier snapshot', () => {
    const db = database()
    for (const id of ['ALL', 'OLD', 'NONE']) {
      db.run(`INSERT INTO comptes VALUES (?, ?, NULL, '2026-01-01', '2026-01-31', 100)`, [id, id])
    }
    db.run(`INSERT INTO activites
      (id, id_locataire, type, date_creation, contenu, rattachement) VALUES
      (1, 'ALL', 'case_tag_change', '2026-01-01', '{"version":1,"tags_precedents":[],"tags":["décès","+65 ans"]}', 'repayment:ALL'),
      (2, 'OLD', 'case_tag_change', '2026-01-01', '{"version":1,"tags_precedents":[],"tags":["décès","+65 ans"]}', 'repayment:OLD'),
      (3, 'OLD', 'case_tag_change', '2026-02-01', '{"version":1,"tags_precedents":["décès","+65 ans"],"tags":["décès","Redémarrage APL"]}', 'repayment:OLD'),
      (4, 'ALL', 'case_tag_change', '2099-01-01', '{"version":1,"tags_precedents":[],"tags":["Redémarrage APL"]}', 'tickets:REQ-ALL')`)

    expect(
      run(db, {
        ...base(),
        requiredTags: ['décès', '+65 ans'],
        excludedTags: ['Redémarrage APL']
      }).map((row) => row['id_locataire'])
    ).toEqual(['ALL'])
    expect(
      run(db, { ...base(), excludedTags: ['décès'] }).map((row) => row['id_locataire'])
    ).toEqual(['NONE'])
    db.close()
  })

  it('ne tronque pas une audience supérieure à 2000 lignes', () => {
    const db = database()
    db.run(`WITH RECURSIVE ids(n) AS (
      SELECT 1 UNION ALL SELECT n + 1 FROM ids WHERE n < 2005
    )
    INSERT INTO comptes
    SELECT 'LOC-' || n, 'CLI-' || n, NULL, '2026-01-01', '2026-01-31', 1 FROM ids`)
    expect(run(db, base())).toHaveLength(2005)
    db.close()
  })
})
