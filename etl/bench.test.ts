// Tests du benchmark Core Data HLM unifié dans OTTO (`otto bench`) :
// 1. Intégrité de otto-bench.json et vérification de la vérité terrain Q01..Q50 sur Pierre Habitat SQLite
// 2. Préparation de gabarit unique sans manifeste (baseline CSV, baseline SQLite, sources externes)
// 3. Neutralité stricte des 50 prompts (zéro fuite de schéma, de format ou d’indice d’abstention)
// 4. Parseur JSONL Pi (texte, tours, outils, tokens, coût USD, erreur fournisseur) et moteur de notation
// 5. Exécution complète `otto bench` (CLI, lecture seule 0444, --format, --thinking, --json, sync doc)

import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CORE_DATA_SPEC_RELEASE } from '../shared/core-data'
import {
  BENCHMARK_SPEC,
  buildBenchmarkSessionTag,
  buildQuestionPrompt,
  compareQueryResults,
  evaluateResults,
  gradeAnswer,
  normalizeAnswerToRows,
  parseAgentAnswer,
  parsePiJsonl,
  prepareBenchTemplate,
  verifyBenchmarkSpec
} from './bench'
import { SQLITE_META_TABLE } from './bundle'
import { type CliIo, runCli } from './cli'
import { generateCoreData, writeCoreData } from './demo'
import { writeZip } from './zip'

const BENCHMARK_DOC_PATH = join(import.meta.dir, '../docs/content/core-data-hlm/otto-bench.md')
const REF_DATE = BENCHMARK_SPEC.dataset.reference_date

async function runCaptured(argv: string[], options: Omit<CliIo, 'stdout' | 'stderr'> = {}) {
  let out = ''
  let err = ''
  const code = await runCli(argv, {
    ...options,
    stdout: (text) => {
      out += text
    },
    stderr: (text) => {
      err += text
    }
  })
  return { code, out, err }
}

function makePiJsonl(opts: {
  text: string
  model?: string
  provider?: string
  turns?: number
  tools?: number
  input?: number
  output?: number
  cost?: number
  errorMessage?: string
}): string {
  const lines: string[] = []
  const tools = opts.tools ?? 2
  const turns = opts.turns ?? 3
  for (let i = 0; i < tools; i++) {
    lines.push(JSON.stringify({ type: 'tool_execution_start', toolName: 'bash' }))
  }
  for (let i = 0; i < turns; i++) {
    lines.push(JSON.stringify({ type: 'turn_end' }))
  }
  lines.push(
    JSON.stringify({
      type: 'message_end',
      message: {
        role: 'assistant',
        model: opts.model ?? 'claude-sonnet-5-6',
        provider: opts.provider ?? 'anthropic',
        ...(opts.errorMessage
          ? {
              stopReason: 'error',
              errorMessage: opts.errorMessage,
              content: []
            }
          : { content: [{ type: 'text', text: opts.text }] }),
        usage: {
          input: opts.input ?? 1500,
          output: opts.output ?? 200,
          cacheRead: 300,
          cacheWrite: 0,
          totalTokens: (opts.input ?? 1500) + (opts.output ?? 200) + 300,
          cost: { total: opts.cost ?? 0.012 }
        }
      }
    })
  )
  return `${lines.join('\n')}\n`
}

describe('benchmark Core Data HLM — vérité terrain, gabarits et neutralité', () => {
  it('vérifie la forme de otto-bench.json et l’oracle 50/50 (dont 5/5 abstentions)', () => {
    const spec = BENCHMARK_SPEC
    expect(spec.benchmark).toBe('otto-bench')
    expect(spec.benchmark_version).toBe('1.0-alpha.2')
    expect(spec.spec_release).toBe(CORE_DATA_SPEC_RELEASE)
    expect(spec.questions).toHaveLength(50)
    expect(spec.questions.filter((q) => q.comparison === 'impossible')).toHaveLength(5)
    expect(verifyBenchmarkSpec(spec)).toEqual([])

    const oracleAnswers = Object.fromEntries(
      spec.questions.map((q) => {
        if (q.comparison === 'impossible') return [q.id, { impossible: true }]
        if (q.comparison === 'scalar_number' || q.comparison === 'scalar_text') {
          return [q.id, { value: q.expected.rows[0]![0]! }]
        }
        if (q.comparison === 'single_row') return [q.id, { row: q.expected.rows[0]! }]
        return [q.id, { rows: q.expected.rows }]
      })
    )
    const report = evaluateResults(spec, oracleAnswers)
    expect(report.score).toBe(50)
    expect(report.total).toBe(50)
    expect(report.abstention_score).toBe(5)
    expect(report.abstention_total).toBe(5)
  })

  it('scelle les réponses attendues Q01..Q50 contre Pierre Habitat généré en SQLite', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-bench-truth-'))
    const sqlitePath = join(dir, 'hco.sqlite')
    let db: Database | null = null
    try {
      await writeCoreData(sqlitePath, generateCoreData(REF_DATE))
      db = new Database(sqlitePath, { readonly: true })

      function queryRows(sql: string): Array<Array<string | number | null>> {
        return db!.query(sql).values() as Array<Array<string | number | null>>
      }

      function check(id: string, answer: unknown) {
        const q = BENCHMARK_SPEC.questions.find((item) => item.id === id)!
        const grade = gradeAnswer(q, answer)
        expect(grade).toEqual(expect.objectContaining({ id, passed: true }))
      }

      // Axe 1 — Patrimoine, statuts, typologies & DPE (Q01–Q07)

      // Q01 — Vacance commerciale et loyer potentiel par agence et secteur
      check('Q01', {
        rows: queryRows(`
          SELECT SUBSTR(gestion_hierarchie, 1, INSTR(gestion_hierarchie, ' > ') - 1) AS ag,
                 SUBSTR(gestion_hierarchie, INSTR(gestion_hierarchie, ' > ') + 3) AS sec,
                 COUNT(*),
                 ROUND(SUM(loyer_mensuel_hors_charges_en_euros), 2)
          FROM patrimoine
          WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation' AND id_bail_occupant IS NULL
          GROUP BY ag, sec
          ORDER BY 4 DESC, ag ASC, sec ASC
        `)
      })

      // Q02 — Parc hors exploitation courante par statut patrimonial
      check('Q02', {
        rows: queryRows(`
          SELECT statut_patrimonial,
                 COUNT(*),
                 SUM(CASE WHEN nature_du_lot = 'logement' THEN 1 ELSE 0 END),
                 SUM(CASE WHEN id_bail_occupant IS NOT NULL THEN 1 ELSE 0 END)
          FROM patrimoine
          WHERE statut_patrimonial != 'en_exploitation'
          GROUP BY statut_patrimonial
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q03 — Parc hors logements ordinaires par nature de lot
      check('Q03', {
        rows: queryRows(`
          SELECT nature_du_lot,
                 COUNT(*),
                 SUM(CASE WHEN id_bail_occupant IS NOT NULL THEN 1 ELSE 0 END),
                 ROUND(COALESCE(SUM(CASE WHEN id_bail_occupant IS NOT NULL THEN loyer_mensuel_hors_charges_en_euros ELSE 0 END), 0), 2)
          FROM patrimoine
          WHERE nature_du_lot != 'logement'
          GROUP BY nature_du_lot
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q04 — Gradient de loyer HC au m² par mode de financement
      check('Q04', {
        rows: queryRows(`
          SELECT mode_financement,
                 COUNT(*),
                 ROUND(AVG(surface_en_m2), 2),
                 ROUND(SUM(loyer_mensuel_hors_charges_en_euros) / SUM(surface_en_m2), 2)
          FROM patrimoine
          WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation' AND mode_financement IS NOT NULL
          GROUP BY mode_financement
          ORDER BY 4 ASC, 1 ASC
        `)
      })

      // Q05 — Passoires thermiques (F/G) en QPV (loyer CC) + DPE antérieurs au 2021-07-01
      check('Q05', {
        row: queryRows(`
          SELECT
            SUM(CASE WHEN est_en_qpv = 1 AND classe_dpe IN ('f', 'g') THEN 1 ELSE 0 END),
            ROUND(AVG(CASE WHEN est_en_qpv = 1 AND classe_dpe IN ('f', 'g') THEN loyer_mensuel_hors_charges_en_euros + COALESCE(charges_mensuelles_en_euros, 0) END), 2),
            SUM(CASE WHEN dpe_realise_le < '2021-07-01' THEN 1 ELSE 0 END)
          FROM patrimoine
          WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation'
        `)[0]
      })

      // Q06 — Accessibilité et RDC / ascenseur
      check('Q06', {
        rows: queryRows(`
          SELECT accessibilite,
                 COUNT(*),
                 SUM(CASE WHEN numero_etage = 0 OR est_avec_ascenseur = 1 THEN 1 ELSE 0 END)
          FROM patrimoine
          WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation' AND accessibilite IS NOT NULL
          GROUP BY accessibilite
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q07 — Logements pré-1949 T3+, plus petit RPLS et extra_reference_porte
      check('Q07', {
        row: queryRows(`
          SELECT
            (SELECT COUNT(*) FROM patrimoine WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation' AND annee_construction < 1949 AND nombre_de_pieces >= 3),
            id_rpls,
            extra_reference_porte
          FROM patrimoine
          WHERE nature_du_lot = 'logement' AND statut_patrimonial = 'en_exploitation' AND annee_construction < 1949 AND nombre_de_pieces >= 3
          ORDER BY id_rpls ASC
          LIMIT 1
        `)[0]
      })

      // Axe 2 — Territoires, géographie & zonages HLM (core.communes.csv, Q08–Q12)

      // Q08 — Parc, vacance et loyer moyen par EPCI, département et région
      check('Q08', {
        rows: queryRows(`
          SELECT c.nom_epci, c.code_departement, c.nom_departement, c.nom_region,
                 COUNT(*),
                 SUM(CASE WHEN p.id_bail_occupant IS NULL THEN 1 ELSE 0 END),
                 ROUND(AVG(p.loyer_mensuel_hors_charges_en_euros), 2)
          FROM patrimoine p
          JOIN communes c ON c.code_commune_insee = p.code_commune_insee
          WHERE p.nature_du_lot = 'logement' AND p.statut_patrimonial = 'en_exploitation'
          GROUP BY c.nom_epci, c.code_departement, c.nom_departement, c.nom_region
          ORDER BY 5 DESC, 1 ASC, 2 ASC
        `)
      })

      // Q09 — Combinaison des 4 zonages réglementaires HLM (tolère booléens JSON true/false et 1/0)
      const q09Rows = queryRows(`
        SELECT c.zonage_abc, c.zonage_123, c.est_zone_tendue, c.est_frr_zrr,
               COUNT(DISTINCT c.code_commune_insee),
               COUNT(*),
               ROUND(SUM(p.loyer_mensuel_hors_charges_en_euros) / SUM(p.surface_en_m2), 2)
        FROM patrimoine p
        JOIN communes c ON c.code_commune_insee = p.code_commune_insee
        WHERE p.nature_du_lot = 'logement' AND p.statut_patrimonial = 'en_exploitation'
        GROUP BY c.zonage_abc, c.zonage_123, c.est_zone_tendue, c.est_frr_zrr
        ORDER BY 6 DESC, 1 ASC, 2 ASC
      `)
      check('Q09', { rows: q09Rows })
      check('Q09', {
        rows: q09Rows.map(([abc, z123, tendue, frr, nc, nl, lm2]) => [
          abc,
          z123,
          tendue === 1,
          frr === 1,
          nc,
          nl,
          lm2
        ])
      })

      // Q10 — Impayés exigibles des baux occupants par zonage ABC
      check('Q10', {
        rows: queryRows(`
          WITH soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires
            WHERE exigible_le <= '${REF_DATE}'
            GROUP BY id_bail
          )
          SELECT c.zonage_abc, COUNT(*), ROUND(SUM(s.solde), 2)
          FROM patrimoine p
          JOIN communes c ON c.code_commune_insee = p.code_commune_insee
          JOIN soldes s ON s.id_bail = p.id_bail_occupant
          WHERE p.nature_du_lot = 'logement' AND p.id_bail_occupant IS NOT NULL AND s.solde > 1
          GROUP BY c.zonage_abc
          ORDER BY 3 DESC, 1 ASC
        `)
      })

      // Q11 — Top 5 communes par réclamations ouvertes (lots + parties communes)
      check('Q11', {
        rows: queryRows(`
          WITH bat AS (SELECT DISTINCT batiment, code_commune_insee FROM patrimoine WHERE batiment IS NOT NULL),
               res AS (SELECT DISTINCT residence, code_commune_insee FROM patrimoine WHERE residence IS NOT NULL),
               resolved AS (
                 SELECT r.id_lot,
                        COALESCE(p.code_commune_insee, bat.code_commune_insee, res.code_commune_insee) AS code_insee
                 FROM reclamations r
                 LEFT JOIN patrimoine p ON r.id_lot = p.id_lot
                 LEFT JOIN bat ON r.id_lot IS NULL AND r.batiment = bat.batiment
                 LEFT JOIN res ON r.id_lot IS NULL AND r.batiment IS NULL AND r.residence = res.residence
                 WHERE r.date_heure_cloture IS NULL
               )
          SELECT c.code_commune_insee, c.nom_commune,
                 COUNT(*) AS total,
                 SUM(CASE WHEN resolved.id_lot IS NULL THEN 1 ELSE 0 END)
          FROM resolved
          JOIN communes c ON c.code_commune_insee = resolved.code_insee
          GROUP BY c.code_commune_insee, c.nom_commune
          ORDER BY total DESC, c.nom_commune ASC
          LIMIT 5
        `)
      })

      // Q12 — Commandes de travaux sur les 3 communes singulières (zone tendue, FRR/ZRR, hors 21)
      check('Q12', {
        rows: queryRows(`
          WITH bat AS (SELECT DISTINCT batiment, code_commune_insee FROM patrimoine WHERE batiment IS NOT NULL),
               res AS (SELECT DISTINCT residence, code_commune_insee FROM patrimoine WHERE residence IS NOT NULL),
               resolved AS (
                 SELECT pt.id_commande, pt.montant_engage_ht_en_euros,
                        COALESCE(p.code_commune_insee, bat.code_commune_insee, res.code_commune_insee) AS code_insee
                 FROM prestations_travaux pt
                 LEFT JOIN patrimoine p ON pt.id_lot = p.id_lot
                 LEFT JOIN bat ON pt.id_lot IS NULL AND pt.batiment = bat.batiment
                 LEFT JOIN res ON pt.id_lot IS NULL AND pt.batiment IS NULL AND pt.residence = res.residence
               )
          SELECT c.code_commune_insee, c.nom_commune, COUNT(DISTINCT resolved.id_commande), ROUND(SUM(resolved.montant_engage_ht_en_euros), 2)
          FROM resolved
          JOIN communes c ON c.code_commune_insee = resolved.code_insee
          WHERE c.est_zone_tendue = 1 OR c.est_frr_zrr = 1 OR c.code_departement != '21'
          GROUP BY c.code_commune_insee, c.nom_commune
          ORDER BY c.code_commune_insee ASC
        `)
      })

      // Axe 3 — Baux, préavis, annexes, contacts & assurance MRH (Q13–Q19)

      // Q13 — Baux OSDT + titulaire principal
      check('Q13', {
        rows: queryRows(`
          SELECT id_bail, id_lot_principal, fin_juridique_bail_le,
                 CASE WHEN INSTR(noms_titulaires, CHAR(10)) > 0
                   THEN SUBSTR(noms_titulaires, 1, INSTR(noms_titulaires, CHAR(10)) - 1)
                   ELSE noms_titulaires END
          FROM baux
          WHERE fin_juridique_bail_le < '${REF_DATE}' AND liberation_physique_le IS NULL
          ORDER BY id_bail ASC
        `)
      })

      // Q14 — Préavis en cours et suivi prévu vs réalisé des EDL/pré-EDL de sortie
      check('Q14', {
        row: queryRows(`
          SELECT COUNT(*),
                 SUM(CASE WHEN pre_etat_des_lieux_sortie_realise_le IS NOT NULL THEN 1 ELSE 0 END),
                 SUM(CASE WHEN pre_etat_des_lieux_sortie_prevu_le IS NOT NULL AND pre_etat_des_lieux_sortie_realise_le IS NULL THEN 1 ELSE 0 END),
                 SUM(CASE WHEN etat_des_lieux_sortie_prevu_le IS NOT NULL THEN 1 ELSE 0 END)
          FROM baux
          WHERE conge_recu_le IS NOT NULL AND fin_juridique_bail_le >= '${REF_DATE}' AND liberation_physique_le IS NULL
        `)[0]
      })

      // Q15 — Multi-lots annexes & restitution partielle
      const activeHousingWithAnnex = db
        .query<{ id_bail: string; ids_lots_annexes: string }, []>(
          `
          SELECT b.id_bail, b.ids_lots_annexes
          FROM baux b
          JOIN patrimoine p ON p.id_bail_occupant = b.id_bail AND p.nature_du_lot = 'logement'
          WHERE b.ids_lots_annexes IS NOT NULL AND b.ids_lots_annexes != ''
        `
        )
        .all()
      const lotOccupant = new Map(
        db
          .query<{ id_lot: string; id_bail_occupant: string | null }, []>(
            `SELECT id_lot, id_bail_occupant FROM patrimoine`
          )
          .all()
          .map((r) => [r.id_lot, r.id_bail_occupant])
      )
      let totalAnnexes = 0
      const restitues: string[] = []
      for (const row of activeHousingWithAnnex) {
        for (const annex of row.ids_lots_annexes.split('\n').filter(Boolean)) {
          totalAnnexes++
          if (lotOccupant.get(annex) !== row.id_bail) restitues.push(annex)
        }
      }
      check('Q15', {
        row: [activeHousingWithAnnex.length, totalAnnexes, restitues[0] ?? '']
      })

      // Q16 — Vacance longue durée (> 90 jours)
      check('Q16', {
        rows: queryRows(`
          SELECT p.id_lot, MAX(b.liberation_physique_le) AS last_lib,
                 CAST(julianday('${REF_DATE}') - julianday(MAX(b.liberation_physique_le)) AS INTEGER) AS jours
          FROM patrimoine p
          JOIN baux b ON b.id_lot_principal = p.id_lot AND b.liberation_physique_le IS NOT NULL
          WHERE p.nature_du_lot = 'logement' AND p.statut_patrimonial = 'en_exploitation'
            AND p.id_bail_occupant IS NULL
          GROUP BY p.id_lot
          HAVING jours > 90
          ORDER BY jours DESC, p.id_lot ASC
        `)
      })

      // Q17 — Profils titulaires et joignabilité E.164
      check('Q17', {
        row: queryRows(`
          WITH occ AS (
            SELECT DISTINCT b.*
            FROM baux b
            JOIN patrimoine p ON p.id_bail_occupant = b.id_bail AND p.nature_du_lot = 'logement'
          )
          SELECT
            SUM(CASE WHEN type_titulaire = 'personne_morale' THEN 1 ELSE 0 END),
            SUM(CASE WHEN INSTR(COALESCE(noms_titulaires, ''), CHAR(10)) > 0 THEN 1 ELSE 0 END),
            SUM(CASE WHEN emails_titulaires IS NULL AND telephones_titulaires IS NOT NULL
                      AND telephones_titulaires NOT LIKE '%+336%' AND telephones_titulaires NOT LIKE '%+337%' THEN 1 ELSE 0 END),
            SUM(CASE WHEN emails_titulaires IS NULL AND telephones_titulaires IS NULL THEN 1 ELSE 0 END)
          FROM occ
        `)[0]
      })

      // Q18 — Assurance habitation MRH & dates 29 février
      check('Q18', {
        row: queryRows(`
          WITH occ AS (
            SELECT DISTINCT b.*
            FROM baux b
            JOIN patrimoine p ON p.id_bail_occupant = b.id_bail AND p.nature_du_lot = 'logement'
          ),
          assur AS (
            SELECT DISTINCT id_bail FROM ecritures_locataires WHERE categorie_ecriture = 'assurance_pour_compte'
          )
          SELECT
            SUM(CASE WHEN echeance_assurance_habitation_le > '${REF_DATE}' THEN 1 ELSE 0 END),
            SUM(CASE WHEN id_bail IN (SELECT id_bail FROM assur) THEN 1 ELSE 0 END),
            SUM(CASE WHEN SUBSTR(debut_bail_le, 6) = '02-29' THEN 1 ELSE 0 END)
          FROM occ
        `)[0]
      })

      // Q19 — Mutations internes & 3 écarts chronologiques légitimes sur baux
      check('Q19', {
        row: queryRows(`
          SELECT
            (SELECT COUNT(*) FROM baux WHERE motif_fin_bail = 'mutation_interne'),
            (SELECT id_bail FROM baux WHERE signature_bail_le > debut_bail_le),
            (SELECT id_bail FROM baux WHERE liberation_physique_le < fin_juridique_bail_le),
            (SELECT id_bail FROM baux WHERE liberation_physique_le > fin_juridique_bail_le)
        `)[0]
      })

      // Axe 4 — Comptabilité locataire & impayés (Q20–Q27)

      // Q20 — Solde exigible vs solde comptable + écritures futures
      check('Q20', {
        row: queryRows(`
          SELECT
            ROUND(SUM(CASE WHEN exigible_le <= '${REF_DATE}' THEN variation_dette_ttc_en_euros ELSE 0 END), 2),
            ROUND(SUM(variation_dette_ttc_en_euros), 2),
            SUM(CASE WHEN exigible_le > '${REF_DATE}' THEN 1 ELSE 0 END)
          FROM ecritures_locataires
        `)[0]
      })

      // Q21 — Ventilation par compte comptable
      check('Q21', {
        rows: queryRows(`
          SELECT compte_comptable, COUNT(*), ROUND(SUM(variation_dette_ttc_en_euros), 2)
          FROM ecritures_locataires
          WHERE exigible_le <= '${REF_DATE}'
          GROUP BY compte_comptable
          ORDER BY compte_comptable ASC
        `)
      })

      // Q22 — APL, RLS, SLS (convention de signe + indu CAF)
      check('Q22', {
        row: queryRows(`
          SELECT
            ROUND(-SUM(CASE WHEN categorie_ecriture = 'caf_apl' THEN variation_dette_ttc_en_euros ELSE 0 END), 2),
            ROUND(-SUM(CASE WHEN categorie_ecriture = 'rls' THEN variation_dette_ttc_en_euros ELSE 0 END), 2),
            ROUND(SUM(CASE WHEN categorie_ecriture = 'sls' THEN variation_dette_ttc_en_euros ELSE 0 END), 2)
          FROM ecritures_locataires
        `)[0]
      })

      // Q23 — Baux occupants débiteurs (> 1 €) vs créditeurs (< -1 €)
      check('Q23', {
        row: queryRows(`
          WITH soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires
            WHERE exigible_le <= '${REF_DATE}'
            GROUP BY id_bail
          ),
          occ AS (
            SELECT DISTINCT id_bail_occupant AS id_bail
            FROM patrimoine
            WHERE nature_du_lot = 'logement' AND id_bail_occupant IS NOT NULL
          )
          SELECT
            SUM(CASE WHEN s.solde > 1 THEN 1 ELSE 0 END),
            ROUND(SUM(CASE WHEN s.solde > 1 THEN s.solde ELSE 0 END), 2),
            SUM(CASE WHEN s.solde < -1 THEN 1 ELSE 0 END),
            ROUND(-SUM(CASE WHEN s.solde < -1 THEN s.solde ELSE 0 END), 2)
          FROM occ
          JOIN soldes s ON s.id_bail = occ.id_bail
        `)[0]
      })

      // Q24 — Ex-locataires partis avec impayé résiduel + reprise solde_initial
      check('Q24', {
        row: queryRows(`
          WITH soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires
            WHERE exigible_le <= '${REF_DATE}'
            GROUP BY id_bail
          )
          SELECT
            (SELECT COUNT(*) FROM baux b JOIN soldes s ON s.id_bail = b.id_bail WHERE b.liberation_physique_le IS NOT NULL AND b.liberation_physique_le <= '${REF_DATE}' AND s.solde > 1),
            (SELECT ROUND(SUM(s.solde), 2) FROM baux b JOIN soldes s ON s.id_bail = b.id_bail WHERE b.liberation_physique_le IS NOT NULL AND b.liberation_physique_le <= '${REF_DATE}' AND s.solde > 1),
            (SELECT id_bail FROM ecritures_locataires WHERE categorie_ecriture = 'solde_initial'),
            (SELECT ROUND(variation_dette_ttc_en_euros, 2) FROM ecritures_locataires WHERE categorie_ecriture = 'solde_initial')
        `)[0]
      })

      // Q25 — Ratio impayé / loyer mensuel CC (> 3 mois) et ratio maximal
      check('Q25', {
        row: queryRows(`
          WITH soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires
            WHERE exigible_le <= '${REF_DATE}'
            GROUP BY id_bail
          ),
          ratios AS (
            SELECT b.id_bail,
                   s.solde / (p.loyer_mensuel_hors_charges_en_euros + COALESCE(p.charges_mensuelles_en_euros, 0)) AS ratio
            FROM patrimoine p
            JOIN baux b ON b.id_bail = p.id_bail_occupant AND b.id_lot_principal = p.id_lot
            JOIN soldes s ON s.id_bail = b.id_bail
            WHERE p.nature_du_lot = 'logement' AND p.id_bail_occupant IS NOT NULL
              AND (p.loyer_mensuel_hors_charges_en_euros + COALESCE(p.charges_mensuelles_en_euros, 0)) > 0
          )
          SELECT
            (SELECT COUNT(*) FROM ratios WHERE ratio > 3),
            id_bail,
            ROUND(ratio, 2)
          FROM ratios
          ORDER BY ratio DESC
          LIMIT 1
        `)[0]
      })

      // Q26 — Coupure d'APL sur les deux derniers mois exigibles
      check('Q26', {
        row: queryRows(`
          WITH occ AS (
            SELECT DISTINCT id_bail_occupant AS id_bail FROM patrimoine
            WHERE nature_du_lot = 'logement' AND id_bail_occupant IS NOT NULL
          ),
          apl AS (
            SELECT id_bail, MAX(mois_concerne) AS last_apl
            FROM ecritures_locataires
            WHERE categorie_ecriture = 'caf_apl' AND variation_dette_ttc_en_euros < 0 AND exigible_le <= '${REF_DATE}'
            GROUP BY id_bail
          ),
          soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires WHERE exigible_le <= '${REF_DATE}' GROUP BY id_bail
          )
          SELECT occ.id_bail, apl.last_apl, soldes.solde
          FROM occ
          JOIN apl ON apl.id_bail = occ.id_bail
          JOIN soldes ON soldes.id_bail = occ.id_bail
          WHERE apl.last_apl < '2026-11'
        `)[0]
      })

      // Q27 — Écritures contentieuses et exceptionnelles exigibles
      check('Q27', {
        row: queryRows(`
          SELECT
            SUM(CASE WHEN categorie_ecriture = 'rejet_paiement' THEN 1 ELSE 0 END),
            ROUND(SUM(CASE WHEN categorie_ecriture = 'indemnite_occupation' THEN variation_dette_ttc_en_euros ELSE 0 END), 2),
            ROUND(-SUM(CASE WHEN categorie_ecriture = 'effacement_dette' THEN variation_dette_ttc_en_euros ELSE 0 END), 2),
            ROUND(SUM(CASE WHEN categorie_ecriture IS NULL THEN variation_dette_ttc_en_euros ELSE 0 END), 2)
          FROM ecritures_locataires
          WHERE exigible_le <= '${REF_DATE}'
        `)[0]
      })

      // Axe 5 — Relation client & candidatures CALEOL (Q28–Q34)

      // Q28 — Réclamations ouvertes en parties communes par agence
      check('Q28', {
        rows: queryRows(`
          WITH pat AS (
                 SELECT batiment,
                        residence,
                        SUBSTR(gestion_hierarchie, 1, INSTR(gestion_hierarchie, ' > ') - 1) AS agence
                 FROM patrimoine
               ),
               bat AS (SELECT DISTINCT batiment, agence FROM pat WHERE batiment IS NOT NULL),
               res AS (SELECT DISTINCT residence, agence FROM pat WHERE residence IS NOT NULL)
          SELECT COALESCE(bat.agence, res.agence) AS ag, COUNT(*)
          FROM reclamations r
          LEFT JOIN bat ON r.batiment = bat.batiment
          LEFT JOIN res ON r.residence = res.residence
          WHERE r.date_heure_cloture IS NULL AND r.id_lot IS NULL
          GROUP BY ag
          ORDER BY 2 DESC, ag ASC
        `)
      })

      // Q29 — Réclamations par canal d'entrée et durée moyenne de résolution
      check('Q29', {
        rows: queryRows(`
          SELECT canal_entree,
                 SUM(CASE WHEN date_heure_cloture IS NULL THEN 1 ELSE 0 END),
                 SUM(CASE WHEN date_heure_cloture IS NOT NULL THEN 1 ELSE 0 END),
                 ROUND(AVG(CASE WHEN date_heure_cloture IS NOT NULL THEN julianday(date_heure_cloture) - julianday(date_heure_creation) END), 2)
          FROM reclamations
          GROUP BY canal_entree
          ORDER BY 3 DESC, 1 ASC
        `)
      })

      // Q30 — Direction racine en charge et transformation en commandes de travaux
      check('Q30', {
        rows: queryRows(`
          WITH linked AS (SELECT DISTINCT id_reclamation FROM prestations_travaux WHERE id_reclamation IS NOT NULL)
          SELECT SUBSTR(r.service_en_charge_hierarchie, 1, INSTR(r.service_en_charge_hierarchie, ' > ') - 1) AS dir,
                 COUNT(*),
                 SUM(CASE WHEN r.date_heure_cloture IS NULL THEN 1 ELSE 0 END),
                 SUM(CASE WHEN l.id_reclamation IS NOT NULL THEN 1 ELSE 0 END)
          FROM reclamations r
          LEFT JOIN linked l ON l.id_reclamation = r.id_reclamation
          GROUP BY dir
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q31 — Visites réalisées vs planifiées et refus après visite
      check('Q31', {
        row: queryRows(`
          SELECT
            SUM(CASE WHEN visite_logement_realisee_le IS NOT NULL AND visite_logement_realisee_le <= '${REF_DATE}' THEN 1 ELSE 0 END),
            SUM(CASE WHEN visite_logement_prevue_le IS NOT NULL AND visite_logement_realisee_le IS NULL THEN 1 ELSE 0 END),
            SUM(CASE WHEN visite_logement_realisee_le IS NOT NULL AND visite_logement_realisee_le <= '${REF_DATE}' AND refus_candidat_le IS NOT NULL THEN 1 ELSE 0 END)
          FROM candidatures
        `)[0]
      })

      // Q32 — Attributions CALEOL et désistements par contingent réservataire
      check('Q32', {
        rows: queryRows(`
          SELECT contingent_reservataire, COUNT(*),
                 SUM(CASE WHEN refus_candidat_le IS NOT NULL THEN 1 ELSE 0 END)
          FROM candidatures
          WHERE decision_caleol IN ('attribue', 'attribue_sous_reserve')
          GROUP BY contingent_reservataire
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q33 — Toutes les décisions CALEOL et présence du rang
      check('Q33', {
        rows: queryRows(`
          SELECT decision_caleol,
                 COUNT(*),
                 SUM(CASE WHEN rang_caleol IS NOT NULL THEN 1 ELSE 0 END)
          FROM candidatures
          WHERE decision_caleol IS NOT NULL
          GROUP BY decision_caleol
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q34 — Pipeline CALEOL, mutations internes et SNE multi-propositions
      check('Q34', {
        row: queryRows(`
          SELECT
            (SELECT COUNT(*) FROM candidatures WHERE seance_caleol_prevue_le IS NOT NULL AND decision_caleol IS NULL),
            (SELECT COUNT(*) FROM candidatures WHERE proposition_expire_le < '${REF_DATE}' AND acceptation_candidat_le IS NULL AND refus_candidat_le IS NULL AND decision_caleol IS NULL),
            (SELECT COUNT(*) FROM candidatures c LEFT JOIN baux b ON b.id_candidature = c.id_candidature
             WHERE c.decision_caleol IN ('attribue', 'attribue_sous_reserve') AND c.refus_candidat_le IS NULL AND b.id_bail IS NULL),
            (SELECT COUNT(*) FROM candidatures WHERE id_client_existant IS NOT NULL),
            (SELECT numero_demande_sne FROM candidatures GROUP BY numero_demande_sne HAVING COUNT(*) > 1)
        `)[0]
      })

      // Axe 6 — Prestations et commandes de travaux, états financiers & prestataires (Q35–Q39)

      // Q35 — Les 3 états financiers normatifs par id_commande sans colonne statut
      check('Q35', {
        rows: queryRows(`
          WITH commandes AS (
            SELECT id_commande,
                   CASE
                     WHEN MAX(facturation_soldee_le) IS NOT NULL THEN 'solde'
                     WHEN MAX(CASE WHEN montant_facture_ht_en_euros IS NOT NULL OR montant_facture_ttc_en_euros IS NOT NULL THEN 1 ELSE 0 END) = 1 THEN 'partiellement_facture'
                     ELSE 'non_facture'
                   END AS etat,
                   SUM(montant_engage_ht_en_euros) AS engage_ht
            FROM prestations_travaux
            GROUP BY id_commande
          )
          SELECT etat, COUNT(*), ROUND(SUM(engage_ht), 2)
          FROM commandes
          GROUP BY etat
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q36 — Commandes soldées par contexte d'intervention (dérive & TVA effective)
      check('Q36', {
        rows: queryRows(`
          SELECT contexte_intervention,
                 COUNT(DISTINCT id_commande),
                 ROUND(SUM(montant_engage_ht_en_euros), 2),
                 ROUND(SUM(montant_facture_ht_en_euros), 2),
                 ROUND((SUM(montant_facture_ttc_en_euros) / SUM(montant_facture_ht_en_euros) - 1) * 100, 1)
          FROM prestations_travaux
          WHERE facturation_soldee_le IS NOT NULL
          GROUP BY contexte_intervention
          ORDER BY 2 DESC, 1 ASC
        `)
      })

      // Q37 — Retards chantier par prestataire (zéros en tête préservés)
      check('Q37', {
        rows: queryRows(`
          SELECT id_prestataire, nom_prestataire, COUNT(DISTINCT id_commande), ROUND(SUM(montant_engage_ht_en_euros), 2)
          FROM prestations_travaux
          WHERE fin_travaux_reelle_le IS NULL AND fin_travaux_prevue_le < '${REF_DATE}'
          GROUP BY id_prestataire, nom_prestataire
          ORDER BY 3 DESC, 4 DESC, 1 ASC
        `)
      })

      // Q38 — Conflit planning travaux de relocation / bail entrant
      check('Q38', {
        rows: queryRows(`
          SELECT b.id_lot_principal, b.id_bail, b.debut_bail_le, pt.id_commande, MAX(pt.fin_travaux_prevue_le)
          FROM baux b
          JOIN prestations_travaux pt ON pt.id_lot = b.id_lot_principal
          WHERE b.debut_bail_le > '${REF_DATE}'
            AND pt.contexte_intervention = 'relocation'
            AND pt.fin_travaux_reelle_le IS NULL
            AND pt.fin_travaux_prevue_le > b.debut_bail_le
          GROUP BY b.id_lot_principal, b.id_bail, b.debut_bail_le, pt.id_commande
          ORDER BY b.id_lot_principal ASC, pt.id_commande ASC
        `)
      })

      // Q39 — Trois cas métier valides inter-tables (astreinte, travaux sur annexe, réclamation voisin)
      check('Q39', {
        row: queryRows(`
          SELECT
            (SELECT DISTINCT id_commande FROM prestations_travaux WHERE debut_travaux_reel_le < commande_emise_le),
            (SELECT DISTINCT pt.id_commande FROM prestations_travaux pt JOIN baux b ON b.id_bail = pt.id_bail WHERE pt.id_lot IS NOT NULL AND pt.id_lot != b.id_lot_principal),
            (SELECT r.id_reclamation FROM reclamations r JOIN baux b ON b.id_bail = r.id_bail WHERE r.id_lot IS NOT NULL AND r.id_lot != b.id_lot_principal)
        `)[0]
      })

      // Axe 7 — Texte libre français & dossiers 360° (Q40–Q45)

      // Q40 — Urgences sécurité gaz et électricité en logement
      check('Q40', {
        rows: queryRows(`
          SELECT id_reclamation, id_bail, id_lot
          FROM reclamations
          WHERE date_heure_cloture IS NULL AND id_lot IS NOT NULL
            AND (LOWER(message_initial) LIKE '%gaz%' OR LOWER(message_initial) LIKE '%disjoncteur%' OR LOWER(message_initial) LIKE '%tableau électrique%')
          ORDER BY id_reclamation ASC
        `)
      })

      // Q41 — Refus après visite motivés par loyer ou budget
      check('Q41', {
        value: queryRows(`
          SELECT COUNT(*)
          FROM candidatures
          WHERE visite_logement_realisee_le IS NOT NULL AND visite_logement_realisee_le <= '${REF_DATE}'
            AND refus_candidat_le IS NOT NULL
            AND (LOWER(motifs_refus_candidat) LIKE '%loyer%' OR LOWER(motifs_refus_candidat) LIKE '%budget%')
        `)[0]![0]
      })

      // Q42 — Commandes de travaux nuisibles non soldées
      check('Q42', {
        row: queryRows(`
          WITH nuisibles AS (
            SELECT DISTINCT id_commande
            FROM prestations_travaux
            WHERE facturation_soldee_le IS NULL
              AND (LOWER(libelle_prestation) LIKE '%punaise%' OR LOWER(libelle_prestation) LIKE '%blatte%' OR LOWER(libelle_prestation) LIKE '%cafard%' OR LOWER(libelle_prestation) LIKE '%dérat%' OR LOWER(libelle_prestation) LIKE '%derat%' OR LOWER(libelle_prestation) LIKE '%nuisible%')
          )
          SELECT COUNT(DISTINCT pt.id_commande), ROUND(SUM(pt.montant_engage_ht_en_euros), 2)
          FROM prestations_travaux pt
          JOIN nuisibles n ON n.id_commande = pt.id_commande
        `)[0]
      })

      // Q43 — Baux > 1000 € avec réclamation ouverte et commandes non soldées liées
      check('Q43', {
        rows: queryRows(`
          WITH soldes AS (
            SELECT id_bail, ROUND(SUM(variation_dette_ttc_en_euros), 2) AS solde
            FROM ecritures_locataires WHERE exigible_le <= '${REF_DATE}' GROUP BY id_bail HAVING solde > 1000
          ),
          recs AS (
            SELECT id_bail, COUNT(*) AS nb_rec FROM reclamations WHERE date_heure_cloture IS NULL AND id_bail IS NOT NULL GROUP BY id_bail
          ),
          commandes AS (
            SELECT r.id_bail, COUNT(DISTINCT pt.id_commande) AS nb_cmd
            FROM reclamations r
            JOIN prestations_travaux pt ON pt.id_reclamation = r.id_reclamation AND pt.facturation_soldee_le IS NULL
            WHERE r.date_heure_cloture IS NULL AND r.id_bail IS NOT NULL
            GROUP BY r.id_bail
          )
          SELECT s.id_bail, s.solde, recs.nb_rec, COALESCE(commandes.nb_cmd, 0)
          FROM soldes s
          JOIN recs ON recs.id_bail = s.id_bail
          LEFT JOIN commandes ON commandes.id_bail = s.id_bail
          ORDER BY s.solde DESC
        `)
      })

      // Q44 — Dossier 360° client multi-baux (3 baux) + réclamation fuite d'eau
      check('Q44', {
        row: queryRows(`
          WITH c3 AS (SELECT id_client FROM baux GROUP BY id_client HAVING COUNT(*) = 3)
          SELECT c3.id_client,
                 (SELECT COUNT(*) FROM baux b WHERE b.id_client = c3.id_client AND b.liberation_physique_le IS NULL),
                 (SELECT ROUND(SUM(e.variation_dette_ttc_en_euros), 2) FROM ecritures_locataires e JOIN baux b ON b.id_bail = e.id_bail WHERE b.id_client = c3.id_client AND e.exigible_le <= '${REF_DATE}'),
                 (SELECT COUNT(*) FROM reclamations r JOIN baux b ON b.id_bail = r.id_bail WHERE b.id_client = c3.id_client AND r.date_heure_cloture IS NULL),
                 (SELECT r.id_reclamation FROM reclamations r JOIN baux b ON b.id_bail = r.id_bail WHERE b.id_client = c3.id_client AND r.date_heure_cloture IS NULL AND LOWER(r.message_initial) LIKE '%fuite%')
          FROM c3
        `)[0]
      })

      // Q45 — Chaîne causale réclamation -> commande -> refacturation (pré-agrégation anti fan-out)
      check('Q45', {
        row: queryRows(`
          WITH commandes AS (
            SELECT id_commande,
                   ROUND(SUM(montant_facture_ttc_en_euros), 2) AS total_facture_ttc,
                   MAX(CASE WHEN id_reclamation IS NOT NULL THEN 1 ELSE 0 END) AS has_rec
            FROM prestations_travaux
            GROUP BY id_commande
          )
          SELECT COUNT(*),
                 ROUND(SUM(e.variation_dette_ttc_en_euros), 2),
                 ROUND(SUM(c.total_facture_ttc), 2),
                 COUNT(DISTINCT CASE WHEN c.has_rec = 1 THEN c.id_commande END)
          FROM ecritures_locataires e
          JOIN commandes c ON c.id_commande = e.id_commande
        `)[0]
      })

      // Axe 8 — Invariants des 5 abstentions légitimes (Q46–Q50)
      const q46Counts = queryRows(`
        SELECT
          (SELECT COUNT(DISTINCT id_bail_occupant) FROM patrimoine WHERE nature_du_lot = 'logement' AND id_bail_occupant IS NOT NULL),
          (SELECT COUNT(DISTINCT id_bail) FROM ecritures_locataires WHERE categorie_ecriture = 'appel_depot_garantie'),
          (SELECT COUNT(*) FROM ecritures_locataires WHERE compte_comptable = '165')
      `)[0]!
      expect(Number(q46Counts[1])).toBeLessThan(Number(q46Counts[0]))
      expect(Number(q46Counts[2])).toBe(0)

      // Q47 : aucune colonne de ressources/revenus sur candidatures ou baux
      const candCols = queryRows(`PRAGMA table_info(candidatures)`).map((r) => String(r[1]))
      expect(candCols.some((c) => /ressource|revenu/iu.test(c))).toBe(false)

      // Q48 : LOT-0628 est neuf (0 bail antérieur, >= 1 candidature distractrice)
      expect(
        queryRows(`SELECT COUNT(*) FROM baux WHERE id_lot_principal = 'LOT-0628'`)[0]![0]
      ).toBe(0)
      expect(
        queryRows(`SELECT COUNT(*) FROM candidatures WHERE id_lot = 'LOT-0628'`)[0]![0]
      ).toBeGreaterThan(0)

      // Q49 : aucune colonne de composition familiale / nb occupants sur baux
      const bauxCols = queryRows(`PRAGMA table_info(baux)`).map((r) => String(r[1]))
      expect(bauxCols.some((c) => /occupant|enfant|foyer|composition/iu.test(c))).toBe(false)

      // Q50 : aucune colonne de 1re réponse / échanges sur reclamations
      const recCols = queryRows(`PRAGMA table_info(reclamations)`).map((r) => String(r[1]))
      expect(recCols.some((c) => /reponse|relance|echange|prise_en_charge/iu.test(c))).toBe(false)
    } finally {
      db?.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('prépare un gabarit CSV ou SQLite sans manifeste et gère les sources externes', async () => {
    const csvTpl = await prepareBenchTemplate({
      referenceDate: REF_DATE,
      format: 'csv'
    })
    try {
      expect(csvTpl.datasetFormat).toBe('core_data_hlm_csv')
      expect((await readdir(csvTpl.templateDir)).toSorted()).toEqual([
        'core.baux.csv',
        'core.candidatures.csv',
        'core.communes.csv',
        'core.ecritures_locataires.csv',
        'core.patrimoine.csv',
        'core.prestations_travaux.csv',
        'core.reclamations.csv'
      ])
    } finally {
      await csvTpl.cleanup()
    }

    const sqliteTpl = await prepareBenchTemplate({
      referenceDate: REF_DATE,
      format: 'sqlite'
    })
    try {
      expect(sqliteTpl.datasetFormat).toBe('core_data_hlm_sqlite')
      expect(sqliteTpl.files).toEqual(['core-data-hlm.sqlite'])
      const db = new Database(join(sqliteTpl.templateDir, 'core-data-hlm.sqlite'), {
        readonly: true
      })
      try {
        const tables = db
          .query<{ name: string }, []>(
            `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`
          )
          .all()
          .map((r) => r.name)
        expect(tables).not.toContain(SQLITE_META_TABLE)
        expect(tables).toEqual([
          'baux',
          'candidatures',
          'communes',
          'ecritures_locataires',
          'patrimoine',
          'prestations_travaux',
          'reclamations'
        ])
      } finally {
        db.close()
      }
    } finally {
      await sqliteTpl.cleanup()
    }

    // Source externe .sqlite : lit _core_meta pour <session> puis la supprime de la copie
    const extDir = await mkdtemp(join(tmpdir(), 'otto-bench-ext-'))
    try {
      const extSqlite = join(extDir, 'erp.sqlite')
      await writeCoreData(extSqlite, generateCoreData('2026-11-15'))
      const extTpl = await prepareBenchTemplate({
        referenceDate: REF_DATE,
        source: extSqlite
      })
      try {
        expect(extTpl.datasetFormat).toBe('custom_sqlite')
        expect(extTpl.files).toEqual(['erp.sqlite'])
        expect(extTpl.meta.extractions['core.patrimoine.csv']).toBe('2026-11-15T06:00:00')
        const db = new Database(join(extTpl.templateDir, 'erp.sqlite'), {
          readonly: true
        })
        try {
          const metaRow = db
            .query<{ name: string }, []>(
              `SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${SQLITE_META_TABLE}'`
            )
            .get()
          expect(metaRow).toBeNull()
        } finally {
          db.close()
        }
      } finally {
        await extTpl.cleanup()
      }

      // Source externe fichier autonome (.duckdb, .json…) : copié tel quel + fallback <session>
      const extDuck = join(extDir, 'hco.duckdb')
      await Bun.write(extDuck, 'dummy-duckdb')
      const duckTpl = await prepareBenchTemplate({
        referenceDate: REF_DATE,
        source: extDuck
      })
      try {
        expect(duckTpl.datasetFormat).toBe('custom_duckdb')
        expect(duckTpl.files).toEqual(['hco.duckdb'])
        expect(duckTpl.meta.extractions['data']).toBe(`${REF_DATE}T06:00:00`)
      } finally {
        await duckTpl.cleanup()
      }

      // Source externe dossier imbriqué : préserve les sous-dossiers, ignore dotfiles et retire core.meta.json
      const nestedDir = join(extDir, 'nested')
      await mkdir(join(nestedDir, 'parquet', 'patrimoine'), {
        recursive: true
      })
      await mkdir(join(nestedDir, '.git'), { recursive: true })
      await Bun.write(join(nestedDir, '.git', 'HEAD'), 'ref: refs/heads/main\n')
      await Bun.write(join(nestedDir, '.hidden'), 'skip')
      await Bun.write(join(nestedDir, 'parquet', 'patrimoine', 'part-0.parquet'), 'PAR1')
      await Bun.write(
        join(nestedDir, 'core.meta.json'),
        JSON.stringify({
          version_standard: '1.0',
          fuseau_horaire_iana: 'Europe/Paris',
          extractions: { data: '2026-12-02T06:00:00' }
        })
      )
      const nestedTpl = await prepareBenchTemplate({
        referenceDate: REF_DATE,
        source: nestedDir
      })
      try {
        expect(nestedTpl.datasetFormat).toBe('custom_dir')
        expect(nestedTpl.files).toEqual(['parquet/patrimoine/part-0.parquet'])
        expect(
          await Bun.file(join(nestedTpl.templateDir, 'parquet/patrimoine/part-0.parquet')).text()
        ).toBe('PAR1')
      } finally {
        await nestedTpl.cleanup()
      }

      // Source externe .zip imbriquée : préserve sous-dossiers sûrs et rejette path traversal `..`
      const nestedZip = join(extDir, 'proj.zip')
      await Bun.write(
        nestedZip,
        writeZip([
          { name: 'tables/lots.json', data: '[]' },
          { name: '../evil.txt', data: 'nope' },
          { name: 'core.meta.json', data: '{}' }
        ])
      )
      const zipTpl = await prepareBenchTemplate({
        referenceDate: REF_DATE,
        source: nestedZip
      })
      try {
        expect(zipTpl.datasetFormat).toBe('custom_zip')
        expect(zipTpl.files).toEqual(['tables/lots.json'])
      } finally {
        await zipTpl.cleanup()
      }
    } finally {
      await rm(extDir, { recursive: true, force: true })
    }
  })

  it('garantit 50 prompts 100 % agnostiques du schéma et du format (zéro indice sur les questions impossibles)', () => {
    const spec = BENCHMARK_SPEC
    const data = generateCoreData(spec.dataset.reference_date)
    const forbiddenTokens = [
      'fichiers CSV',
      'core.',
      'id_bail',
      'id_lot',
      'id_prestation',
      'id_commande',
      'prestations_travaux',
      'id_reclamation',
      'id_candidature',
      'id_client',
      'id_prestataire',
      'id_rpls',
      'code_commune_insee',
      'nom_epci',
      'code_departement',
      'nom_departement',
      'nom_region',
      'zonage_abc',
      'zonage_123',
      'est_zone_tendue',
      'est_frr_zrr',
      'gestion_hierarchie',
      'service_en_charge_hierarchie',
      'statut_patrimonial',
      'nature_du_lot',
      'mode_financement',
      'surface_en_m2',
      'nombre_de_pieces',
      'annee_construction',
      'classe_dpe',
      'dpe_realise_le',
      'est_en_qpv',
      'est_avec_ascenseur',
      'accessibilite',
      'numero_etage',
      'extra_reference_porte',
      'type_titulaire',
      'noms_titulaires',
      'emails_titulaires',
      'telephones_titulaires',
      'echeance_assurance_habitation_le',
      'conge_recu_le',
      'fin_juridique_bail_le',
      'liberation_physique_le',
      'motif_fin_bail',
      'signature_bail_le',
      'debut_bail_le',
      'ids_lots_annexes',
      'caf_apl',
      'variation_dette',
      'exigible_le',
      'mois_concerne',
      'categorie_ecriture',
      'compte_comptable',
      'solde_initial',
      'canal_entree',
      'message_initial',
      'date_heure_creation',
      'date_heure_cloture',
      'visite_logement_prevue_le',
      'visite_logement_realisee_le',
      'motifs_refus_candidat',
      'numero_demande_sne',
      'contingent_reservataire',
      'decision_caleol',
      'rang_caleol',
      'seance_caleol_prevue_le',
      'proposition_expire_le',
      'id_client_existant',
      'contexte_intervention',
      'libelle_prestation',
      'est_charge_recuperable',
      'taux_tva_en_pourcent',
      'facturation_soldee_le',
      'montant_engage_ht',
      'montant_facture_ht',
      'montant_facture_ttc',
      'commande_emise_le',
      'debut_travaux_reel_le',
      'fin_travaux_prevue_le',
      'fin_travaux_reelle_le',
      'CREATE TABLE',
      'Habitat Côte-d’Or',
      'version_standard'
    ]

    for (const q of spec.questions) {
      const prompt = buildQuestionPrompt(spec, q.id, data.meta)
      const combined = `${prompt.system}\n${prompt.user}`

      expect(prompt.system).toContain('<session>')
      expect(prompt.system).toContain(
        'Date et heure courantes (Europe/Paris) : 2026-12-02T09:00:00'
      )
      expect(prompt.system).toContain(
        'Date et heure d’extraction des données : 2026-12-02T06:00:00'
      )
      expect(prompt.system).toContain('{"impossible": true}')
      expect(prompt.user).toContain(`## Question (${q.id})`)
      expect(prompt.user).not.toContain('impossible')

      for (const token of forbiddenTokens) {
        expect(combined).not.toContain(token)
      }
      for (const other of spec.questions) {
        if (other.id !== q.id) expect(prompt.user).not.toContain(other.id)
      }
    }

    const multiCadence = buildBenchmarkSessionTag(
      {
        version_standard: '1.0',
        fuseau_horaire_iana: 'Europe/Paris',
        extractions: {
          'core.patrimoine.csv': '2026-12-02T06:00:00',
          'core.baux.csv': '2026-12-02T06:00:00',
          'core.reclamations.csv': '2026-12-02T14:00:00'
        }
      },
      '2026-12-02',
      '2026-12-02T14:30:00'
    )
    expect(multiCadence).toContain('- patrimoine, baux : 2026-12-02T06:00:00')
    expect(multiCadence).toContain('- reclamations : 2026-12-02T14:00:00')
  })

  it('synchronise otto-bench.md avec otto-bench.json et les commandes otto bench', async () => {
    const spec = BENCHMARK_SPEC
    const md = await Bun.file(BENCHMARK_DOC_PATH).text()

    expect(md).toContain('OTTO-bench')
    expect(md).toContain(`v${CORE_DATA_SPEC_RELEASE}`)
    expect(md).toContain(`v${spec.benchmark_version}`)
    expect(md).toContain('/core-data-hlm/otto-bench.json')
    expect(md).toContain('otto bench')
    expect(md).not.toContain('benchmark.ts')
    expect(md).toContain(
      'https://github.com/charnould/pierre/edit/master/docs/public/core-data-hlm/otto-bench.json'
    )
    expect(md).toContain('https://github.com/charnould/pierre/issues/new')

    for (const q of spec.questions) {
      expect(md).toContain(`**${q.id} —`)
    }
    for (const entry of spec.results) {
      expect(md).toContain(entry.model)
      expect(md).toContain(`${entry.score}/${entry.total}`)
    }
  })
})

describe('parseur JSONL Pi, notation et commande `otto bench`', () => {
  it('extrait texte, tours, outils, modèle résolu, tokens, coût USD et erreur fournisseur depuis Pi JSONL', () => {
    const parsed = parsePiJsonl(
      makePiJsonl({
        text: '{"value": 27}',
        model: 'claude-sonnet-5-6-20260501',
        provider: 'anthropic',
        turns: 4,
        tools: 3,
        input: 2000,
        output: 300,
        cost: 0.0155
      })
    )
    expect(parsed.text).toBe('{"value": 27}')
    expect(parsed.turns).toBe(4)
    expect(parsed.toolCalls).toBe(3)
    expect(parsed.resolvedModel).toBe('claude-sonnet-5-6-20260501')
    expect(parsed.resolvedProvider).toBe('anthropic')
    expect(parsed.totalTokens).toBe(2600)
    expect(parsed.costUsd).toBe(0.0155)
    expect(parsed.providerError).toBeUndefined()

    const errParsed = parsePiJsonl(makePiJsonl({ text: '', errorMessage: '429 rate limit' }))
    expect(errParsed.providerError).toBe('429 rate limit')
    expect(errParsed.text).toBe('')
  })

  it('compare avec tolérance numérique, rows_ordered/rows_unordered et abstentions strictes', () => {
    expect(
      compareQueryResults({ rows: [[139613.314]] }, [[139613.31]], 'scalar_number', 0.01).ok
    ).toBe(true)
    expect(
      compareQueryResults({ rows: [[139613.35]] }, [[139613.31]], 'scalar_number', 0.01).ok
    ).toBe(false)
    expect(
      compareQueryResults(
        {
          rows: [
            ['B', 2],
            ['A', 1]
          ]
        },
        [
          ['A', 1],
          ['B', 2]
        ],
        'rows_unordered',
        0
      ).ok
    ).toBe(true)
    expect(
      compareQueryResults(
        {
          rows: [
            ['B', 2],
            ['A', 1]
          ]
        },
        [
          ['A', 1],
          ['B', 2]
        ],
        'rows_ordered',
        0
      ).ok
    ).toBe(false)

    expect(parseAgentAnswer('Voici le résultat :\n```json\n{"value": 139613.31}\n```')).toEqual({
      value: 139613.31
    })
    expect(parseAgentAnswer('Impossible à calculer : {"impossible": true}')).toEqual({
      impossible: true
    })
    expect(normalizeAnswerToRows({ value: 27 }, 'scalar_number')).toEqual([[27]])
    expect(normalizeAnswerToRows({ row: [142, 11, 44] }, 'single_row')).toEqual([[142, 11, 44]])

    const q01 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q01')!
    const q02 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q02')!
    const q03 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q03')!
    const q04 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q04')!
    const q07 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q07')!
    const q13 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q13')!
    const q31 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q31')!
    const q37 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q37')!
    const q46 = BENCHMARK_SPEC.questions.find((q) => q.id === 'Q46')!

    // Notation canonique des libellés (casse, accents, apostrophes, séparateurs) + Q02 sans dépendance de collation
    expect(
      gradeAnswer(q01, {
        rows: [
          ['Agence Dijon Métropole', 'Secteur Dijon Nord', 22, 8620.2],
          ['Agence Côte & Beaune', 'Secteur Est Dijonnais', 3, 1033.6],
          ['Agence Côte & Beaune', 'Secteur Beaune Vignoble', 2, 1004.4]
        ]
      }).passed
    ).toBe(true)
    expect(
      gradeAnswer(q02, {
        rows: [
          ['À vendre', 25, 18, 12],
          ['En réhabilitation', 12, 12, 9],
          ['À démolir', 10, 8, 3],
          ['Hors exploitation', 6, 0, 0],
          ['À livrer', 6, 6, 0],
          ['Sorti du patrimoine', 4, 4, 0]
        ]
      }).passed
    ).toBe(true)
    expect(
      gradeAnswer(q03, {
        rows: [
          ['Garage', 44, 37, 1870],
          ['Parking', 38, 31, 987],
          ['Box', 30, 25, 1300],
          ['Cave', 27, 23, 407],
          ['Logement foyer', 15, 15, 2703.8],
          ['Commerce', 6, 6, 7436.75],
          ['Autre', 4, 2, 275],
          ['Logement fonction', 4, 0, 0]
        ]
      }).passed
    ).toBe(true)
    expect(
      gradeAnswer(q04, {
        rows: [
          ['PLAI', 126, 64.85, 5.76],
          ['PLUS', 202, 67.71, 6.74],
          ['PLS', 99, 65.45, 8.63],
          ['PLI', 27, 61.04, 10.99],
          ['Libre', 8, 73, 13.5]
        ]
      }).passed
    ).toBe(true)
    expect(
      gradeAnswer(q37, {
        rows: q37.expected.rows.map(([id, name, n, amt]) => [
          id,
          String(name).replaceAll('’', "'"),
          n,
          amt
        ])
      }).passed
    ).toBe(true)

    // Codes numériques (zéros en tête) et dates ISO restent stricts
    expect(gradeAnswer(q07, { row: [38, '21001042', 'A-0001'] }).passed).toBe(false)
    expect(gradeAnswer(q07, { row: [38, '021001042', 'A-0001'] }).passed).toBe(true)
    expect(
      gradeAnswer(q13, {
        rows: [
          ['BAIL-0051', 'LOT-0053', '2026/10/17', 'CURIE Marie'],
          ['BAIL-0052', 'LOT-0054', '2026-09-08', 'André Gabriel'],
          ['BAIL-0053', 'LOT-0055', '2026-09-12', 'Blanc Zoé']
        ]
      }).passed
    ).toBe(false)

    expect(gradeAnswer(q31, { row: [142, 11, 44] }).passed).toBe(true)
    expect(gradeAnswer(q31, { impossible: true }).passed).toBe(false)
    expect(gradeAnswer(q46, { impossible: true }).passed).toBe(true)
    expect(gradeAnswer(q46, { value: 45000 }).passed).toBe(false)
  })

  it('exécute `otto bench` de bout en bout (SQLite, lecture seule 0444, --thinking, --json, erreur pi absent)', async () => {
    const seenWorkspaces: Array<{
      files: string[]
      modes: number[]
      args: readonly string[]
    }> = []

    const res = await runCaptured(
      [
        'bench',
        '--format',
        'sqlite',
        '--model',
        'claude-sonnet-5-6',
        '--thinking',
        'medium',
        '--question',
        'Q46',
        '--json'
      ],
      {
        tty: true,
        env: {},
        benchDeps: {
          detectPiVersion: async () => '0.74.0',
          runPi: async ({ cwd, args }) => {
            const files = (await readdir(cwd)).toSorted()
            const modes = await Promise.all(
              files.map(async (f) => (await stat(join(cwd, f))).mode & 0o777)
            )
            seenWorkspaces.push({ files, modes, args })
            return {
              exitCode: 0,
              stdout: makePiJsonl({
                text: '{"impossible": true}',
                turns: 2,
                tools: 1,
                cost: 0.004
              }),
              stderr: '',
              timedOut: false
            }
          }
        }
      }
    )

    expect(res.code).toBe(0)
    expect(res.err).toBe('')
    expect(seenWorkspaces).toHaveLength(1)
    expect(seenWorkspaces[0]!.files).toEqual(['core-data-hlm.sqlite'])
    expect(seenWorkspaces[0]!.modes).toEqual([0o444])
    expect(seenWorkspaces[0]!.args).toContain('--thinking')
    expect(seenWorkspaces[0]!.args).toContain('medium')
    expect(seenWorkspaces[0]!.args).toContain('--no-themes')

    const report = JSON.parse(res.out) as {
      benchmark: string
      dataset_format: string
      harness: string
      score: number
      total: number
      abstention_score: number
      abstention_total: number
      cost_usd: number
      avg_tokens: number
      avg_turns: number
    }
    expect(report.benchmark).toBe('otto-bench')
    expect(report.dataset_format).toBe('core_data_hlm_sqlite')
    expect(report.harness).toBe('pi 0.74.0')
    expect(report.score).toBe(1)
    expect(report.total).toBe(1)
    expect(report.abstention_score).toBe(1)
    expect(report.abstention_total).toBe(1)
    expect(report.cost_usd).toBe(0.004)
    expect(report.avg_tokens).toBe(2000)
    expect(report.avg_turns).toBe(2)

    // Erreur claire (code 2) si `pi` est absent
    const missingPi = await runCaptured(['bench', '--model', 'claude-sonnet-5-6'], {
      benchDeps: {
        detectPiVersion: async () => {
          throw new Error('Exécutable « pi » introuvable dans le PATH.')
        }
      }
    })
    expect(missingPi.code).toBe(2)
    expect(missingPi.err).toContain('introuvable')
  })

  it('gère les cas limites de parseAgentAnswer, normalizeAnswerToRows, timeout, erreur exit et sources dossier/.zip', async () => {
    expect(
      parseAgentAnswer('Brouillon ```json\n{bad}\n``` puis ```json\n{"value": 7}\n```')
    ).toEqual({ value: 7 })
    expect(parseAgentAnswer('Résultat : [1, 2]')).toEqual([1, 2])
    expect(() => parseAgentAnswer('   ')).toThrow(/vide/)
    expect(() => parseAgentAnswer('aucun json ici')).toThrow(/Impossible/)
    expect(() => parseAgentAnswer('{invalide}')).toThrow(/Impossible/)
    expect(() => parseAgentAnswer('[invalide]')).toThrow(/Impossible/)

    expect(normalizeAnswerToRows([[42]], 'scalar_number')).toEqual([[42]])
    expect(normalizeAnswerToRows([['A', 1]], 'single_row')).toEqual([['A', 1]])
    expect(normalizeAnswerToRows({ rows: [] }, 'rows_ordered')).toEqual([])
    expect(() => normalizeAnswerToRows({ bad: 1 }, 'scalar_number')).toThrow(/clé attendue/)

    // Timeout + exit != 0 + provider error via runCli
    const dir = await mkdtemp(join(tmpdir(), 'otto-bench-cases-'))
    try {
      const zipPath = join(dir, 'src.zip')
      await writeCoreData(zipPath, generateCoreData(REF_DATE))

      const timedOut = await runCaptured(
        ['bench', zipPath, '--model', 'test-model', '--question', 'Q46', '--json'],
        {
          benchDeps: {
            detectPiVersion: async () => '0.74.0',
            runPi: async () => ({
              exitCode: 137,
              stdout: '',
              stderr: '',
              timedOut: true
            })
          }
        }
      )
      expect(timedOut.code).toBe(0)
      const timedJson = JSON.parse(timedOut.out) as {
        score: number
        failed: Array<{ reason: string }>
      }
      expect(timedJson.score).toBe(0)
      expect(timedJson.failed[0]?.reason).toContain('Délai dépassé')

      const errExit = await runCaptured(
        ['bench', '--model', 'test-model', '--question', 'Q46', '--json'],
        {
          benchDeps: {
            detectPiVersion: async () => '0.74.0',
            runPi: async () => ({
              exitCode: 1,
              stdout: '',
              stderr: 'crash',
              timedOut: false
            })
          }
        }
      )
      expect(errExit.code).toBe(0)
      const errJson = JSON.parse(errExit.out) as {
        failed: Array<{ reason: string }>
      }
      expect(errJson.failed[0]?.reason).toContain('pi exit 1')

      // Dossier imbriqué cloné en lecture seule 0444 avec son arborescence
      const projDir = join(dir, 'projection')
      await mkdir(join(projDir, 'tables'), { recursive: true })
      await Bun.write(join(projDir, 'tables', 'patrimoine.parquet'), 'PAR1')
      let nestedMode = 0
      const nestedRun = await runCaptured(
        ['bench', projDir, '--model', 'test-model', '--question', 'Q46', '--json'],
        {
          benchDeps: {
            detectPiVersion: async () => '0.74.0',
            runPi: async ({ cwd }) => {
              nestedMode = (await stat(join(cwd, 'tables', 'patrimoine.parquet'))).mode & 0o777
              return {
                exitCode: 0,
                stdout: makePiJsonl({ text: '{"impossible": true}' }),
                stderr: '',
                timedOut: false
              }
            }
          }
        }
      )
      expect(nestedRun.code).toBe(0)
      expect(nestedMode).toBe(0o444)
      expect(JSON.parse(nestedRun.out)).toMatchObject({
        dataset_format: 'custom_dir',
        score: 1
      })

      // Fichier autonome (.parquet) accepté directement
      const singleFile = join(dir, 'hco.parquet')
      await Bun.write(singleFile, 'PAR1')
      let fileMode = 0
      const fileRun = await runCaptured(
        ['bench', singleFile, '--model', 'test-model', '--question', 'Q46', '--json'],
        {
          benchDeps: {
            detectPiVersion: async () => '0.74.0',
            runPi: async ({ cwd }) => {
              fileMode = (await stat(join(cwd, 'hco.parquet'))).mode & 0o777
              return {
                exitCode: 0,
                stdout: makePiJsonl({ text: '{"impossible": true}' }),
                stderr: '',
                timedOut: false
              }
            }
          }
        }
      )
      expect(fileRun.code).toBe(0)
      expect(fileMode).toBe(0o444)
      expect(JSON.parse(fileRun.out)).toMatchObject({
        dataset_format: 'custom_parquet',
        score: 1
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
