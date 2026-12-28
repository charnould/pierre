import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { LedgerColumnMeta } from '../../../../shared/ledger'
import { openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { buildLedgerViewSql } from '../../../utils/ledger/view'
import { migrateDatastore } from '../../../utils/migrations'

let tempDir: string
let db: Database

function explain(sql: string, params: Array<string | number> = []): string[] {
  return db
    .query<{ detail: string }, Array<string | number>>(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...params)
    .map((row) => row.detail)
}

beforeAll(async () => {
  tempDir = mkdtempSync(join(tmpdir(), 'pierre-query-plans-'))
  const dbPath = join(tempDir, 'datastore.sqlite')
  await migrateDatastore(dbPath)
  db = openDatastore({ path: dbPath })

  // Create canonical Core Data HLM v1.0 tables (inline PRIMARY KEY + secondary indexes)
  db.run(`CREATE TABLE communes (
    code_commune_insee TEXT PRIMARY KEY NOT NULL,
    nom_commune TEXT NOT NULL
  )`)
  db.run(`CREATE TABLE ecritures_locataires (
    id_ecriture TEXT PRIMARY KEY NOT NULL,
    id_bail TEXT NOT NULL,
    exigible_le TEXT NOT NULL,
    categorie_ecriture TEXT,
    variation_dette_ttc_en_euros REAL NOT NULL
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY NOT NULL,
    id_client TEXT NOT NULL,
    id_lot_principal TEXT NOT NULL,
    debut_bail_le TEXT NOT NULL,
    fin_juridique_bail_le TEXT,
    liberation_physique_le TEXT,
    emails_titulaires TEXT,
    telephones_titulaires TEXT
  )`)
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY NOT NULL,
    id_bail_occupant TEXT,
    batiment TEXT,
    adresse_voie TEXT,
    code_commune_insee TEXT NOT NULL,
    loyer_mensuel_hors_charges_en_euros REAL,
    charges_mensuelles_en_euros REAL
  )`)
  db.run(`CREATE TABLE reclamations (
    id_reclamation TEXT PRIMARY KEY NOT NULL,
    id_bail TEXT,
    id_client_declarant TEXT,
    id_lot TEXT,
    date_heure_creation TEXT NOT NULL,
    message_initial TEXT
  )`)
  db.run(`CREATE TABLE candidatures (
    id_candidature TEXT PRIMARY KEY NOT NULL,
    id_lot TEXT NOT NULL
  )`)
  db.run(`CREATE TABLE prestations_travaux (
    id_prestation TEXT PRIMARY KEY NOT NULL,
    id_commande TEXT NOT NULL,
    id_bail TEXT,
    id_lot TEXT,
    id_reclamation TEXT
  )`)
  ensureDatastoreIndexes(db)

  db.run('BEGIN')
  const insertCommune = db.prepare(
    'INSERT INTO communes (code_commune_insee, nom_commune) VALUES (?, ?)'
  )
  for (let c = 1; c <= 50; c += 1) {
    insertCommune.run(`751${String(c).padStart(2, '0')}`, `Commune ${c}`)
  }
  const insertActivity = db.prepare(
    `INSERT INTO activites (
      module, type, id_dossier, id_bail, id_lot, id_reclamation, id_client,
      date_heure, modifie_le, echeance_le, auteur, canal, statut, objet, contenu, details,
      reference_fournisseur, technique
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`
  )
  const insertBalance = db.prepare(
    `INSERT INTO lease_balances (id_bail, balance_cents) VALUES (?, ?)`
  )
  const insertBail = db.prepare(
    `INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, emails_titulaires, telephones_titulaires)
     VALUES (?, ?, ?, '2020-01-01', ?, ?)`
  )
  const insertPatrimoine = db.prepare(
    `INSERT INTO patrimoine (id_lot, id_bail_occupant, batiment, adresse_voie, code_commune_insee, loyer_mensuel_hors_charges_en_euros, charges_mensuelles_en_euros)
     VALUES (?, ?, 'Bat A', '10 rue de la Paix', '75101', 500, 100)`
  )
  const insertReclamation = db.prepare(
    `INSERT INTO reclamations (id_reclamation, id_bail, id_client_declarant, id_lot, date_heure_creation, message_initial)
     VALUES (?, ?, ?, ?, '2026-07-01T08:00:00', 'Fuite')`
  )
  const insertEcriture = db.prepare(
    `INSERT INTO ecritures_locataires (id_ecriture, id_bail, exigible_le, categorie_ecriture, variation_dette_ttc_en_euros)
     VALUES (?, ?, '2026-07-05', 'loyer_principal', 500)`
  )

  for (let i = 1; i <= 500; i += 1) {
    const bail = `BAIL-${i}`
    const cli = `CLI-${i}`
    const lot = `LOT-${i}`
    const rec = `REC-${i}`
    const ts = `2026-08-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`
    insertBail.run(bail, cli, lot, `loc${i}@example.fr`, `+336${String(i).padStart(8, '0')}`)
    insertPatrimoine.run(lot, bail)
    insertBalance.run(bail, i % 3 === 0 ? 0 : i * 1000)
    insertEcriture.run(`ECR-${i}`, bail)
    insertReclamation.run(rec, bail, cli, lot)

    insertActivity.run(
      'reclamations',
      'changement',
      rec,
      bail,
      lot,
      rec,
      cli,
      ts,
      null,
      '@alice',
      null,
      null,
      'etape',
      null,
      JSON.stringify({
        avant: null,
        apres: i <= 20 ? 'a_traiter' : i % 2 === 0 ? 'en_cours' : 'clos'
      }),
      null,
      null
    )
    insertActivity.run(
      'impayes',
      'changement',
      bail,
      bail,
      lot,
      null,
      cli,
      ts,
      null,
      '@alice',
      null,
      null,
      'etape',
      null,
      JSON.stringify({
        avant: null,
        apres: i % 2 === 0 ? 'amiable' : 'non_traites'
      }),
      null,
      null
    )

    if (i % 5 === 0) {
      insertActivity.run(
        i % 2 === 0 ? 'impayes' : 'reclamations',
        'tache',
        i % 2 === 0 ? bail : rec,
        bail,
        lot,
        i % 2 === 0 ? null : rec,
        cli,
        ts,
        `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
        '@alice',
        null,
        'ouvert',
        `Task ${i}`,
        null,
        JSON.stringify({ assignes: ['@alice'] }),
        null,
        null
      )
    } else if (i % 10 === 1) {
      insertActivity.run(
        'campagnes',
        'campagne',
        'bulk-1',
        null,
        null,
        null,
        null,
        ts,
        null,
        '@alice',
        null,
        'reussi',
        'Relance',
        null,
        JSON.stringify({
          source: 'impayes',
          mode: 'envoi',
          totaux: { total: 1, reussis: 1 }
        }),
        `exec-${i}`,
        null
      )
    } else {
      insertActivity.run(
        i % 2 === 0 ? 'impayes' : 'reclamations',
        'note',
        i % 2 === 0 ? bail : rec,
        bail,
        lot,
        i % 2 === 0 ? null : rec,
        cli,
        ts,
        null,
        i % 2 === 0 ? '@alice' : '@bob',
        null,
        null,
        null,
        `Note ${i}`,
        null,
        null,
        null
      )
    }
  }
  db.run('COMMIT')
  db.run('ANALYZE')
})

afterAll(() => {
  db.close()
  rmSync(tempDir, { recursive: true, force: true })
})

function assertNoScanOrTempBtree(plan: string[]) {
  const joined = plan.join('\n')
  expect(joined).not.toMatch(/\bSCAN\b/)
  expect(joined).not.toMatch(/USE TEMP B-TREE/)
}

describe('EXPLAIN QUERY PLAN guarantees (Core Data HLM v1.0 & activites)', () => {
  test('Open tasks ordered by echeance_le uses idx_activites_ouvertes without SCAN or TEMP B-TREE', () => {
    const plan = explain(
      `SELECT a.*
       FROM activites a
       WHERE a.type = 'tache'
         AND a.statut = 'ouvert'
       ORDER BY a.echeance_le ASC, a.id_activite ASC
       LIMIT 50 OFFSET 0`
    )
    assertNoScanOrTempBtree(plan)
    expect(plan.join('\n')).toContain('idx_activites_ouvertes')
  })

  test('Dossier timeline uses idx_activites_dossier without SCAN or TEMP B-TREE', () => {
    const plan = explain(
      `SELECT a.*
       FROM activites a
       WHERE a.module = ? AND a.id_dossier = ?
       ORDER BY a.date_heure DESC, a.id_activite DESC
       LIMIT 100 OFFSET 0`,
      ['impayes', 'BAIL-10']
    )
    assertNoScanOrTempBtree(plan)
    expect(plan.join('\n')).toContain('idx_activites_dossier')
  })

  test('Activities by id_bail IN (?, ?) uses idx_activites_bail without SCAN', () => {
    const plan = explain(
      `SELECT a.*
       FROM activites a
       WHERE a.id_bail IN (?, ?)
       ORDER BY a.date_heure DESC, a.id_activite DESC`,
      ['BAIL-1', 'BAIL-2']
    )
    expect(plan.join('\n')).not.toMatch(/\bSCAN\b/)
    expect(plan.join('\n')).toContain('idx_activites_bail')
  })

  test('Activities by id_lot uses idx_activites_lot without SCAN or TEMP B-TREE', () => {
    const plan = explain(
      `SELECT a.*
       FROM activites a
       WHERE a.id_lot = ?
       ORDER BY a.date_heure DESC, a.id_activite DESC`,
      ['LOT-1']
    )
    assertNoScanOrTempBtree(plan)
    expect(plan.join('\n')).toContain('idx_activites_lot')
  })

  test('State changes per module/field/dossier use idx_activites_changements without SCAN or TEMP B-TREE', () => {
    const plan = explain(
      `SELECT details FROM activites
       WHERE module = ? AND type = 'changement' AND objet = ? AND id_dossier = ?
       ORDER BY date_heure DESC, id_activite DESC
       LIMIT 1`,
      ['reclamations', 'etape', 'REC-1']
    )
    assertNoScanOrTempBtree(plan)
    expect(plan.join('\n')).toContain('idx_activites_changements')
  })

  test('Provider reference lookup uses idx_activites_fournisseur without SCAN', () => {
    const plan = explain(`SELECT * FROM activites WHERE reference_fournisseur = ?`, ['exec-11'])
    assertNoScanOrTempBtree(plan)
    expect(plan.join('\n')).toContain('idx_activites_fournisseur')
  })

  test('Board Impayés never scans ecritures_locataires and uses idx_lease_balances_debt + PK joins', () => {
    const bauxCols = db
      .query<LedgerColumnMeta, []>('PRAGMA table_info("baux")')
      .all()
      .map(({ name, type }) => ({ name, type }))
    const patCols = db
      .query<LedgerColumnMeta, []>('PRAGMA table_info("patrimoine")')
      .all()
      .map(({ name, type }) => ({ name, type }))
    const viewSql = buildLedgerViewSql(bauxCols, patCols, true, true, 50)
    const plan = explain(
      `SELECT v.*
       FROM (${viewSql}) v
       ORDER BY v.solde_locataire DESC, v.id_bail ASC
       LIMIT 50 OFFSET 0`
    )
    const joined = plan.join('\n')
    expect(joined).not.toContain('ecritures_locataires')
    expect(joined).not.toMatch(
      /\bSCAN (?:baux|bx|patrimoine|lot|communes|com|lease_balances|contacts|email_c|tel_c|activites)\b/
    )
    expect(joined).toContain('idx_lease_balances_debt')
    expect(joined).toContain('sqlite_autoindex_baux_1')
    expect(joined).toContain('sqlite_autoindex_patrimoine_1')
    expect(joined).toContain('sqlite_autoindex_communes_1')
    expect(joined).toContain('idx_activites_dossier_impayes_actif')
  })
})
