import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type CoreMeta } from '../shared/core-data'
import { toCsv } from '../shared/csv'
import { auditBundle, formatReport, type MemoryBundle } from './audit'
import { serializeMetaJson } from './bundle'
import { buildCommunesRows } from './communes'
import { generateCoreData, writeCoreData } from './demo'
import { writeZip } from './zip'

const DATE_REF = '2026-12-02'
const STAMP = `${DATE_REF}T06:00:00`

function metaJson(
  files: readonly string[],
  overrides: Partial<Omit<CoreMeta, 'extractions'>> & {
    extractions?: Record<string, string>
  } = {}
): string {
  return serializeMetaJson({
    version_standard: overrides.version_standard ?? '1.0',
    fuseau_horaire_iana: overrides.fuseau_horaire_iana ?? 'Europe/Paris',
    extractions:
      overrides.extractions ?? Object.fromEntries(files.map((fichier) => [fichier, STAMP]))
  })
}

const COMMUNES_COLS = [
  'code_commune_insee',
  'nom_commune',
  'nom_epci',
  'code_departement',
  'nom_departement',
  'nom_region',
  'zonage_abc',
  'zonage_123',
  'est_zone_tendue',
  'est_frr_zrr'
]

const PAT_COLS = [
  'id_lot',
  'id_bail_occupant',
  'statut_patrimonial',
  'nature_du_lot',
  'numero_etage',
  'entree',
  'batiment',
  'residence',
  'adresse_voie',
  'code_commune_insee',
  'gestion_hierarchie',
  'nombre_de_pieces',
  'surface_en_m2',
  'classe_dpe',
  'dpe_realise_le',
  'est_en_qpv',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros'
]

const BAUX_COLS = [
  'id_bail',
  'id_client',
  'id_lot_principal',
  'ids_lots_annexes',
  'id_candidature',
  'type_titulaire',
  'noms_titulaires',
  'emails_titulaires',
  'telephones_titulaires',
  'signature_bail_le',
  'debut_bail_le',
  'conge_recu_le',
  'fin_juridique_bail_le',
  'liberation_physique_le',
  'motif_fin_bail'
]

const ECRITURES_COLS = [
  'id_ecriture',
  'id_bail',
  'compte_comptable',
  'exigible_le',
  'mois_concerne',
  'categorie_ecriture',
  'libelle_ecriture',
  'variation_dette_ttc_en_euros',
  'id_commande'
]

const REC_COLS = [
  'id_reclamation',
  'date_heure_creation',
  'date_heure_cloture',
  'service_en_charge_hierarchie',
  'message_initial',
  'id_client_declarant',
  'id_bail',
  'id_lot',
  'numero_etage',
  'entree',
  'batiment',
  'residence'
]

const CAND_COLS = [
  'id_candidature',
  'id_lot',
  'noms_candidats',
  'emails_candidats',
  'telephones_candidats',
  'contingent_reservataire',
  'proposition_emise_le',
  'proposition_expire_le',
  'visite_logement_prevue_le',
  'visite_logement_realisee_le',
  'acceptation_candidat_le',
  'refus_candidat_le',
  'motifs_refus_candidat',
  'inscription_caleol_le',
  'seance_caleol_prevue_le',
  'seance_caleol_tenue_le',
  'decision_caleol',
  'rang_caleol'
]

const PRESTATIONS_TRAV_COLS = [
  'id_prestation',
  'id_commande',
  'id_lot',
  'numero_etage',
  'entree',
  'batiment',
  'residence',
  'id_bail',
  'id_reclamation',
  'contexte_intervention',
  'libelle_prestation',
  'quantite',
  'unite',
  'compte_comptable',
  'est_charge_recuperable',
  'taux_tva_en_pourcent',
  'id_prestataire',
  'nom_prestataire',
  'montant_engage_ht_en_euros',
  'montant_facture_ht_en_euros',
  'montant_facture_ttc_en_euros',
  'commande_emise_le',
  'debut_travaux_prevu_le',
  'fin_travaux_prevue_le',
  'debut_travaux_reel_le',
  'fin_travaux_reelle_le',
  'facturation_soldee_le'
]

function minimalSocle(inseeCodes: string[] = ['21231']): Record<string, string> {
  return {
    'core.meta.json': metaJson(['core.patrimoine.csv', 'core.baux.csv', 'core.communes.csv']),
    'core.communes.csv': toCsv(COMMUNES_COLS, buildCommunesRows(inseeCodes)),
    'core.patrimoine.csv': toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        adresse_voie: '1 rue de Test',
        code_commune_insee: '21231',
        residence: 'Résidence Test',
        batiment: 'Immeuble Test A',
        entree: 'A',
        numero_etage: '1',
        gestion_hierarchie: 'agence_nord > secteur_centre',
        nombre_de_pieces: '3',
        surface_en_m2: '65',
        classe_dpe: 'c',
        dpe_realise_le: '2024-05-10',
        est_en_qpv: 'false',
        loyer_mensuel_hors_charges_en_euros: '450.00',
        charges_mensuelles_en_euros: '80.00'
      }
    ]),
    'core.baux.csv': toCsv(BAUX_COLS, [
      {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        type_titulaire: 'personne_physique',
        noms_titulaires: 'DUPONT Jean\nDUPONT Claire',
        emails_titulaires: 'jean.dupont@exemple.fr',
        telephones_titulaires: '+33612345678',
        signature_bail_le: '2022-12-15',
        debut_bail_le: '2023-01-01'
      }
    ])
  }
}

async function codesOf(bundle: MemoryBundle, strict = false) {
  const report = await auditBundle(bundle, { strict })
  return {
    valid: report.valid,
    errors: report.issues.filter((i) => i.severity === 'ERROR').map((i) => i.code),
    warnings: report.issues.filter((i) => i.severity === 'WARNING').map((i) => i.code)
  }
}

describe('audit : socle minimal (4 fichiers), format filaire durci, ZIP et SQLite', () => {
  it('accepte un socle minimal Jour 1 de 4 fichiers (9 colonnes Requis uniquement, 0 ligne, fichiers d’extension)', async () => {
    const day1: Record<string, string> = {
      'core.meta.json': metaJson(['core.patrimoine.csv', 'core.baux.csv', 'core.communes.csv'], {
        extractions: {
          'core.patrimoine.csv': '2026-12-02',
          'core.baux.csv': '2026-12-02',
          'core.communes.csv': '2026-12-02'
        }
      }),
      'core.communes.csv': toCsv(
        ['code_commune_insee', 'nom_commune', 'code_departement', 'nom_departement', 'nom_region'],
        []
      ),
      'core.patrimoine.csv': toCsv(
        [
          'id_lot',
          'statut_patrimonial',
          'nature_du_lot',
          'code_commune_insee',
          'extra_note_interne'
        ],
        []
      ),
      'core.baux.csv': toCsv(
        ['id_bail', 'id_client', 'id_lot_principal', 'type_titulaire', 'debut_bail_le'],
        []
      ),
      'ext_custom.csv': 'foo,bar\n1,2\n'
    }

    expect(await codesOf(day1, true)).toEqual({
      valid: true,
      errors: [],
      warnings: []
    })

    // Une colonne Requis absente de l’en-tête reste une ERROR bloquante
    const missingRequired = {
      ...day1,
      'core.patrimoine.csv': toCsv(['id_lot', 'statut_patrimonial', 'nature_du_lot'], [])
    }
    expect(await codesOf(missingRequired)).toEqual({
      valid: false,
      errors: ['ERR_MISSING_COLUMN'],
      warnings: []
    })
  })

  it('rejette en ERROR le BOM UTF-8, le sous-dossier racine ZIP, les espaces, les sentinelles et les faux contacts', async () => {
    const bomBundle = minimalSocle()
    bomBundle['core.patrimoine.csv'] = `\uFEFF${bomBundle['core.patrimoine.csv']!}`
    expect(await codesOf(bomBundle)).toEqual({
      valid: false,
      errors: ['ERR_UTF8_BOM'],
      warnings: []
    })

    const dir = await mkdtemp(join(tmpdir(), 'otto-audit-zip-'))
    try {
      const base = minimalSocle()
      const wrappedBytes = writeZip([
        ...Object.entries(base).map(([name, csv]) => ({
          name: `export_2026/${name}`,
          data: csv
        })),
        { name: '__MACOSX/export_2026/._core.meta.json', data: 'junk' }
      ])
      const wrappedPath = join(dir, 'wrapped.zip')
      await Bun.write(wrappedPath, wrappedBytes)
      const wrappedReport = await auditBundle(wrappedPath)
      expect(wrappedReport.valid).toBe(false)
      expect(wrappedReport.issues.map((i) => i.code)).toEqual(['ERR_ZIP_ROOT_WRAPPER'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('audite directement une base .sqlite et affiche le bilan flash volumétrie', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-audit-sqlite-'))
    try {
      const sqlitePath = join(dir, 'habitat.sqlite')
      await writeCoreData(sqlitePath, generateCoreData('2026-12-02'))

      const report = await auditBundle(sqlitePath, { strict: true })
      expect(report.valid).toBe(true)
      expect(report.summary).toEqual({
        errors: 0,
        warnings: 0,
        errorRules: 0,
        warningRules: 0
      })
      expect(report.metrics.communes).toBe(13)
      expect(report.metrics.modules).toEqual([
        'ecritures_locataires',
        'reclamations',
        'candidatures',
        'prestations_travaux'
      ])

      const formatted = formatReport(report)
      expect(formatted).toContain('CONFORME')
      expect(formatted).toContain('13 communes')
      expect(formatted).toContain(
        'modules : ecritures_locataires, reclamations, candidatures, prestations_travaux'
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejette code_postal, les champs inconnus dans core.meta.json, core.meta.csv legacy et les extra_ réservés', async () => {
    const bad = minimalSocle()
    bad['core.patrimoine.csv'] = bad['core.patrimoine.csv']!.replace(
      'code_commune_insee,',
      'code_postal,code_commune_insee,'
    ).replace(',21231,', ',21000,21231,')
    bad['core.meta.json'] = JSON.stringify({
      version_standard: '1.0',
      fuseau_horaire_iana: 'Europe/Paris',
      nom_organisme: 'Test',
      extractions: {
        'core.patrimoine.csv': STAMP,
        'core.baux.csv': STAMP,
        'core.communes.csv': STAMP
      }
    })
    bad['core.meta.csv'] = 'fichier,date_heure_extraction\n'
    const res = await codesOf(bad)
    expect(res.errors).toEqual(
      expect.arrayContaining([
        'ERR_UNKNOWN_COLUMN',
        'ERR_META_UNKNOWN_FIELD',
        'ERR_UNKNOWN_CORE_FILE'
      ])
    )
  })
})

describe('audit : règles durcies en ERROR et conservation des 22 WARNING ERP', () => {
  it('promouvoit en ERROR : -0, zéros superflus euros, BOOL majuscules, espaces, sentinelles (y compris short_label), emails, téléphones, hiérarchie, COG inconnu/obsolète, FK commune, inversion de signes', async () => {
    const b = minimalSocle(['21231'])
    b['core.meta.json'] = metaJson([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.reclamations.csv',
      'core.ecritures_locataires.csv'
    ])
    b['core.patrimoine.csv'] = toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        adresse_voie: ' N/A ',
        code_commune_insee: '01003', // ancien COG migré vers 01165
        batiment: 'Immeuble Test A',
        nombre_de_pieces: '3',
        surface_en_m2: '-0.00',
        classe_dpe: 'c',
        est_en_qpv: 'TRUE',
        loyer_mensuel_hors_charges_en_euros: '345.000',
        charges_mensuelles_en_euros: '80.00'
      },
      {
        id_lot: 'LOT-2',
        id_bail_occupant: '',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        adresse_voie: '2 rue de Lyon',
        code_commune_insee: '69123', // commune mère PLM valide mais absente de core.communes.csv
        batiment: 'Immeuble Test B',
        nombre_de_pieces: '2',
        surface_en_m2: '45',
        classe_dpe: 'c',
        est_en_qpv: 'false',
        loyer_mensuel_hors_charges_en_euros: '400.00',
        charges_mensuelles_en_euros: '60.00'
      }
    ])
    b['core.baux.csv'] = toCsv(BAUX_COLS, [
      {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        type_titulaire: 'personne_physique',
        noms_titulaires: 'DUPONT Jean\nDUPONT Jean\nN/A',
        emails_titulaires: 'Jean@Exemple.fr',
        telephones_titulaires: '0612345678',
        debut_bail_le: '2024-01-01'
      }
    ])
    b['core.reclamations.csv'] = toCsv(REC_COLS, [
      {
        id_reclamation: 'REC-1',
        date_heure_creation: '2026-11-10T10:00:00',
        service_en_charge_hierarchie: 'Direction > > Secteur',
        message_initial: 'Fuite',
        id_lot: 'LOT-1'
      }
    ])
    b['core.ecritures_locataires.csv'] = toCsv(
      ECRITURES_COLS,
      Array.from({ length: 10 }, (_, idx) => ({
        id_ecriture: `E-${idx + 1}`,
        id_bail: 'BAIL-1',
        exigible_le: `2026-${String(idx + 1).padStart(2, '0')}-01`,
        categorie_ecriture: 'loyer_principal',
        variation_dette_ttc_en_euros: '-400.00'
      }))
    )

    const report = await auditBundle(b)
    const errorCodes = report.issues.filter((i) => i.severity === 'ERROR').map((i) => i.code)
    expect(errorCodes).toEqual(
      expect.arrayContaining([
        'ERR_LEADING_TRAILING_SPACE',
        'ERR_SENTINEL',
        'ERR_REAL_NEGATIVE_ZERO',
        'ERR_REAL_TRAILING_ZEROS',
        'ERR_BOOL_CASE',
        'ERR_LIST_HYGIENE',
        'ERR_INVALID_EMAIL',
        'ERR_INVALID_PHONE',
        'ERR_HIERARCHY_EMPTY_SEGMENT',
        'ERR_UNKNOWN_CODE_INSEE',
        'ERR_FK_PATRIMOINE_COMMUNE',
        'ERR_ECRITURES_SIGN_INVERSION'
      ])
    )
    // Message enrichi pour l’ancien COG 01003 → 01165
    const cogIssue = report.issues.find((i) => i.code === 'ERR_UNKNOWN_CODE_INSEE')
    expect(cogIssue?.examples[0]?.message).toContain('01165')
    // Aucun WARN_SENTINEL ne subsiste
    expect(report.issues.some((i) => i.code === 'WARN_SENTINEL')).toBe(false)
  })

  it('accepte les 3 communes mères PLM (75056, 69123, 13055) et les arrondissements (75101)', async () => {
    const b = minimalSocle(['75056', '69123', '13055', '75101'])
    b['core.patrimoine.csv'] = toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '75056'
      },
      {
        id_lot: 'LOT-2',
        id_bail_occupant: '',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '69123'
      },
      {
        id_lot: 'LOT-3',
        id_bail_occupant: '',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '13055'
      },
      {
        id_lot: 'LOT-4',
        id_bail_occupant: '',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '75101'
      }
    ])
    expect(await codesOf(b, true)).toEqual({
      valid: true,
      errors: [],
      warnings: []
    })
  })

  it('conserve exclusivement les anomalies métier historiques ERP en WARNING', async () => {
    const b = minimalSocle(['21231', '21166'])
    b['core.meta.json'] = metaJson([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.ecritures_locataires.csv',
      'core.reclamations.csv',
      'core.candidatures.csv',
      'core.prestations_travaux.csv'
    ])
    b['core.patrimoine.csv'] = toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        code_commune_insee: '21231',
        nature_du_lot: 'logement',
        statut_patrimonial: 'a_livrer',
        id_bail_occupant: 'BAIL-1',
        residence: 'Résidence Test',
        batiment: 'Immeuble Test A',
        nombre_de_pieces: '0',
        surface_en_m2: '0',
        loyer_mensuel_hors_charges_en_euros: '-10',
        charges_mensuelles_en_euros: '-5',
        dpe_realise_le: '2027-01-01'
      },
      {
        id_lot: 'LOT-2',
        code_commune_insee: '21166',
        nature_du_lot: 'logement',
        statut_patrimonial: 'en_exploitation',
        id_bail_occupant: '',
        residence: 'Résidence Test',
        batiment: 'Immeuble Test A'
      },
      {
        id_lot: 'LOT-3',
        code_commune_insee: '21231',
        nature_du_lot: 'garage',
        statut_patrimonial: 'en_exploitation',
        id_bail_occupant: 'BAIL-FUTUR',
        entree: 'ORPHELINE'
      }
    ])
    b['core.baux.csv'] = toCsv(BAUX_COLS, [
      {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        debut_bail_le: '2025-01-01',
        fin_juridique_bail_le: '2024-01-01',
        type_titulaire: 'personne_physique',
        id_candidature: 'C-1'
      },
      {
        id_bail: 'BAIL-2',
        id_client: 'CLI-2',
        id_lot_principal: 'LOT-2',
        debut_bail_le: '2025-01-01',
        type_titulaire: 'personne_physique'
      },
      {
        id_bail: 'BAIL-2B',
        id_client: 'CLI-3',
        id_lot_principal: 'LOT-2',
        debut_bail_le: '2025-06-01',
        type_titulaire: 'personne_physique'
      },
      {
        id_bail: 'BAIL-FUTUR',
        id_client: 'CLI-4',
        id_lot_principal: 'LOT-2',
        debut_bail_le: '2027-01-01',
        type_titulaire: 'personne_physique',
        ids_lots_annexes: 'LOT-3'
      }
    ])
    b['core.candidatures.csv'] = toCsv(CAND_COLS, [
      {
        id_candidature: 'C-1',
        id_lot: 'LOT-2',
        proposition_emise_le: '2026-10-10',
        proposition_expire_le: '2026-10-01',
        decision_caleol: 'rejete_irrecevable',
        rang_caleol: '1'
      }
    ])
    b['core.reclamations.csv'] = toCsv(REC_COLS, [
      {
        id_reclamation: 'R-1',
        date_heure_creation: '2026-03-29T02:30:00',
        date_heure_cloture: '2026-03-28T10:00:00',
        message_initial: ''
      },
      {
        id_reclamation: 'R-2',
        date_heure_creation: '2026-11-10T10:00:00',
        message_initial: 'Dérive spatiale',
        id_lot: 'LOT-1',
        batiment: 'Immeuble Autre'
      }
    ])
    b['core.prestations_travaux.csv'] = toCsv(PRESTATIONS_TRAV_COLS, [
      {
        id_prestation: 'T-1-01',
        id_commande: 'T-1',
        commande_emise_le: '2026-11-10',
        libelle_prestation: '',
        quantite: '0',
        taux_tva_en_pourcent: '120',
        id_prestataire: 'P-1',
        montant_facture_ht_en_euros: '200.00',
        montant_facture_ttc_en_euros: '180.00',
        id_reclamation: 'REC-INCONNU'
      },
      {
        id_prestation: 'T-1-02',
        id_commande: 'T-1',
        id_lot: 'LOT-1',
        commande_emise_le: '2026-11-11',
        libelle_prestation: 'Remise',
        id_prestataire: 'P-2',
        montant_facture_ht_en_euros: '-50.00',
        montant_facture_ttc_en_euros: '55.00'
      },
      {
        id_prestation: 'T-1-03',
        id_commande: 'T-1',
        id_lot: 'LOT-1',
        commande_emise_le: '2026-11-12',
        libelle_prestation: 'Autre divergence même commande',
        id_prestataire: 'P-3'
      }
    ])
    b['core.ecritures_locataires.csv'] = toCsv(ECRITURES_COLS, [
      {
        id_ecriture: 'E-0',
        id_bail: 'BAIL-1',
        exigible_le: '2026-01-01',
        categorie_ecriture: 'loyer_principal',
        variation_dette_ttc_en_euros: '0'
      }
    ])

    const res = await codesOf(b)
    expect(res.valid).toBe(true)
    expect(res.errors).toEqual([])
    expect(res.warnings).toEqual(
      expect.arrayContaining([
        'WARN_A_LIVRER_ACTIVE',
        'WARN_ANNEX_INVALID_BAIL',
        'WARN_BAIL_CANDIDATURE_LOT_MISMATCH',
        'WARN_BUILDING_MULTI_INSEE',
        'WARN_COMMANDE_INCONSISTENT',
        'WARN_DATE_INVERSION',
        'WARN_DECISION_WITHOUT_DATE',
        'WARN_DOUBLE_ACTIVE_BAIL',
        'WARN_DPE_DATE_WITHOUT_CLASS',
        'WARN_DST_NONEXISTENT_TIME',
        'WARN_EMPTY_MESSAGE',
        'WARN_EMPTY_PRESTATION',
        'WARN_ENTREE_WITHOUT_BATIMENT',
        'WARN_FK_MISSING',
        'WARN_FUTURE_OBSERVED_DATE',
        'WARN_INVALID_BOUND',
        'WARN_INVALID_TVA',
        'WARN_OCCUPATION_DESYNC',
        'WARN_PRESTATIONS_TRAVAUX_UNANCHORED',
        'WARN_RANG_OUTSIDE_ATTRIBUTION',
        'WARN_RECLAMATION_UNANCHORED',
        'WARN_SPATIAL_DRIFT',
        'WARN_TTC_LT_HT',
        'WARN_ZERO_AMOUNT',
        'WARN_ZERO_QUANTITY'
      ])
    )
    const report = await auditBundle(b)
    expect(report.issues.find((i) => i.code === 'WARN_COMMANDE_INCONSISTENT')?.count).toBe(1)
    expect(report.issues.find((i) => i.code === 'WARN_TTC_LT_HT')?.count).toBe(2)
  })

  it('accepte entree local au bâtiment, valide (batiment, entree) et contrôle l’énumération contexte_intervention', async () => {
    const ok = minimalSocle()
    ok['core.meta.json'] = metaJson([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.reclamations.csv',
      'core.prestations_travaux.csv'
    ])
    ok['core.patrimoine.csv'] = toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '21231',
        residence: 'Résidence Test',
        batiment: 'Immeuble A',
        entree: 'A'
      },
      {
        id_lot: 'LOT-2',
        id_bail_occupant: '',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '21231',
        residence: 'Résidence Test',
        batiment: 'Immeuble B',
        entree: 'A'
      }
    ])
    ok['core.reclamations.csv'] = toCsv(REC_COLS, [
      {
        id_reclamation: 'REC-1',
        date_heure_creation: '2026-11-10T10:00:00',
        message_initial: 'Digicode HS',
        batiment: 'Immeuble B',
        entree: 'A'
      }
    ])
    ok['core.prestations_travaux.csv'] = toCsv(PRESTATIONS_TRAV_COLS, [
      {
        id_prestation: 'BT-1-01',
        id_commande: 'BT-1',
        id_lot: 'LOT-2',
        contexte_intervention: 'relocation',
        libelle_prestation: 'Peinture séjour',
        quantite: '24',
        unite: 'm2',
        taux_tva_en_pourcent: '10',
        montant_engage_ht_en_euros: '480.00',
        montant_facture_ht_en_euros: '480.00',
        montant_facture_ttc_en_euros: '528.00',
        commande_emise_le: '2026-11-12'
      },
      {
        id_prestation: 'BT-1-02',
        id_commande: 'BT-1',
        id_lot: 'LOT-2',
        contexte_intervention: 'relocation',
        libelle_prestation: 'Remise commerciale',
        quantite: '-1',
        unite: 'forfait',
        taux_tva_en_pourcent: '10',
        montant_engage_ht_en_euros: '-40.00',
        montant_facture_ht_en_euros: '-40.00',
        montant_facture_ttc_en_euros: '-44.00',
        commande_emise_le: '2026-11-12'
      }
    ])
    expect(await codesOf(ok, true)).toEqual({
      valid: true,
      errors: [],
      warnings: []
    })

    // Rejette une valeur inconnue sur contexte_intervention et signale (batiment, entree) inconnu + entree sans batiment
    const ko = { ...ok }
    ko['core.reclamations.csv'] = toCsv(REC_COLS, [
      {
        id_reclamation: 'REC-1',
        date_heure_creation: '2026-11-10T10:00:00',
        message_initial: 'Hall B inexistant',
        batiment: 'Immeuble B',
        entree: 'Z'
      },
      {
        id_reclamation: 'REC-2',
        date_heure_creation: '2026-11-10T10:00:00',
        message_initial: 'Entrée seule',
        entree: 'A',
        id_bail: 'BAIL-1'
      }
    ])
    ko['core.prestations_travaux.csv'] = toCsv(PRESTATIONS_TRAV_COLS, [
      {
        id_prestation: 'BT-1-01',
        id_commande: 'BT-1',
        id_lot: 'LOT-2',
        contexte_intervention: 'remise_en_etat',
        libelle_prestation: 'Peinture séjour',
        commande_emise_le: '2026-11-12'
      }
    ])
    const res = await codesOf(ko)
    expect(res.valid).toBe(false)
    expect(res.errors).toContain('ERR_INVALID_ENUM')
    expect(res.warnings).toEqual(
      expect.arrayContaining(['WARN_FK_MISSING', 'WARN_ENTREE_WITHOUT_BATIMENT'])
    )
  })

  it('couvre toutes les règles ERROR de structure, méta, types, topologie, solde_initial, ZIP imbriqué et plafonnement à 5 exemples', async () => {
    // 1. Erreurs structurelles CSV & en-tête
    const badCsv: Record<string, string | Uint8Array> = {
      ...minimalSocle(),
      'core.patrimoine.csv': 'id_lot;statut_patrimonial;nature_du_lot;code_commune_insee\n\n1,2\n',
      'core.baux.csv':
        'id_bail,id_bail,,extra_1bad,extra_id_client,extra_est_pmr,id_client,id_lot_principal,type_titulaire,debut_bail_le\n' +
        'B1,B1,x,y,z,w,C1,LOT-1,personne_physique,2024-01-01\n' +
        'B1,B1,x,y,z,w,C1,LOT-1,personne_physique,not-a-date\n',
      'core.communes.csv': new Uint8Array([0x63, 0x6f, 0x64, 0x65, 0x0a, 0xff, 0xfe])
    }
    const resCsv = await codesOf(badCsv)
    expect(resCsv.errors).toEqual(
      expect.arrayContaining([
        'ERR_CSV_DELIMITER',
        'ERR_BLANK_LINE',
        'ERR_COLUMN_COUNT',
        'ERR_DUPLICATE_COLUMN',
        'ERR_INVALID_HEADER',
        'ERR_INVALID_EXTRA_COLUMN',
        'ERR_RESERVED_EXTRA_COLUMN',
        'ERR_PK_DUPLICATE',
        'ERR_INVALID_DATE',
        'ERR_INVALID_UTF8'
      ])
    )

    // 2. Erreurs core.meta.json (self-reference, fichier inconnu, version non supportée, fuseau invalide, date mismatch, missing/extra entry)
    const badMeta = minimalSocle()
    badMeta['core.meta.json'] = JSON.stringify({
      version_standard: '2.0',
      fuseau_horaire_iana: 'Mars/Olympus',
      extractions: {
        'core.meta.json': STAMP,
        'core.inexistant.csv': STAMP,
        'core.patrimoine.csv': '2026-12-01T06:00:00',
        'core.baux.csv': '2026-12-02T06:00:00',
        'core.reclamations.csv': 'not-a-datetime'
      }
    })
    const resMeta = await codesOf(badMeta)
    expect(resMeta.errors).toEqual(
      expect.arrayContaining([
        'ERR_UNSUPPORTED_SPEC_VERSION',
        'ERR_INVALID_TIMEZONE',
        'ERR_META_SELF_REFERENCE',
        'ERR_META_UNKNOWN_FILE',
        'ERR_INVALID_DATETIME',
        'ERR_META_MISSING_ENTRY',
        'ERR_SOCLE_DATE_MISMATCH'
      ])
    )

    // 3. Erreurs topologie, sorti occupé, self-annex, candidature dupliquée, types & solde_initial + troncature/MAX_EXAMPLES
    const badDomain = minimalSocle(['21231'])
    badDomain['core.meta.json'] = metaJson([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.ecritures_locataires.csv'
    ])
    badDomain['core.patrimoine.csv'] = toCsv(PAT_COLS, [
      {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'sorti_du_patrimoine',
        nature_du_lot: 'logement',
        code_commune_insee: '2123',
        residence: 'Résidence A',
        batiment: 'Bat 1',
        gestion_hierarchie: 'Agence Nord > > Secteur A',
        nombre_de_pieces: '03',
        surface_en_m2: 'abc',
        est_en_qpv: 'peut-etre',
        loyer_mensuel_hors_charges_en_euros: '123.456'
      },
      {
        id_lot: 'LOT-2',
        id_bail_occupant: 'BAIL-ABSENT',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        code_commune_insee: '21231',
        residence: 'Résidence B',
        batiment: 'Bat 1',
        adresse_voie: 'x'.repeat(100)
      }
    ])
    badDomain['core.baux.csv'] = toCsv(BAUX_COLS, [
      {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        ids_lots_annexes: 'LOT-1',
        id_candidature: 'C-DUP',
        type_titulaire: 'personne_physique',
        noms_titulaires: 'A|B',
        debut_bail_le: '2024-01-01'
      },
      {
        id_bail: 'BAIL-2',
        id_client: 'CLI-2',
        id_lot_principal: 'LOT-2',
        id_candidature: 'C-DUP',
        type_titulaire: 'personne_physique',
        debut_bail_le: '2024-01-01'
      }
    ])
    badDomain['core.ecritures_locataires.csv'] = toCsv(ECRITURES_COLS, [
      {
        id_ecriture: 'E-1',
        id_bail: 'BAIL-1',
        exigible_le: '2026-01-10',
        mois_concerne: '2026-13',
        categorie_ecriture: 'loyer_principal',
        variation_dette_ttc_en_euros: '100.00'
      },
      {
        id_ecriture: 'E-2',
        id_bail: 'BAIL-1',
        exigible_le: '2027-01-01',
        categorie_ecriture: 'solde_initial',
        variation_dette_ttc_en_euros: '50.00'
      },
      {
        id_ecriture: 'E-3',
        id_bail: 'BAIL-1',
        exigible_le: '2026-01-01',
        categorie_ecriture: 'solde_initial',
        variation_dette_ttc_en_euros: '50.00'
      },
      // 7 lignes avec FK absente pour vérifier MAX_EXAMPLES = 5
      ...Array.from({ length: 7 }, (_, i) => ({
        id_ecriture: `E-FK-${i}`,
        id_bail: `BAIL-INCONNU-${'Z'.repeat(90)}-${i}`,
        exigible_le: '2026-02-01',
        categorie_ecriture: 'loyer_principal',
        variation_dette_ttc_en_euros: '10.00'
      }))
    ])

    const domainReport = await auditBundle(badDomain)
    const domainErrors = domainReport.issues
      .filter((i) => i.severity === 'ERROR')
      .map((i) => i.code)
    expect(domainErrors).toEqual(
      expect.arrayContaining([
        'ERR_SORTI_OCCUPIED',
        'ERR_INVALID_CODE_INSEE',
        'ERR_INVALID_INTEGER',
        'ERR_INVALID_REAL',
        'ERR_INVALID_BOOL',
        'ERR_EUROS_PRECISION',
        'ERR_HIERARCHY_EMPTY_SEGMENT',
        'ERR_TOPOLOGY_BATIMENT_RESIDENCE',
        'ERR_FK_PATRIMOINE_BAIL',
        'ERR_BAIL_SELF_ANNEX',
        'ERR_BAIL_DUPLICATE_CANDIDATURE',
        'ERR_INVALID_LIST_FORMAT',
        'ERR_INVALID_MOIS_CONCERNE',
        'ERR_MULTIPLE_SOLDE_INITIAL',
        'ERR_SOLDE_INITIAL_FUTURE',
        'ERR_SOLDE_INITIAL_ORDER',
        'ERR_FK_ECRITURES_BAIL'
      ])
    )
    const fkGroup = domainReport.issues.find((i) => i.code === 'ERR_FK_ECRITURES_BAIL')!
    expect(fkGroup.count).toBe(7)
    expect(fkGroup.examples).toHaveLength(5)
    expect(fkGroup.examples[0]!.value!.length).toBeLessThanOrEqual(80)
    expect(fkGroup.examples[0]!.value!.endsWith('...')).toBe(true)

    // 4. ZIP avec fichier normatif imbriqué dans un sous-dossier
    const dir = await mkdtemp(join(tmpdir(), 'otto-audit-nested-'))
    try {
      const nestedZip = join(dir, 'nested.zip')
      const base = minimalSocle()
      await Bun.write(
        nestedZip,
        writeZip([
          ...Object.entries(base).map(([name, data]) => ({ name, data })),
          { name: 'sous/core.reclamations.csv', data: 'id_reclamation\n' }
        ])
      )
      const nestedRep = await auditBundle(nestedZip)
      expect(nestedRep.issues.map((i) => i.code)).toContain('ERR_ZIP_LAYOUT')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('garantit la parité stricte des rapports entre dossier CSV, archive .zip et base .sqlite', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-audit-parity-'))
    try {
      const sample = generateCoreData('2026-12-02')
      // Injecte un WARNING déterministe (dpe_realise_le sans classe_dpe) pour vérifier la parité des issues
      sample.patrimoine[0]!['classe_dpe'] = ''
      sample.patrimoine[0]!['dpe_realise_le'] = '2025-06-01'

      const outDir = join(dir, 'lot-dir')
      const outZip = join(dir, 'lot.zip')
      const outSqlite = join(dir, 'lot.sqlite')
      await Promise.all([
        writeCoreData(outDir, sample),
        writeCoreData(outZip, sample),
        writeCoreData(outSqlite, sample)
      ])

      const [rDir, rZip, rSqlite] = await Promise.all([
        auditBundle(outDir, { strict: true }),
        auditBundle(outZip, { strict: true }),
        auditBundle(outSqlite, { strict: true })
      ])

      function stripTarget(r: typeof rDir) {
        return {
          valid: r.valid,
          specVersion: r.specVersion,
          metrics: r.metrics,
          summary: r.summary,
          issues: r.issues
        }
      }
      expect(stripTarget(rZip)).toEqual(stripTarget(rDir))
      expect(stripTarget(rSqlite)).toEqual(stripTarget(rDir))
      expect(rDir.valid).toBe(false)
      expect(rDir.issues.map((i) => i.code)).toEqual(['WARN_DPE_DATE_WITHOUT_CLASS'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejette les hiérarchies et référentiels ouverts hors format canonique snake_case ASCII sans bloquer extra_*', async () => {
    const b = minimalSocle()
    b['core.meta.json'] = metaJson([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv',
      'core.reclamations.csv'
    ])
    b['core.patrimoine.csv'] = toCsv(
      [...PAT_COLS, 'mode_financement', 'extra_note_libre'],
      [
        {
          id_lot: 'LOT-1',
          id_bail_occupant: 'BAIL-1',
          statut_patrimonial: 'en_exploitation',
          nature_du_lot: 'logement',
          code_commune_insee: '21231',
          gestion_hierarchie: 'Agence Nord > Secteur Centre',
          mode_financement: 'PLAI',
          extra_note_libre: 'Texte Libre Avec Majuscules & Accents'
        }
      ]
    )
    b['core.reclamations.csv'] = toCsv(
      [...REC_COLS, 'canal_entree'],
      [
        {
          id_reclamation: 'REC-1',
          date_heure_creation: '2026-11-10T10:00:00',
          canal_entree: 'Téléphone',
          service_en_charge_hierarchie: 'direction>secteur',
          message_initial: 'Fuite',
          id_lot: 'LOT-1'
        }
      ]
    )

    const res = await codesOf(b)
    expect(res.valid).toBe(false)
    expect(res.errors).toEqual(
      expect.arrayContaining(['ERR_HIERARCHY_FORMAT', 'ERR_OPEN_REFERENCE_FORMAT'])
    )
  })

  it('rapporte les métriques RGPD (PII + extra_*) et échoue sans fuiter les valeurs avec --no-pii', async () => {
    const b = minimalSocle()
    b['core.patrimoine.csv'] = toCsv(
      [...PAT_COLS, 'extra_type_chauffage'],
      [
        {
          id_lot: 'LOT-1',
          id_bail_occupant: 'BAIL-1',
          statut_patrimonial: 'en_exploitation',
          nature_du_lot: 'logement',
          adresse_voie: '14 rue Secrète PII',
          code_commune_insee: '21231',
          extra_type_chauffage: 'collectif_gaz'
        }
      ]
    )
    b['core.baux.csv'] = toCsv(BAUX_COLS, [
      {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        type_titulaire: 'personne_physique',
        noms_titulaires: 'DUPONT Marie',
        emails_titulaires: 'marie.dupont@secret.fr',
        debut_bail_le: '2025-01-01'
      }
    ])

    // Audit standard : valide mais signale les PII et la colonne extra_* dans le résumé RGPD.
    const nominal = await auditBundle(b)
    expect(nominal.valid).toBe(true)
    expect(nominal.noPii).toBe(false)
    expect(nominal.pii).toEqual({
      cells: 3,
      columns: ['baux.emails_titulaires', 'baux.noms_titulaires', 'patrimoine.adresse_voie'],
      extraColumns: ['patrimoine.extra_type_chauffage']
    })
    const formatted = formatReport(nominal)
    expect(formatted).toContain('RGPD      3 cellule(s) PII')
    expect(formatted).toContain('extra_* (hors PII) : patrimoine.extra_type_chauffage')

    // Audit --no-pii : échoue en ERR_PII_PRESENT sans jamais exposer les valeurs PII brutes.
    const strictNoPii = await auditBundle(b, { noPii: true })
    expect(strictNoPii.valid).toBe(false)
    expect(strictNoPii.noPii).toBe(true)
    const piiIssue = strictNoPii.issues.find((i) => i.code === 'ERR_PII_PRESENT')
    expect(piiIssue).toBeDefined()
    expect(piiIssue?.severity).toBe('ERROR')
    expect(piiIssue?.count).toBe(3)
    const serialized = JSON.stringify(strictNoPii)
    expect(serialized).not.toContain('14 rue Secrète PII')
    expect(serialized).not.toContain('DUPONT Marie')
    expect(serialized).not.toContain('marie.dupont@secret.fr')
  })
})
