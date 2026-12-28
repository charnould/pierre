import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  type BulkOperationQueryDefinition,
  emptyBulkOperationQueryDefinition
} from '../../../../../shared/bulk-operations'
import {
  BulkOperationQueryDefinitionSchema,
  compileQuery,
  executeQuery
} from '../../../../utils/bulk/query'
import type { LedgerColumnMeta } from '../../../../utils/ledger/schema'
import { buildLedgerViewSql } from '../../../../utils/ledger/view'
import baselineSql from '../../../../utils/migrations/000.sql' with { type: 'text' }
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

withTestDatastore('bulk_query_schema', {
  init: 'migrate',
  afterInit: () => seedInstanceSetup()
})

const movementColumns = ['id_bail', 'exigible_le', 'variation_dette_ttc_en_euros']
const movementColumnSet = new Set(movementColumns)
const bauxColumns = [
  'id_bail',
  'id_client',
  'id_lot_principal',
  'emails_titulaires',
  'telephones_titulaires',
  'debut_bail_le',
  'fin_juridique_bail_le'
]
const bauxColumnSet = new Set(bauxColumns)
const patrimoineColumns = [
  'id_lot',
  'id_bail_occupant',
  'adresse_voie',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros'
]
const patrimoineColumnSet = new Set(patrimoineColumns)

function toMeta(names: string[]): LedgerColumnMeta[] {
  return names.map((name) => ({ name, type: 'TEXT' }))
}

function base(): BulkOperationQueryDefinition {
  return emptyBulkOperationQueryDefinition()
}

function database(): Database {
  const db = new Database(':memory:')
  db.run(baselineSql)
  db.run(`CREATE TABLE ecritures_locataires (
    id_bail TEXT, exigible_le TEXT, variation_dette_ttc_en_euros REAL
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT, id_client TEXT, id_lot_principal TEXT,
    emails_titulaires TEXT, telephones_titulaires TEXT,
    debut_bail_le TEXT, fin_juridique_bail_le TEXT
  )`)
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT, id_bail_occupant TEXT, adresse_voie TEXT,
    loyer_mensuel_hors_charges_en_euros REAL, charges_mensuelles_en_euros REAL
  )`)
  return db
}

function run(db: Database, definition: BulkOperationQueryDefinition) {
  return executeQuery(
    db,
    compileQuery(definition, movementColumnSet, true, bauxColumnSet, patrimoineColumnSet, true)
  )
}

describe('BulkOperationQueryDefinitionSchema', () => {
  it('valide strictement les bornes', () => {
    for (const range of [{ from: 'Infinity' }, { from: 'abc' }, { from: '2', to: '1' }]) {
      expect(() =>
        BulkOperationQueryDefinitionSchema.parse({
          ...base(),
          amountRange: range
        })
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
      BulkOperationQueryDefinitionSchema.parse({
        ...base(),
        requiredTags: ['inconnu']
      })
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
    const ledger = buildLedgerViewSql(toMeta(bauxColumns), toMeta(patrimoineColumns), true)
    const compiled = compileQuery(
      base(),
      movementColumnSet,
      true,
      bauxColumnSet,
      patrimoineColumnSet
    )
    expect(compiled.sql).toContain(`FROM (${ledger}) ledger`)
    expect(compiled.sql.replace(ledger, '')).not.toContain('LIMIT')
  })

  it('conserve solde positif, lot, coordonnées et ratio arrondi', () => {
    const db = database()
    db.run(`INSERT INTO lease_balances VALUES ('LOC-1', 45500), ('LOC-0', 0)`)
    db.run(`INSERT INTO baux VALUES
      ('LOC-1', 'CLI-1', 'LOT-1', 'new@example.org', '+33612345678', '2025-01-01', NULL)`)
    db.run(`INSERT INTO patrimoine VALUES
      ('LOT-1', 'LOC-1', '1 rue Neuve', 250, 50)`)
    db.run(`INSERT INTO contacts VALUES
      ('new@example.org', 'ok', '2026-01-01T00:00:00Z'),
      ('+33612345678', 'rcs_compatible', '2026-01-01T00:00:00Z')`)

    const rows = run(db, base())
    expect(rows).toEqual([
      expect.objectContaining({
        id_bail: 'LOC-1',
        solde_locataire: 455,
        ratio_dette_loyer: 1.5,
        id_client: 'CLI-1',
        emails_titulaires: 'new@example.org',
        telephones_titulaires: '+33612345678',
        adresse_voie: '1 rue Neuve',
        email_status: 'ok',
        telephone_status: 'rcs_compatible'
      })
    ])
    db.close()
  })

  it('applique les deux ranges inclusivement et exclut un ratio NULL quand actif', () => {
    const db = database()
    db.run(
      `INSERT INTO lease_balances VALUES ('MIN', 10000), ('MAX', 20000), ('NULL-RATIO', 15000)`
    )
    db.run(`INSERT INTO baux VALUES
      ('MIN', 'C1', 'L1', NULL, NULL, NULL, NULL),
      ('MAX', 'C2', 'L2', NULL, NULL, NULL, NULL),
      ('NULL-RATIO', 'C3', 'L3', NULL, NULL, NULL, NULL)`)
    db.run(`INSERT INTO patrimoine VALUES
      ('L1', 'MIN', NULL, 80, 20), ('L2', 'MAX', NULL, 100, 0)`)

    expect(
      run(db, {
        ...base(),
        amountRange: { from: '100', to: '200' },
        unpaidMonthsRange: { from: '1', to: '2' }
      }).map((row) => row['id_bail'])
    ).toEqual(['MAX', 'MIN'])
    db.close()
  })

  it('applique requiredTags en ALL et excludedTags en NONE depuis activites', () => {
    const db = database()
    for (const id of ['ALL', 'OLD', 'NONE']) {
      db.run(`INSERT INTO lease_balances VALUES (?, 10000)`, [id])
      db.run(`INSERT INTO baux VALUES (?, ?, NULL, NULL, NULL, NULL, NULL)`, [id, id])
    }
    db.run(`INSERT INTO activites (module, type, id_dossier, date_heure, modifie_le, auteur, objet, details) VALUES
      ('impayes', 'changement', 'ALL', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '@alice', 'etiquettes', '{"avant":[],"apres":["décès","+65 ans"]}'),
      ('impayes', 'changement', 'OLD', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', '@alice', 'etiquettes', '{"avant":[],"apres":["décès","Redémarrage APL"]}'),
      ('reclamations', 'changement', 'ALL', '2099-01-01T00:00:00Z', '2099-01-01T00:00:00Z', '@alice', 'etiquettes', '{"avant":[],"apres":["Redémarrage APL"]}')`)

    expect(
      run(db, {
        ...base(),
        requiredTags: ['décès', '+65 ans'],
        excludedTags: ['Redémarrage APL']
      }).map((row) => row['id_bail'])
    ).toEqual(['ALL'])
    expect(run(db, { ...base(), excludedTags: ['décès'] }).map((row) => row['id_bail'])).toEqual([
      'NONE'
    ])
    db.close()
  })

  it('ne tronque pas une audience supérieure à 2000 lignes', () => {
    const db = database()
    db.run(`WITH RECURSIVE ids(n) AS (
      SELECT 1 UNION ALL SELECT n + 1 FROM ids WHERE n < 2005
    )
    INSERT INTO lease_balances
    SELECT 'LOC-' || n, 100 FROM ids`)
    expect(run(db, base())).toHaveLength(2005)
    db.close()
  })
})
