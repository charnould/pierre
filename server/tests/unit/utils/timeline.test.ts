import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { computeLeaseStatus } from '../../../../shared/lease-status'
import { openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { writeOttoCoreMetaInDb } from '../../../utils/knowledge/knowledge-sources'
import { migrateDatastore } from '../../../utils/migrations'
import { getTimeline, MAX_TIMELINE_EVENTS } from '../../../utils/timeline'

async function withTempDb(run: (db: Database) => void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pierre-timeline-unit-'))
  const dbPath = join(dir, 'datastore.sqlite')
  await migrateDatastore(dbPath)
  const db = openDatastore({ path: dbPath })
  try {
    run(db)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

function createCoreDataTables(db: Database): void {
  db.run(`CREATE TABLE communes (
    code_commune_insee TEXT PRIMARY KEY NOT NULL,
    nom_commune TEXT NOT NULL,
    code_departement TEXT
  )`)
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY NOT NULL,
    id_bail_occupant TEXT,
    ids_lots_annexes TEXT,
    nature_du_lot TEXT,
    statut_patrimonial TEXT,
    code_commune_insee TEXT,
    code_departement TEXT,
    residence TEXT,
    batiment TEXT,
    entree TEXT,
    numero_etage INTEGER,
    nombre_de_pieces INTEGER,
    surface_en_m2 REAL,
    annee_construction INTEGER,
    classe_dpe TEXT,
    est_en_qpv INTEGER,
    est_avec_ascenseur INTEGER,
    gestion_hierarchie TEXT,
    loyer_mensuel_hors_charges_en_euros REAL,
    charges_mensuelles_en_euros REAL,
    adresse_voie TEXT
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY NOT NULL,
    id_client TEXT,
    id_lot_principal TEXT,
    id_candidature TEXT,
    type_titulaire TEXT,
    signature_bail_le TEXT,
    debut_bail_le TEXT,
    etat_des_lieux_entree_prevu_le TEXT,
    etat_des_lieux_entree_realise_le TEXT,
    echeance_assurance_habitation_le TEXT,
    conge_recu_le TEXT,
    pre_etat_des_lieux_sortie_prevu_le TEXT,
    pre_etat_des_lieux_sortie_realise_le TEXT,
    etat_des_lieux_sortie_prevu_le TEXT,
    etat_des_lieux_sortie_realise_le TEXT,
    fin_juridique_bail_le TEXT,
    liberation_physique_le TEXT,
    motif_fin_bail TEXT,
    noms_titulaires TEXT,
    emails_titulaires TEXT,
    telephones_titulaires TEXT
  )`)
  db.run(`CREATE TABLE candidatures (
    id_candidature TEXT PRIMARY KEY NOT NULL,
    id_lot TEXT NOT NULL,
    contingent_reservataire TEXT,
    proposition_emise_le TEXT,
    proposition_expire_le TEXT,
    visite_logement_prevue_le TEXT,
    visite_logement_realisee_le TEXT,
    acceptation_candidat_le TEXT,
    refus_candidat_le TEXT,
    motifs_refus_candidat TEXT,
    inscription_caleol_le TEXT,
    seance_caleol_prevue_le TEXT,
    seance_caleol_tenue_le TEXT,
    decision_caleol TEXT,
    rang_caleol INTEGER,
    numero_demande_sne TEXT,
    nom_candidat TEXT
  )`)
  db.run(`CREATE TABLE reclamations (
    id_reclamation TEXT PRIMARY KEY NOT NULL,
    id_bail TEXT,
    id_lot TEXT,
    id_client_declarant TEXT,
    date_heure_creation TEXT NOT NULL,
    date_heure_cloture TEXT,
    canal_entree TEXT,
    service_en_charge_hierarchie TEXT,
    message_initial TEXT
  )`)
  db.run(`CREATE TABLE prestations_travaux (
    id_prestation TEXT PRIMARY KEY NOT NULL,
    id_commande TEXT NOT NULL,
    id_bail TEXT,
    id_lot TEXT,
    id_reclamation TEXT,
    contexte_intervention TEXT,
    nom_prestataire TEXT,
    montant_engage_ht_en_euros REAL,
    montant_facture_ht_en_euros REAL,
    montant_facture_ttc_en_euros REAL,
    libelle_prestation TEXT,
    commande_emise_le TEXT,
    debut_travaux_prevu_le TEXT,
    debut_travaux_reel_le TEXT,
    fin_travaux_prevue_le TEXT,
    fin_travaux_reelle_le TEXT,
    facturation_soldee_le TEXT
  )`)
  db.run(`CREATE TABLE ecritures_locataires (
    id_ecriture TEXT PRIMARY KEY NOT NULL,
    id_bail TEXT NOT NULL,
    exigible_le TEXT NOT NULL,
    variation_dette_ttc_en_euros REAL NOT NULL,
    categorie_ecriture TEXT,
    mois_concerne TEXT,
    libelle_ecriture TEXT,
    compte_comptable TEXT,
    id_commande TEXT
  )`)
  ensureDatastoreIndexes(db)
}

describe('getTimeline — EXPLAIN QUERY PLAN (zero SCAN, zero TEMP B-TREE)', () => {
  test('every hot query in getTimeline uses its index without SCAN or TEMP B-TREE', async () => {
    await withTempDb((db) => {
      createCoreDataTables(db)
      db.run('BEGIN')
      const insCommune = db.prepare(
        'INSERT INTO communes (code_commune_insee, nom_commune, code_departement) VALUES (?, ?, ?)'
      )
      insCommune.run('21231', 'Dijon', '21')
      const insPat = db.prepare(
        `INSERT INTO patrimoine (id_lot, id_bail_occupant, nature_du_lot, statut_patrimonial, code_commune_insee, loyer_mensuel_hors_charges_en_euros, charges_mensuelles_en_euros)
         VALUES (?, ?, 'logement', 'en_exploitation', '21231', 410, 140)`
      )
      const insBail = db.prepare(
        `INSERT INTO baux (id_bail, id_client, id_lot_principal, id_candidature, debut_bail_le)
         VALUES (?, ?, ?, ?, '2023-01-01')`
      )
      const insCand = db.prepare(
        `INSERT INTO candidatures (id_candidature, id_lot, proposition_emise_le, seance_caleol_tenue_le, decision_caleol)
         VALUES (?, ?, '2022-11-01', '2022-12-01', 'attribue')`
      )
      const insRec = db.prepare(
        `INSERT INTO reclamations (id_reclamation, id_bail, id_lot, date_heure_creation, message_initial)
         VALUES (?, ?, ?, '2026-05-01T08:00:00Z', 'Fuite')`
      )
      const insBt = db.prepare(
        `INSERT INTO prestations_travaux (id_prestation, id_commande, id_bail, id_lot, id_reclamation, commande_emise_le)
         VALUES (?, ?, ?, ?, ?, '2026-05-02')`
      )
      const insEcr = db.prepare(
        `INSERT INTO ecritures_locataires (id_ecriture, id_bail, exigible_le, variation_dette_ttc_en_euros, categorie_ecriture)
         VALUES (?, ?, ?, ?, ?)`
      )
      const insAct = db.prepare(
        `INSERT INTO activites (module, type, id_dossier, id_bail, id_lot, date_heure, modifie_le, auteur, statut, objet, contenu, details)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, '@alice', ?7, ?8, ?9, ?10)`
      )

      for (let i = 1; i <= 500; i += 1) {
        const bail = `BAIL-${i}`
        const lot = `LOT-${i}`
        const cli = `CLI-${i}`
        const rec = `REC-${i}`
        const cand = `CAND-${i}`
        insPat.run(lot, bail)
        insBail.run(bail, cli, lot, cand)
        insCand.run(cand, lot)
        insRec.run(rec, bail, lot)
        insBt.run(`BT-${i}-01`, `BT-${i}`, bail, lot, rec)
        insEcr.run(`ECR-${i}-1`, bail, '2026-05-01', 550, 'loyer_principal')
        insEcr.run(`ECR-${i}-2`, bail, '2026-05-05', -270, 'encaissement_locataire')
        insEcr.run(`ECR-${i}-3`, bail, '2026-05-10', 25, 'frais')
        insAct.run(
          'impayes',
          'note',
          bail,
          bail,
          lot,
          '2026-05-15T10:00:00Z',
          null,
          null,
          'Note',
          null
        )
      }
      db.run('COMMIT')
      db.run('ANALYZE')

      function explain(sql: string, params: Array<string | number>): string {
        return db
          .query<{ detail: string }, Array<string | number>>(`EXPLAIN QUERY PLAN ${sql}`)
          .all(...params)
          .map((r) => r.detail)
          .join('\n')
      }

      const queries: Array<[string, string, Array<string | number>]> = [
        ['baux PK', 'SELECT * FROM "baux" WHERE "id_bail" = ? LIMIT 1', ['BAIL-10']],
        [
          'baux client',
          'SELECT * FROM "baux" WHERE "id_client" = ? AND "id_bail" != ?',
          ['CLI-10', 'BAIL-10']
        ],
        ['baux lot', 'SELECT * FROM "baux" WHERE "id_lot_principal" = ?', ['LOT-10']],
        ['patrimoine PK', 'SELECT * FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1', ['LOT-10']],
        [
          'patrimoine occupant',
          'SELECT "id_bail_occupant" FROM "patrimoine" WHERE "id_bail_occupant" IN (?)',
          ['BAIL-10']
        ],
        ['candidatures lot', 'SELECT * FROM "candidatures" WHERE "id_lot" = ?', ['LOT-10']],
        [
          'reclamations bail + CARL',
          `SELECT r.id_reclamation, q.output FROM "reclamations" r LEFT JOIN "model_qualifications" q ON q.table_name = 'reclamations' AND q.item_id = r.id_reclamation WHERE r.id_bail = ?`,
          ['BAIL-10']
        ],
        [
          'prestations_travaux bail + CARL',
          `SELECT p.id_prestation, q.output FROM "prestations_travaux" p LEFT JOIN "model_qualifications" q ON q.table_name = 'prestations_travaux' AND q.item_id = p.id_prestation WHERE p."id_bail" = ?`,
          ['BAIL-10']
        ],
        [
          'prestations_travaux rec',
          'SELECT * FROM "prestations_travaux" WHERE "id_reclamation" = ?',
          ['REC-10']
        ],
        [
          'prestations_travaux lot',
          'SELECT * FROM "prestations_travaux" WHERE "id_lot" = ?',
          ['LOT-10']
        ],
        [
          'prestations_travaux commande',
          'SELECT * FROM "prestations_travaux" WHERE "id_commande" = ?',
          ['BT-10']
        ],
        [
          'ecritures 1-pass',
          `SELECT COUNT(*) FROM "ecritures_locataires" WHERE "id_bail" = ? AND "exigible_le" >= '0' AND "exigible_le" < ':'`,
          ['BAIL-10']
        ],
        [
          'ecritures journal',
          `SELECT id_ecriture FROM "ecritures_locataires" WHERE "id_bail" = ? AND "exigible_le" >= '0' AND "exigible_le" <= ? AND "categorie_ecriture" IN ('frais','rejet_paiement') ORDER BY "exigible_le" DESC LIMIT 2001`,
          ['BAIL-10', '2026-06-15']
        ],
        [
          'activites bail',
          `SELECT id_activite FROM activites WHERE id_bail = ? AND date_heure <= ? AND type != 'brouillon_ia' ORDER BY date_heure DESC, id_activite DESC LIMIT 2001`,
          ['BAIL-10', '2026-06-15T09:00:00Z']
        ],
        [
          'activites lot',
          `SELECT id_activite FROM activites WHERE id_lot = ? AND date_heure <= ? AND type != 'brouillon_ia' ORDER BY date_heure DESC, id_activite DESC LIMIT 2001`,
          ['LOT-10', '2026-06-15T09:00:00Z']
        ],
        [
          'activites dossier',
          `SELECT id_activite FROM activites WHERE module = 'reclamations' AND id_dossier = ? AND date_heure <= ? AND type != 'brouillon_ia' ORDER BY date_heure DESC, id_activite DESC LIMIT 2001`,
          ['REC-10', '2026-06-15T09:00:00Z']
        ],
        [
          'dossier_impayes actif',
          `SELECT id_activite FROM activites WHERE id_bail = ? AND type = 'dossier_impayes' AND statut IN ('brouillon', 'finalise') AND date_heure <= ? LIMIT 1`,
          ['BAIL-10', '2026-06-15T09:00:00Z']
        ]
      ]

      for (const [label, sql, params] of queries) {
        const plan = explain(sql, params)
        expect(plan, label).not.toMatch(/\bSCAN\b/)
        expect(plan, label).not.toMatch(/USE TEMP B-TREE/)
      }
    })
  })
})

describe('getTimeline — 3-layer envelope, anchors, alerts, finances, threads & zero PII', () => {
  test('computes the 5 exclusive LeaseStatus values including OSDT', () => {
    expect(computeLeaseStatus({ debut_bail_le: '2026-07-01' }, '2026-06-15')).toBe('a_venir')
    expect(
      computeLeaseStatus(
        { debut_bail_le: '2023-01-01', fin_juridique_bail_le: '2026-05-31' },
        '2026-06-15'
      )
    ).toBe('occupant_sans_droit_ni_titre')
    expect(
      computeLeaseStatus(
        {
          debut_bail_le: '2023-01-01',
          fin_juridique_bail_le: '2026-05-31',
          liberation_physique_le: '2026-05-31'
        },
        '2026-06-15',
        true
      )
    ).toBe('occupant_sans_droit_ni_titre')
    expect(
      computeLeaseStatus(
        {
          debut_bail_le: '2023-01-01',
          fin_juridique_bail_le: '2026-05-31',
          liberation_physique_le: '2026-05-31'
        },
        '2026-06-15',
        false
      )
    ).toBe('termine')
    expect(
      computeLeaseStatus(
        {
          debut_bail_le: '2023-01-01',
          conge_recu_le: '2026-05-28',
          fin_juridique_bail_le: '2026-08-31'
        },
        '2026-06-15'
      )
    ).toBe('en_preavis')
    expect(computeLeaseStatus({ debut_bail_le: '2023-01-01' }, '2026-06-15')).toBe('actif')
  })

  test('returns null on empty or unknown anchor target', async () => {
    await withTempDb((db) => {
      createCoreDataTables(db)
      expect(getTimeline(db, { anchor: { type: 'bail', id: '   ' } })).toBeNull()
      expect(getTimeline(db, { anchor: { type: 'bail', id: 'UNKNOWN' } })).toBeNull()
      expect(getTimeline(db, { anchor: { type: 'reclamation', id: 'UNKNOWN' } })).toBeNull()
      expect(getTimeline(db, { anchor: { type: 'lot', id: 'UNKNOWN' } })).toBeNull()
    })
  })

  test('projects the complete 3-layer envelope (alerts, lot, finances, suivi, threads, scheduled vs observed) with zero PII', async () => {
    await withTempDb((db) => {
      createCoreDataTables(db)
      const asOf = '2026-06-15T09:00:00Z'

      // Seed core.meta.json freshness in knowledge_records
      const coreMeta = JSON.stringify({
        version_standard: '1.0',
        fuseau_horaire_iana: 'Europe/Paris',
        extractions: {
          'core.communes.csv': '2026-06-15T06:00:00',
          'core.patrimoine.csv': '2026-06-15T06:00:00',
          'core.baux.csv': '2026-06-15T06:00:00',
          'core.ecritures_locataires.csv': '2026-06-14T23:00:00',
          'core.reclamations.csv': '2026-06-15T06:00:00'
        }
      })
      writeOttoCoreMetaInDb(db, new TextEncoder().encode(coreMeta))

      db.run(
        `INSERT INTO communes (code_commune_insee, nom_commune, code_departement)
         VALUES ('21231', 'Dijon', '21')`
      )
      db.run(
        `INSERT INTO patrimoine (
           id_lot, id_bail_occupant, ids_lots_annexes, nature_du_lot, statut_patrimonial,
           code_commune_insee, residence, batiment, entree, numero_etage, nombre_de_pieces,
           surface_en_m2, annee_construction, classe_dpe, est_en_qpv, est_avec_ascenseur,
           gestion_hierarchie, loyer_mensuel_hors_charges_en_euros, charges_mensuelles_en_euros,
           adresse_voie
         ) VALUES (
           'LOT-412', 'BAIL-412', 'PKG-412', 'logement', 'en_exploitation',
           '21231', 'Les Tilleuls', 'Bâtiment B', 'Entrée 2', 2, 3,
           64.5, 1978, 'd', 1, 1,
           'direction_territoriale > agence_nord', 410, 140,
           '12 RUE SECRETE PII 21000 DIJON'
         )`
      )
      db.run(
        `INSERT INTO baux (
           id_bail, id_client, id_lot_principal, id_candidature, type_titulaire,
           debut_bail_le, echeance_assurance_habitation_le, conge_recu_le,
           pre_etat_des_lieux_sortie_prevu_le, etat_des_lieux_sortie_prevu_le,
           fin_juridique_bail_le, motif_fin_bail,
           noms_titulaires, emails_titulaires, telephones_titulaires
         ) VALUES (
           'BAIL-412', 'CLI-188', 'LOT-412', 'CAND-91', 'personne_physique',
           '2023-09-01', '2026-06-01', '2026-05-28',
           '2026-06-10', '2026-08-31',
           '2026-08-31', 'Congé locataire',
           'JEAN DUPONT SECRET', 'jean.secret@example.org', '+33699887766'
         )`
      )
      // Related ended lease with 0 dated ledger rows -> solde_exigible_en_euros: null
      db.run(
        `INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, fin_juridique_bail_le, liberation_physique_le, motif_fin_bail)
         VALUES ('BAIL-OLD', 'CLI-188', 'LOT-108', '2019-02-01', '2023-08-31', '2023-08-31', 'Mutation')`
      )
      db.run(
        `INSERT INTO candidatures (id_candidature, id_lot, contingent_reservataire, seance_caleol_tenue_le, decision_caleol, rang_caleol, numero_demande_sne, nom_candidat)
         VALUES ('CAND-91', 'LOT-412', 'prefecture', '2023-07-18', 'attribue', 1, 'SNE-SECRET-999', 'CANDIDAT SECRET')`
      )
      db.run(
        `INSERT INTO reclamations (id_reclamation, id_bail, id_lot, date_heure_creation, canal_entree, service_en_charge_hierarchie, message_initial)
         VALUES ('REC-42', 'BAIL-412', 'LOT-412', '2026-05-12T08:40:00Z', 'telephone', 'agence_nord', 'Fuite sous évier')`
      )
      db.run(
        `INSERT INTO model_qualifications (table_name, item_id, model_version, output, date_heure)
         VALUES ('reclamations', 'REC-42', 'carl-2.0.0', ?, '2026-05-12T09:00:00Z'),
                ('prestations_travaux', 'BT-210-01', 'carl-2.0.0', ?, '2026-05-14T09:00:00Z'),
                ('prestations_travaux', 'BT-210-02', 'carl-2.0.0', ?, '2026-05-14T09:00:00Z')`,
        [
          JSON.stringify({
            domaine: 'technique',
            motif: 'lavabo_evier_fuite',
            integrite: 'menacee',
            ton: null,
            metiers: ['plomberie'],
            ouvrages: ['sanitaire'],
            lieux: ['logement'],
            espaces: ['cuisine'],
            imputations: ['bailleur'],
            signaux: []
          }),
          JSON.stringify({
            actes: ['remplacement'],
            metiers: ['plomberie'],
            ouvrages: ['sanitaire'],
            lieux: ['logement'],
            espaces: ['cuisine'],
            imputations: [],
            signaux: []
          }),
          JSON.stringify({
            actes: ['frais'],
            metiers: [],
            ouvrages: [],
            lieux: [],
            espaces: [],
            imputations: [],
            signaux: []
          })
        ]
      )
      db.run(
        `INSERT INTO prestations_travaux (id_prestation, id_commande, id_bail, id_lot, id_reclamation, contexte_intervention, nom_prestataire, montant_engage_ht_en_euros, libelle_prestation, commande_emise_le, debut_travaux_prevu_le, fin_travaux_prevue_le)
         VALUES
           ('BT-210-01', 'BT-210', 'BAIL-412', 'LOT-412', 'REC-42', 'entretien_courant', 'Plomberie Martin', 135, 'Remplacement siphon', '2026-05-14', '2026-05-20', '2026-05-28'),
           ('BT-210-02', 'BT-210', 'BAIL-412', 'LOT-412', 'REC-42', 'entretien_courant', 'Plomberie Martin', 50, 'Forfait déplacement', '2026-05-14', '2026-05-20', '2026-05-28')`
      )

      // 6 months of ledger rows: APL received in Jan & Feb, then stopped from Mar -> triggers apl_non_percue_recemment
      // Plus a recent payment rejection + future charge
      const ledgerRows: Array<[string, string, number, string]> = [
        ['E-01-L', '2026-01-01', 550, 'loyer_principal'],
        ['E-01-P', '2026-01-05', -270, 'encaissement_locataire'],
        ['E-01-A', '2026-01-05', -280, 'caf_apl'],
        ['E-02-L', '2026-02-01', 550, 'loyer_principal'],
        ['E-02-P', '2026-02-05', -270, 'encaissement_locataire'],
        ['E-02-A', '2026-02-05', -280, 'caf_apl'],
        ['E-03-L', '2026-03-01', 550, 'loyer_principal'],
        ['E-03-P', '2026-03-05', -270, 'encaissement_locataire'],
        ['E-04-L', '2026-04-01', 550, 'loyer_principal'],
        ['E-04-P', '2026-04-05', -270, 'encaissement_locataire'],
        ['E-05-L', '2026-05-01', 550, 'loyer_principal'],
        ['E-05-P', '2026-05-05', -360, 'encaissement_locataire'],
        ['E-05-R', '2026-05-10', 90, 'rejet_paiement'],
        ['E-06-L', '2026-06-01', 550, 'loyer_principal'],
        ['E-06-C', '2026-06-01', 125.5, 'regularisation_charges'],
        ['E-06-P', '2026-06-05', -360, 'encaissement_locataire'],
        ['E-07-F', '2026-07-01', 550, 'loyer_principal']
      ]
      for (const [id, date, amount, cat] of ledgerRows) {
        db.run(
          `INSERT INTO ecritures_locataires (id_ecriture, id_bail, exigible_le, variation_dette_ttc_en_euros, categorie_ecriture)
           VALUES (?, 'BAIL-412', ?, ?, ?)`,
          [id, date, amount, cat]
        )
      }

      // Activities: changes, active dossier_impayes (with moratoire + chronologie + PII in technique), open overdue task,
      // thread F1 (outbound RCS + unanswered inbound RCS), thread F2 (failed RCS -> SMS fallback = resolved!),
      // standalone failed LRE (unresolved!), and a brouillon_ia (must be excluded!)
      db.run(
        `INSERT INTO activites (
           id_activite, id_fil, module, type, id_dossier, id_bail, id_lot, date_heure, modifie_le, echeance_le,
           auteur, canal, statut, objet, contenu, details, technique
         ) VALUES
         (10, NULL, 'impayes', 'changement', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-04-20T15:05:00Z', '2026-04-20T15:05:00Z', NULL, '@charnould', NULL, NULL, 'etape', NULL, '{"avant":null,"apres":"relance_amiable"}', NULL),
         (11, NULL, 'impayes', 'changement', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-04-20T15:06:00Z', '2026-04-20T15:06:00Z', NULL, '@charnould', NULL, NULL, 'referents', NULL, '{"avant":[],"apres":["@charnould"]}', NULL),
         (12, NULL, 'impayes', 'dossier_impayes', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-04-20T15:00:00Z', '2026-04-20T15:00:00Z', NULL, '@charnould', NULL, 'finalise', NULL, 'Observations bailleur publiques', '{"bail":{"debut_bail_le":"2023-09-01","contentieux_anterieur":false,"situation_banque_de_france":"moratoire","date_fin_moratoire":"2026-07-01","retrait_dettes":null},"compte_locataire":{"solde_compte_en_euros":560,"date_arrete_compte":"2026-04-15","date_premier_loyer_impaye":"2026-03-01","statut_contestation":"non_conteste","montant_conteste_en_euros":0,"motifs_contestation":[],"motifs_impaye":["Suspension APL"],"ancienne_dette_hors_solde_en_euros":0},"diagnostic":{"consentement_dsf":"accorde","position_menage":null,"vulnerabilites":[],"risques_expulsion":["Enfants mineurs"],"orientation_logement":"maintien","appreciation_echeancier":"soutenable","motif_non_soutenabilite":null},"aides_mobilisables":["FSL"],"echeancier":null,"chronologie":[{"realisee_le":"2026-03-10","libelle_action":"Appel sortant","commentaire":"Suspension CAF"}]}', '{"formulaire":{"adresse_secret":"PII_DOSSIER_SECRET"}}'),
         (13, NULL, 'impayes', 'tache', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-06-10T09:15:00Z', '2026-06-10T09:15:00Z', '2026-06-12', '@charnould', NULL, 'ouvert', 'Vérifier APL CAF', NULL, '{"assignes":["@charnould"]}', NULL),
         (14, 14, 'reclamations', 'message_sortant', 'REC-42', 'BAIL-412', 'LOT-412', '2026-05-15T14:00:00Z', '2026-05-15T14:00:00Z', NULL, '@mdupont', 'rcs', 'lu', NULL, 'Plombier jeudi matin', '{"destinataire":"locataire","historique_statuts":[{"statut":"soumis","date_heure":"2026-05-15T14:00:00Z"},{"statut":"lu","date_heure":"2026-05-15T14:08:00Z"}]}', '{"coordonnee_destinataire":"+33611111111"}'),
         (15, 14, 'reclamations', 'message_entrant', 'REC-42', 'BAIL-412', 'LOT-412', '2026-06-13T17:12:00Z', '2026-06-13T17:12:00Z', NULL, 'locataire', 'rcs', NULL, NULL, 'Le plombier n’est pas passé jeudi matin.', NULL, '{"coordonnee_expediteur":"+33611111111"}'),
         (16, 16, 'impayes', 'message_sortant', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-06-02T08:00:00Z', '2026-06-02T08:00:00Z', NULL, '@charnould', 'rcs', 'echoue', NULL, 'Rappel juin', '{"destinataire":"locataire","motif_echec":"Terminal non compatible RCS"}', NULL),
         (17, 16, 'impayes', 'message_sortant', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-06-02T08:00:04Z', '2026-06-02T08:00:04Z', NULL, 'systeme', 'sms', 'distribue', NULL, 'Rappel juin', '{"destinataire":"locataire","bascule_depuis":"rcs"}', NULL),
         (18, 18, 'impayes', 'message_sortant', 'BAIL-412', 'BAIL-412', 'LOT-412', '2026-06-14T11:00:00Z', '2026-06-14T11:00:00Z', NULL, '@charnould', 'lettre_recommandee_electronique', 'echoue', 'Mise en demeure', 'Sans règlement...', '{"destinataire":"locataire","action":"Mise en demeure","motif_echec":"Adresse email introuvable","document":{"nom":"med.pdf"}}', '{"document_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","coordonnee_destinataire":"secret@example.org"}'),
         (19, NULL, 'reclamations', 'brouillon_ia', 'REC-42', 'BAIL-412', 'LOT-412', '2026-06-14T12:00:00Z', '2026-06-14T12:00:00Z', NULL, '@agent', 'email', 'brouillon', 'Brouillon IA', 'BROUILLON_IA_SECRET', '{"competence":"replies","mission":"reponse"}', NULL)`
      )

      const res = getTimeline(db, {
        anchor: { type: 'bail', id: 'BAIL-412' },
        includeLedger: true,
        asOf
      })!
      expect(res).not.toBeNull()

      // Layer 1 — Radar
      expect(res.a_la_date).toBe(asOf)
      expect(res.cible).toEqual({ type: 'bail', id: 'BAIL-412' })
      expect(res.donnees_erp_au?.['baux']).toBe('2026-06-15')
      expect(res.donnees_erp_au?.['ecritures_locataires']).toBe('2026-06-14')
      expect(res.tables_absentes).toBeUndefined()

      const alertCodes = new Set((res.alertes ?? []).map((a) => a.code))
      expect(alertCodes.has('assurance_expiree')).toBe(true)
      expect(alertCodes.has('integrite_menacee')).toBe(true)
      expect(alertCodes.has('jalon_depasse')).toBe(true)
      expect(alertCodes.has('commande_en_retard')).toBe(true)
      expect(alertCodes.has('tache_en_retard')).toBe(true)
      expect(alertCodes.has('communication_echouee')).toBe(true)
      expect(alertCodes.has('message_locataire_sans_reponse')).toBe(true)
      expect(alertCodes.has('apl_non_percue_recemment')).toBe(true)
      expect(alertCodes.has('rejet_paiement_recent')).toBe(true)
      expect(alertCodes.has('moratoire_bdf_proche_ou_echu')).toBe(true)

      // Layer 2 — Lot, Bail, Finances, Suivi, Autres baux, En cours
      expect(res.lot?.nom_commune).toBe('Dijon')
      expect(res.lot?.loyer_mensuel_hors_charges_en_euros).toBe(410)
      expect(res.lot?.est_en_qpv).toBe(true)
      expect(res.bail?.statut).toBe('en_preavis')

      const fin = res.bail?.finances
      expect(fin).toBeTruthy()
      if (!fin) throw new Error('expected finances')
      expect(fin.solde_exigible_en_euros).toBe(1155.5)
      expect(fin.echeances_futures_en_euros).toBe(550)
      expect(fin.equivalent_mois_loyer).toBe(2.1)
      expect(fin.dernier_encaissement_locataire).toEqual({
        date: '2026-06-05',
        variation_dette_en_euros: -360
      })
      expect(fin.dernier_versement_apl).toEqual({
        date: '2026-02-05',
        variation_dette_en_euros: -280
      })
      expect(fin.evolution_mensuelle).toHaveLength(6)
      expect(fin.evolution_mensuelle[5]?.solde_en_euros).toBe(fin.solde_exigible_en_euros)
      expect(fin.evolution_mensuelle[0]?.dont_apl_en_euros).toBe(-280)
      expect(fin.evolution_mensuelle[2]?.dont_apl_en_euros).toBe(0)

      expect(res.bail?.suivi?.['impayes']?.etape).toBe('relance_amiable')
      expect(res.bail?.suivi?.['impayes']?.referents).toEqual(['@charnould'])
      expect(res.bail?.suivi?.['impayes']?.dossier?.['statut']).toBe('finalise')
      expect(res.autres_baux?.[0]?.solde_exigible_en_euros).toBeNull()

      // Scheduled dates live ONLY in en_cours.echeances, NEVER in evenements
      expect(
        res.en_cours.echeances.some(
          (d) => d.type === 'pre_etat_des_lieux_sortie_prevu_le' && d.en_retard === true
        )
      ).toBe(true)
      expect(
        res.evenements.some((e) => e.type.includes('prevu') || e.type.includes('assurance'))
      ).toBe(false)

      // Communications in en_cours: thread F2 RCS failure was resolved by SMS -> NOT listed!
      expect(res.en_cours.communications.map((c) => c.etat)).toEqual([
        'entrant_sans_reponse',
        'echoue_non_resolu'
      ])
      expect(res.en_cours.communications[0]?.fil).toBe('F1')
      expect(res.en_cours.communications[1]?.canal).toBe('lettre_recommandee_electronique')

      // Open claim omits null CARL fields and links work order
      expect(res.en_cours.reclamations[0]?.ton).toBeUndefined()
      expect(res.en_cours.reclamations[0]?.metiers).toEqual(['plomberie'])
      expect(res.en_cours.reclamations[0]?.commandes_liees).toEqual(['BT-210'])

      // Open work order & commande.emise event aggregate prestations, sums, and CARL travaux fields
      expect(res.en_cours.commandes_travaux[0]?.montant_engage_ht_en_euros).toBe(185)
      expect(res.en_cours.commandes_travaux[0]?.prestations).toEqual([
        'Remplacement siphon',
        'Forfait déplacement'
      ])
      expect(res.en_cours.commandes_travaux[0]?.metiers).toEqual(['plomberie'])
      expect(res.en_cours.commandes_travaux[0]?.actes).toEqual(['remplacement', 'frais'])
      expect(res.en_cours.commandes_travaux[0]?.signaux).toBeUndefined()
      const workEmis = res.evenements.find((e) => e.type === 'commande.emise')
      expect(workEmis?.['montant_engage_ht_en_euros']).toBe(185)
      expect(workEmis?.['metiers']).toEqual(['plomberie'])
      expect(workEmis?.['actes']).toEqual(['remplacement', 'frais'])

      // Layer 3 — Chronologie
      expect(res.evenements.some((e) => e.type === 'dossier_impayes.action')).toBe(true)
      const f2Sms = res.evenements.find((e) => e.type === 'message_sortant' && e['canal'] === 'sms')
      expect(f2Sms?.fil).toBe('F2')
      expect(f2Sms?.['bascule_depuis']).toBe('rcs')

      // Zero PII & zero brouillon_ia anywhere in serialized JSON
      const serialized = JSON.stringify(res)
      for (const secret of [
        '12 RUE SECRETE PII',
        'JEAN DUPONT SECRET',
        'jean.secret@example.org',
        '+33699887766',
        'SNE-SECRET-999',
        'CANDIDAT SECRET',
        'PII_DOSSIER_SECRET',
        '+33611111111',
        'secret@example.org',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'BROUILLON_IA_SECRET'
      ]) {
        expect(serialized).not.toContain(secret)
      }
    })
  })

  test('supports ?depuis= filter without altering present state and caps evenements at MAX_TIMELINE_EVENTS with couverture', async () => {
    await withTempDb((db) => {
      createCoreDataTables(db)
      db.run(
        `INSERT INTO baux (id_bail, id_client, debut_bail_le) VALUES ('BAIL-CAP', 'CLI-CAP', '2020-01-01')`
      )
      db.run('BEGIN')
      const ins = db.prepare(
        `INSERT INTO activites (module, type, id_dossier, id_bail, date_heure, modifie_le, auteur, contenu)
         VALUES ('impayes', 'note', 'BAIL-CAP', 'BAIL-CAP', ?1, ?1, '@alice', ?2)`
      )
      for (let i = 0; i < MAX_TIMELINE_EVENTS + 15; i += 1) {
        const day = 1 + Math.floor(i / 200)
        const sec = i % 60
        const min = Math.floor((i % 200) / 60)
        const ts = `2026-05-${String(day).padStart(2, '0')}T10:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}Z`
        ins.run(ts, `Note ${i}`)
      }
      db.run('COMMIT')

      const capped = getTimeline(db, {
        anchor: { type: 'bail', id: 'BAIL-CAP' },
        asOf: '2026-06-15T09:00:00Z'
      })!
      expect(capped.evenements).toHaveLength(MAX_TIMELINE_EVENTS)
      expect(capped.couverture?.evenements_omis).toBeGreaterThan(0)

      const filtered = getTimeline(db, {
        anchor: { type: 'bail', id: 'BAIL-CAP' },
        asOf: '2026-06-15T09:00:00Z',
        since: '2026-05-10'
      })!
      expect(filtered.bail?.id_bail).toBe('BAIL-CAP')
      expect(filtered.evenements.every((e) => e.date >= '2026-05-10')).toBe(true)
      expect(filtered.couverture?.evenements_omis).toBeGreaterThan(0)
    })
  })

  test('supports lot anchor with open candidatures and common-area reclamation anchor without bail', async () => {
    await withTempDb((db) => {
      createCoreDataTables(db)
      db.run(
        `INSERT INTO patrimoine (id_lot, nature_du_lot, statut_patrimonial)
         VALUES ('LOT-VAC', 'logement', 'vacant')`
      )
      db.run(
        `INSERT INTO candidatures (id_candidature, id_lot, proposition_emise_le, proposition_expire_le, visite_logement_prevue_le)
         VALUES ('CAND-OPEN', 'LOT-VAC', '2026-06-01', '2026-06-20', '2026-06-18')`
      )
      db.run(
        `INSERT INTO reclamations (id_reclamation, id_bail, id_lot, date_heure_creation, message_initial)
         VALUES ('REC-PC', NULL, NULL, '2026-06-10T09:00:00Z', 'Porte hall cassée')`
      )
      db.run(
        `INSERT INTO prestations_travaux (id_prestation, id_commande, id_reclamation, commande_emise_le, nom_prestataire)
         VALUES ('BT-PC-01', 'BT-PC', 'REC-PC', '2026-06-11', 'Serrurerie Express')`
      )

      const lotTl = getTimeline(db, {
        anchor: { type: 'lot', id: 'LOT-VAC' },
        asOf: '2026-06-15T09:00:00Z'
      })!
      expect(lotTl.bail).toBeUndefined()
      expect(lotTl.lot?.id_lot).toBe('LOT-VAC')
      expect(lotTl.en_cours.candidatures?.map((c) => c.id_candidature)).toEqual(['CAND-OPEN'])
      expect(lotTl.en_cours.echeances.some((d) => d.type === 'proposition_expire_le')).toBe(true)

      const pcTl = getTimeline(db, {
        anchor: { type: 'reclamation', id: 'REC-PC' },
        asOf: '2026-06-15T09:00:00Z'
      })!
      expect(pcTl.bail).toBeUndefined()
      expect(pcTl.en_cours.reclamations[0]?.id_reclamation).toBe('REC-PC')
      expect(pcTl.en_cours.commandes_travaux[0]?.id_commande).toBe('BT-PC')
    })
  })
})
