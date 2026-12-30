import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { parseRelocationConfig } from '../../../../shared/relocation'
import { listRelocationRotations } from '../../../utils/relocation/query'
import { queryLotRotationLeaseIds } from '../../../utils/relocation/sql'

function createBaseDb(): Database {
  const db = new Database(':memory:')
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY,
    id_bail_occupant TEXT,
    statut_patrimonial TEXT,
    nature_du_lot TEXT,
    code_commune_insee TEXT,
    batiment TEXT,
    residence TEXT,
    entree TEXT,
    numero_etage INTEGER,
    adresse_voie TEXT,
    gestion_hierarchie TEXT,
    nombre_de_pieces INTEGER,
    surface_en_m2 REAL,
    mode_financement TEXT,
    loyer_mensuel_hors_charges_en_euros REAL,
    charges_mensuelles_en_euros REAL,
    classe_dpe TEXT,
    dpe_realise_le TEXT,
    annee_construction INTEGER,
    est_en_qpv INTEGER,
    est_avec_ascenseur INTEGER,
    accessibilite TEXT,
    id_rpls TEXT,
    extra_secteur TEXT
  )`)
  db.run(`CREATE TABLE communes (
    code_commune_insee TEXT PRIMARY KEY,
    nom_commune TEXT
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY,
    id_client TEXT,
    id_lot_principal TEXT,
    id_candidature TEXT,
    noms_titulaires TEXT,
    emails_titulaires TEXT,
    telephones_titulaires TEXT,
    debut_bail_le TEXT,
    conge_recu_le TEXT,
    fin_juridique_bail_le TEXT,
    liberation_physique_le TEXT,
    signature_bail_le TEXT,
    pre_etat_des_lieux_sortie_prevu_le TEXT,
    pre_etat_des_lieux_sortie_realise_le TEXT,
    etat_des_lieux_sortie_prevu_le TEXT,
    etat_des_lieux_sortie_realise_le TEXT,
    etat_des_lieux_entree_prevu_le TEXT,
    etat_des_lieux_entree_realise_le TEXT
  )`)
  db.run(`CREATE TABLE candidatures (
    id_candidature TEXT PRIMARY KEY,
    id_lot TEXT,
    noms_candidats TEXT,
    emails_candidats TEXT,
    telephones_candidats TEXT,
    contingent_reservataire TEXT,
    proposition_emise_le TEXT,
    proposition_expire_le TEXT,
    visite_logement_prevue_le TEXT,
    visite_logement_realisee_le TEXT,
    acceptation_candidat_le TEXT,
    refus_candidat_le TEXT,
    inscription_caleol_le TEXT,
    seance_caleol_prevue_le TEXT,
    seance_caleol_tenue_le TEXT,
    decision_caleol TEXT,
    rang_caleol INTEGER
  )`)
  db.run(`CREATE TABLE prestations_travaux (
    id_prestation TEXT PRIMARY KEY,
    id_commande TEXT NOT NULL,
    id_lot TEXT,
    id_bail TEXT,
    contexte_intervention TEXT,
    nom_prestataire TEXT,
    libelle_prestation TEXT,
    montant_engage_ht_en_euros REAL,
    montant_facture_ht_en_euros REAL,
    commande_emise_le TEXT,
    debut_travaux_prevu_le TEXT,
    fin_travaux_prevue_le TEXT,
    debut_travaux_reel_le TEXT,
    fin_travaux_reelle_le TEXT,
    facturation_soldee_le TEXT
  )`)
  db.run(`CREATE TABLE activites (
    id_activite INTEGER PRIMARY KEY AUTOINCREMENT,
    module TEXT,
    type TEXT,
    id_dossier TEXT,
    date_heure TEXT,
    objet TEXT,
    details TEXT
  )`)
  return db
}

describe('listRelocationRotations', () => {
  it('returns missingTables when patrimoine or baux are absent', () => {
    const db = new Database(':memory:')
    const res = listRelocationRotations({
      db,
      today: '2026-06-15',
      config: parseRelocationConfig({})
    })
    expect(res.missingTables).toEqual(['patrimoine', 'baux'])
    expect(res.rotations).toEqual([])
    db.close()
  })

  it('detects vacant, en_preavis, bail_signe, projects etape, and excludes actif, OSDT, hors_exploitation', () => {
    const db = createBaseDb()
    db.run(`INSERT INTO communes VALUES ('21231', 'Dijon')`)

    // LOT-VAC: vacant with outgoing lease B-OUT-1, work orders, candidatures, extra column
    db.run(`INSERT INTO patrimoine VALUES (
      'LOT-VAC', NULL, 'en_exploitation', 'logement', '21231', 'Bat A', 'Res 1', 'A', 2, '10 rue Verte',
      'Agence Nord', 3, 65, 'PLUS', 450, 90, 'c', '2024-04-01', 1995, 1, 1, 'accessible', 'RPLS-1', 'Nord'
    )`)
    db.run(`INSERT INTO baux (
      id_bail, id_client, id_lot_principal, noms_titulaires, debut_bail_le, conge_recu_le,
      fin_juridique_bail_le, liberation_physique_le, pre_etat_des_lieux_sortie_realise_le
    ) VALUES (
      'B-OUT-1', 'CLI-1', 'LOT-VAC', 'Dupont Jean\nDupont Marie', '2021-01-01', '2026-04-01',
      '2026-05-16', '2026-05-16', '2026-05-01'
    )`)
    // Old candidature from previous rotation -> must be ignored
    db.run(`INSERT INTO candidatures (id_candidature, id_lot, noms_candidats, proposition_emise_le)
            VALUES ('CAND-OLD', 'LOT-VAC', 'Ancien', '2020-11-01')`)
    // Current rotation candidature
    db.run(`INSERT INTO candidatures (id_candidature, id_lot, noms_candidats, proposition_emise_le, visite_logement_realisee_le)
            VALUES ('CAND-CUR', 'LOT-VAC', 'Martin Paul', '2026-05-10', '2026-05-20')`)
    // Current rotation work order + non-relocation work order + CARL qualification
    db.run(`CREATE TABLE model_qualifications (
      table_name TEXT NOT NULL,
      item_id TEXT NOT NULL,
      model_version TEXT NOT NULL,
      output TEXT NOT NULL,
      PRIMARY KEY (table_name, item_id)
    )`)
    db.run(`INSERT INTO prestations_travaux (
      id_prestation, id_commande, id_lot, id_bail, contexte_intervention, nom_prestataire, libelle_prestation,
      montant_engage_ht_en_euros, commande_emise_le, fin_travaux_prevue_le
    ) VALUES
      ('BT-1-01', 'BT-1', 'LOT-VAC', 'B-OUT-1', 'relocation', 'Peinture 21', 'Peinture murs', 900, '2026-05-18', '2026-06-18'),
      ('BT-1-02', 'BT-1', 'LOT-VAC', 'B-OUT-1', 'relocation', 'Peinture 21', 'Lessivage plafonds', 400, '2026-05-18', '2026-06-20'),
      ('BT-OTHER-01', 'BT-OTHER', 'LOT-VAC', 'B-OUT-1', 'entretien_courant', 'Plomb', 'Robinet', 200, '2026-05-18', '2026-06-20')`)
    db.run(
      `INSERT INTO model_qualifications (table_name, item_id, model_version, output)
       VALUES ('prestations_travaux', 'BT-1-01', 'carl-2.0.0', ?),
              ('prestations_travaux', 'BT-1-02', 'carl-2.0.0', ?)`,
      [
        JSON.stringify({
          actes: ['entretien'],
          metiers: ['peinture'],
          ouvrages: [],
          lieux: ['logement'],
          espaces: [],
          imputations: [],
          signaux: []
        }),
        JSON.stringify({
          actes: ['entretien'],
          metiers: ['peinture'],
          ouvrages: [],
          lieux: ['logement'],
          espaces: [],
          imputations: [],
          signaux: []
        })
      ]
    )

    // LOT-PRE: en_preavis
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-PRE', 'B-PRE', 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, conge_recu_le, fin_juridique_bail_le)
            VALUES ('B-PRE', 'CLI-2', 'LOT-PRE', '2020-01-01', '2026-05-01', '2026-06-30')`)

    // LOT-ACT: active -> excluded
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-ACT', 'B-ACT', 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le)
            VALUES ('B-ACT', 'CLI-3', 'LOT-ACT', '2020-01-01')`)

    // LOT-OSDT: OSDT -> excluded
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-OSDT', 'B-OSDT', 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, fin_juridique_bail_le)
            VALUES ('B-OSDT', 'CLI-4', 'LOT-OSDT', '2020-01-01', '2026-05-01')`)

    // LOT-SIGN: vacant with signed incoming lease + conflict
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-SIGN', NULL, 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, noms_titulaires, debut_bail_le, signature_bail_le)
            VALUES ('B-IN-1', 'CLI-5', 'LOT-SIGN', 'Nouveau Luc', '2026-07-01', '2026-06-10')`)

    // LOT-EC: vacant moved to a configured bucket via etape activity changement
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-EC', NULL, 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO activites (module, type, id_dossier, date_heure, objet, details)
            VALUES ('relocation', 'changement', 'LOT-EC::initial', '2026-06-12T10:00:00Z', 'etape', '{"avant":null,"apres":"Écartés"}')`)

    // LOT-HORS: hors_exploitation -> excluded
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-HORS', NULL, 'hors_exploitation', 'logement', '21231')`)

    const config = parseRelocationConfig({
      dateSources: { pre_etat_des_lieux_sortie_realise_le: 'pierre' }
    })
    // Manual VC date overrides ERP on LOT-VAC
    db.run(`INSERT INTO activites (module, type, id_dossier, date_heure, objet, details)
            VALUES ('relocation', 'changement', 'LOT-VAC::B-OUT-1', '2026-06-10T09:00:00Z', 'pre_etat_des_lieux_sortie_realise_le', '{"avant":null,"apres":"2026-05-04"}')`)

    const res = listRelocationRotations({ db, today: '2026-06-15', config })
    expect(res.missingTables).toEqual([])
    expect(res.rotations.map((r) => [r.id_lot, r.statut])).toEqual([
      ['LOT-VAC', 'vacant'],
      ['LOT-PRE', 'en_preavis'],
      ['LOT-EC', 'vacant'],
      ['LOT-SIGN', 'bail_signe']
    ])

    const vac = res.rotations[0]!
    expect(vac.id_dossier).toBe('LOT-VAC::B-OUT-1')
    expect(vac.id_bail_occupant).toBeNull()
    expect(vac.statut_patrimonial).toBe('en_exploitation')
    expect(vac.code_commune_insee).toBe('21231')
    expect(vac.dpe_realise_le).toBe('2024-04-01')
    expect(vac.nom_commune).toBe('Dijon')
    expect(vac.locataire_sortant).toBe('Dupont Jean')
    expect(vac.jours_de_vacance).toBe(30)
    expect(vac.perte_vacance_en_euros).toBe(540)
    expect(vac.montant_travaux_ht_en_euros).toBe(1300)
    expect(vac.montant_travaux_ht_par_m2).toBe(20)
    expect(vac.candidatures.map((c) => c.id_candidature)).toEqual(['CAND-CUR'])
    expect(vac.travaux.map((t) => t.id_commande)).toEqual(['BT-1'])
    expect(vac.travaux[0]?.prestations).toEqual(['Peinture murs', 'Lessivage plafonds'])
    expect(vac.travaux[0]?.metiers).toEqual(['peinture'])
    expect(vac.travaux[0]?.actes).toEqual(['entretien'])
    expect(vac.travaux[0]?.signaux).toBeUndefined()
    expect(vac.jalons.VCO).toEqual({ etat: 'realise', date: '2026-05-04' })
    expect(vac['extra_secteur']).toBe('Nord')
    expect(vac.est_en_qpv).toBe(true)

    const ec = res.rotations.find((r) => r.id_lot === 'LOT-EC')!
    expect(ec.id_dossier).toBe('LOT-EC::initial')
    expect(ec.etape).toBe('Écartés')
    expect(vac.etape).toBeNull()

    db.close()
  })

  it('enforces the 3 SQL query rules and edge cases (MIN future lease, preavis+future, early keys, day-J continuity, exclusions)', () => {
    const db = createBaseDb()
    const today = '2026-06-15'
    db.run(`INSERT INTO communes VALUES ('21231', 'Dijon')`)

    // 1. Vacant on Day J (fin_juridique_bail_le = today, no liberation_physique_le) -> keeps id_dossier continuity
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-DAYJ', NULL, 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, fin_juridique_bail_le)
            VALUES ('B-DAYJ', 'C-1', 'LOT-DAYJ', '2022-01-01', '2026-06-15')`)
    // Phantom lease with no end date + cancelled lease -> must be ignored as b_out and b_in
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, fin_juridique_bail_le)
            VALUES
              ('B-PHANTOM', 'C-0', 'LOT-DAYJ', '2020-01-01', NULL),
              ('B-CANCEL', 'C-X', 'LOT-DAYJ', '2026-06-20', '2026-06-20')`)

    // 2. Vacant with multiple future leases -> picks MIN(debut_bail_le), tie-broken by id_bail ASC
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-MIN', NULL, 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, noms_titulaires, debut_bail_le, fin_juridique_bail_le)
            VALUES
              ('B-PAST', 'C-P', 'LOT-MIN', 'Ancien', '2026-06-10', NULL),
              ('B-FUT-LATE', 'C-L', 'LOT-MIN', 'Tardif', '2026-08-01', NULL),
              ('B-FUT-B', 'C-B', 'LOT-MIN', 'Second ExAequo', '2026-07-01', NULL),
              ('B-FUT-A', 'C-A', 'LOT-MIN', 'Premier ExAequo', '2026-07-01', NULL),
              ('B-FUT-CANCEL', 'C-C', 'LOT-MIN', 'Annule', '2026-06-20', '2026-06-20')`)

    // 3. Preavis with future lease -> status = bail_signe, keeps both b_out and b_in
    // Plus a multi-lot annex sharing the same id_bail_occupant -> annex MUST be excluded
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES
              ('LOT-PRE-SIGN', 'B-PRE-S', 'en_exploitation', 'logement', '21231'),
              ('GAR-ANNEX', 'B-PRE-S', 'en_exploitation', 'garage', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, noms_titulaires, debut_bail_le, fin_juridique_bail_le)
            VALUES
              ('B-PRE-S', 'C-OUT', 'LOT-PRE-SIGN', 'Sortant Preavis', '2021-01-01', '2026-06-30'),
              ('B-IN-S', 'C-IN', 'LOT-PRE-SIGN', 'Entrant Preavis', '2026-07-05', NULL)`)

    // 4. Preavis with early key return (liberation_physique_le <= today, id_bail_occupant still set) -> stays visible
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES ('LOT-EARLY', 'B-EARLY', 'en_exploitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, fin_juridique_bail_le, liberation_physique_le)
            VALUES ('B-EARLY', 'C-E', 'LOT-EARLY', '2022-01-01', '2026-06-30', '2026-06-10')`)

    // 5. Exclusions: conge_recu_le without fin_juridique_bail_le, cancelled occupant, future occupant, hors_exploitation with future lease
    db.run(`INSERT INTO patrimoine (id_lot, id_bail_occupant, statut_patrimonial, nature_du_lot, code_commune_insee)
            VALUES
              ('LOT-CONGE-ONLY', 'B-CONGE', 'en_exploitation', 'logement', '21231'),
              ('LOT-CANCEL-OCC', 'B-CANC-OCC', 'en_exploitation', 'logement', '21231'),
              ('LOT-FUT-OCC', 'B-FUT-OCC', 'en_exploitation', 'logement', '21231'),
              ('LOT-HORS-FUT', NULL, 'en_rehabilitation', 'logement', '21231')`)
    db.run(`INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le, conge_recu_le, fin_juridique_bail_le)
            VALUES
              ('B-CONGE', 'C-1', 'LOT-CONGE-ONLY', '2021-01-01', '2026-05-01', NULL),
              ('B-CANC-OCC', 'C-2', 'LOT-CANCEL-OCC', '2026-06-20', NULL, '2026-06-20'),
              ('B-FUT-OCC', 'C-3', 'LOT-FUT-OCC', '2026-07-01', NULL, '2026-08-01'),
              ('B-HORS-IN', 'C-4', 'LOT-HORS-FUT', '2026-07-01', NULL, NULL)`)

    const res = listRelocationRotations({ db, today, config: parseRelocationConfig({}) })
    const byLot = new Map(res.rotations.map((r) => [r.id_lot, r]))

    expect([...byLot.keys()].toSorted()).toEqual([
      'LOT-DAYJ',
      'LOT-EARLY',
      'LOT-MIN',
      'LOT-PRE-SIGN'
    ])

    const dayJ = byLot.get('LOT-DAYJ')!
    expect(dayJ.id_dossier).toBe('LOT-DAYJ::B-DAYJ')
    expect(dayJ.statut).toBe('vacant')
    expect(dayJ.jours_de_vacance).toBe(0)
    expect(dayJ.bail_entrant).toBeNull()

    const minFuture = byLot.get('LOT-MIN')!
    expect(minFuture.id_dossier).toBe('LOT-MIN::initial')
    expect(minFuture.statut).toBe('bail_signe')
    expect(minFuture.bail_entrant?.id_bail).toBe('B-FUT-A')
    expect(minFuture.debut_bail_le).toBe('2026-07-01')

    const preSign = byLot.get('LOT-PRE-SIGN')!
    expect(preSign.id_dossier).toBe('LOT-PRE-SIGN::B-PRE-S')
    expect(preSign.statut).toBe('bail_signe')
    expect(preSign.bail_sortant?.id_bail).toBe('B-PRE-S')
    expect(preSign.bail_entrant?.id_bail).toBe('B-IN-S')

    const early = byLot.get('LOT-EARLY')!
    expect(early.id_dossier).toBe('LOT-EARLY::B-EARLY')
    expect(early.statut).toBe('en_preavis')
    expect(early.jours_de_vacance).toBe(5)

    // Single-lot SQL helper matches the exact same scope rules (for GET /timeline?id_lot=)
    expect(queryLotRotationLeaseIds(db, 'LOT-PRE-SIGN', today)).toEqual({
      inScope: true,
      b_out_id: 'B-PRE-S',
      b_in_id: 'B-IN-S'
    })
    expect(queryLotRotationLeaseIds(db, 'LOT-DAYJ', today)).toEqual({
      inScope: true,
      b_out_id: 'B-DAYJ',
      b_in_id: null
    })
    expect(queryLotRotationLeaseIds(db, 'GAR-ANNEX', today)).toEqual({
      inScope: false,
      b_out_id: null,
      b_in_id: null
    })
    expect(queryLotRotationLeaseIds(db, 'LOT-CONGE-ONLY', today)).toEqual({
      inScope: false,
      b_out_id: null,
      b_in_id: null
    })
    expect(queryLotRotationLeaseIds(db, 'LOT-HORS-FUT', today)).toEqual({
      inScope: false,
      b_out_id: null,
      b_in_id: null
    })

    db.close()
  })
})
