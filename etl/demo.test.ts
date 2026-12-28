import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import {
  CLASSE_DPE,
  CONTEXTE_INTERVENTION,
  CORE_DATA_CONTRACT,
  CORE_DATA_SPEC_VERSION,
  DECISION_CALEOL,
  NATURE_DU_LOT,
  RECOMMENDED_ECRITURE_SIGNS,
  STATUT_PATRIMONIAL
} from '../shared/core-data'
import { csvField, parseCsvText, type Row, toCsv } from '../shared/csv'
import { auditBundle } from './audit'
import { BENCHMARK_SPEC } from './bench'
import { addDays, debutForOffset, diffDays, nearestAnniversaryOffset } from './dates'
import { generateCoreData, serializeCoreData, toZipBytes } from './demo'
import { readZip } from './zip'

const TODAY = BENCHMARK_SPEC.dataset.reference_date
const PUBLISHED_DEMO_ZIPS = [
  join(import.meta.dir, '../docs/public/core-data-hlm/core-data-hlm.zip')
] as const
const data = generateCoreData(TODAY)

const lotById = new Map(data.patrimoine.map((row) => [row['id_lot'] ?? '', row]))
const bailById = new Map(data.baux.map((row) => [row['id_bail'] ?? '', row]))

function cents(value: string): number {
  if (!value) return 0
  const negative = value.startsWith('-')
  const [whole, fraction = '0'] = value.replace('-', '').split('.')
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
  return negative ? -amount : amount
}

const exigibleByBail = new Map<string, number>()
const accountingByBail = new Map<string, number>()
for (const row of data.ecritures_locataires) {
  const id = row['id_bail'] ?? ''
  const value = cents(row['variation_dette_ttc_en_euros'] ?? '')
  accountingByBail.set(id, (accountingByBail.get(id) ?? 0) + value)
  if ((row['exigible_le'] ?? '') <= TODAY) {
    exigibleByBail.set(id, (exigibleByBail.get(id) ?? 0) + value)
  }
}

function exigible(bail: string): number {
  return exigibleByBail.get(bail) ?? 0
}
function accounting(bail: string): number {
  return accountingByBail.get(bail) ?? 0
}

function rentCents(idLot: string): number {
  const row = lotById.get(idLot)!
  return (
    cents(row['loyer_mensuel_hors_charges_en_euros'] ?? '') +
    cents(row['charges_mensuelles_en_euros'] ?? '')
  )
}

describe('conformité Core Data HLM v1.0 et archive (demo)', () => {
  it('passe audit en mode strict avec 0 ERROR et 0 WARNING sur plusieurs dates clés', async () => {
    for (const date of [TODAY, '2026-01-01', '2026-03-29', '2026-10-25', '2028-02-29']) {
      const sample = date === TODAY ? data : generateCoreData(date)
      const report = await auditBundle(serializeCoreData(sample), {
        strict: true
      })
      expect(report.issues).toEqual([])
      expect(report.valid).toBe(true)
      expect(report.specVersion).toBe(CORE_DATA_SPEC_VERSION)
      expect(report.summary).toEqual({
        errors: 0,
        warnings: 0,
        errorRules: 0,
        warningRules: 0
      })
      expect(report.metrics.communes).toBe(13)
    }
  })

  it('calcule les dates civiles et les anniversaires, y compris le 29 février', () => {
    expect(addDays('2026-12-02', 38)).toBe('2027-01-09')
    expect(addDays('2026-12-02', -35)).toBe('2026-10-28')
    for (const delta of [38, 25, 15, 12, 10, 5, 0, -3, -10, -22, -35]) {
      expect(nearestAnniversaryOffset(debutForOffset(TODAY, delta), TODAY)).toBe(delta)
    }
    expect(nearestAnniversaryOffset('2024-02-29', '2027-02-20')).toBe(
      diffDays('2027-02-28', '2027-02-20')
    )
    expect(nearestAnniversaryOffset('2024-02-29', TODAY)).toBeNull()
  })

  it('produit toujours le même jeu pour une même date', () => {
    expect(generateCoreData(TODAY)).toEqual(data)
  })

  it('écrit un zip de 7 CSV RFC 4180 + core.meta.json (UTF-8 sans BOM, LF) avec les 13 communes filtrées et triées', async () => {
    expect(csvField('a,b "c"\nd')).toBe('"a,b ""c""\nd"')
    const sampleCsv = toCsv(['id', 'nom'], [{ id: '004128', nom: 'a,b "c"\nd' }])
    expect(sampleCsv.charCodeAt(0)).not.toBe(0xfeff)
    expect((await parseCsvText(sampleCsv)).rows).toEqual([{ id: '004128', nom: 'a,b "c"\nd' }])

    const zip = readZip(toZipBytes(data))
    const names = zip.entries
      .filter((entry) => !entry.dir)
      .map((entry) => entry.name)
      .toSorted()
    expect(names).toEqual([
      'core.baux.csv',
      'core.candidatures.csv',
      'core.communes.csv',
      'core.ecritures_locataires.csv',
      'core.meta.json',
      'core.patrimoine.csv',
      'core.prestations_travaux.csv',
      'core.reclamations.csv'
    ])

    const metaText = zip.get('core.meta.json')?.text() ?? ''
    expect(metaText.charCodeAt(0)).not.toBe(0xfeff)
    expect(metaText).not.toContain('\r')
    expect(JSON.parse(metaText)).toEqual(data.meta)

    for (const [name, rows] of [
      ['core.communes.csv', data.communes],
      ['core.patrimoine.csv', data.patrimoine],
      ['core.baux.csv', data.baux],
      ['core.ecritures_locataires.csv', data.ecritures_locataires],
      ['core.reclamations.csv', data.reclamations],
      ['core.candidatures.csv', data.candidatures],
      ['core.prestations_travaux.csv', data.prestations_travaux]
    ] as Array<[string, Row[]]>) {
      const text = zip.get(name)?.text() ?? ''
      expect(text.charCodeAt(0)).not.toBe(0xfeff)
      expect(text).not.toContain('\r')
      const parsed = await parseCsvText(text)
      expect(parsed.hasBom).toBe(false)
      expect(parsed.rows).toEqual(rows)
    }

    expect(data.communes).toHaveLength(13)
    expect(data.communes.map((c) => c['code_commune_insee'])).toEqual([
      '21003',
      '21038',
      '21054',
      '21166',
      '21171',
      '21231',
      '21278',
      '21355',
      '21390',
      '21515',
      '21540',
      '21617',
      '71073'
    ])
    expect(data.communes.some((c) => c['est_zone_tendue'] === 'true')).toBe(true)
    expect(data.communes.some((c) => c['est_frr_zrr'] === 'true')).toBe(true)
    expect(new Set(data.communes.map((c) => c['code_departement']))).toEqual(new Set(['21', '71']))
    expect(new Set(data.communes.map((c) => c['zonage_abc']))).toEqual(new Set(['B1', 'B2', 'C']))
    expect(new Set(data.communes.map((c) => c['zonage_123']))).toEqual(new Set(['2', '3']))
    expect(new Set(data.communes.map((c) => c['nom_epci'])).size).toBe(3)

    const housings = data.patrimoine.filter((r) => r['nature_du_lot'] === 'logement')
    expect(housings.length).toBeGreaterThanOrEqual(480)
    expect(housings.length).toBeLessThanOrEqual(550)
    expect(data.patrimoine.length).toBeGreaterThanOrEqual(620)
    expect(data.reclamations.length).toBeGreaterThanOrEqual(220)
    expect(data.candidatures.length).toBeGreaterThanOrEqual(130)
    expect(data.prestations_travaux.length).toBeGreaterThanOrEqual(300)
    expect(
      new Set(data.prestations_travaux.map((r) => r['id_commande'])).size
    ).toBeGreaterThanOrEqual(180)
  })

  it('expose exactement les 124 colonnes normatives en ordre logique + 1 colonne extra_ pédagogique, zéro legacy', () => {
    const byTable: Record<string, Row[]> = {
      communes: data.communes,
      patrimoine: data.patrimoine,
      baux: data.baux,
      ecritures_locataires: data.ecritures_locataires,
      reclamations: data.reclamations,
      candidatures: data.candidatures,
      prestations_travaux: data.prestations_travaux
    }

    let normativeCount = 0
    for (const table of CORE_DATA_CONTRACT) {
      const header = Object.keys(byTable[table.table]![0] ?? {})
      const expectedNormative = table.columns.map((c) => c.name)
      normativeCount += expectedNormative.length
      expect(header.slice(0, expectedNormative.length)).toEqual(expectedNormative)
      const extras = header.slice(expectedNormative.length)
      for (const extra of extras) expect(extra).toMatch(/^extra_[a-z][a-z0-9_]*$/u)
    }
    expect(normativeCount).toBe(124)

    expect(Object.keys(data.patrimoine[0] ?? {}).slice(-1)).toEqual(['extra_reference_porte'])
    expect(Object.keys(data.meta)).toEqual([
      'version_standard',
      'fuseau_horaire_iana',
      'extractions'
    ])
    expect(Object.keys(data.meta.extractions)).toHaveLength(7)

    for (const rows of [
      data.communes,
      data.patrimoine,
      data.baux,
      data.ecritures_locataires,
      data.reclamations,
      data.candidatures,
      data.prestations_travaux
    ]) {
      const header = Object.keys(rows[0] ?? {})
      for (const legacy of [
        'code_postal',
        'nom_organisme',
        'id_organisme',
        'organisme',
        'date_extraction',
        'spec_version',
        'fuseau_horaire',
        'nom_titulaire',
        'nom_candidat',
        'id_locataire',
        'id_site',
        'site',
        'id_batiment',
        'nom_batiment',
        'id_entree',
        'entite_geree',
        'entite',
        'direction',
        'agence',
        'secteur',
        'extra_est_pmr',
        'extra_est_avec_ascenseur'
      ]) {
        expect(header).not.toContain(legacy)
      }
    }
  })
})

describe('couverture exhaustive des 5 énumérations, 124 colonnes et invariants métier HLM', () => {
  it('couvre les 5 énumérations, les 124 colonnes normatives, les 17 catégories recommandées et les hiérarchies', () => {
    function valuesOf(rows: Row[], col: string) {
      return new Set(rows.map((r) => r[col] ?? '').filter(Boolean))
    }

    for (const v of NATURE_DU_LOT) {
      expect(valuesOf(data.patrimoine, 'nature_du_lot').has(v)).toBe(true)
    }
    for (const v of STATUT_PATRIMONIAL) {
      expect(valuesOf(data.patrimoine, 'statut_patrimonial').has(v)).toBe(true)
    }
    for (const v of CLASSE_DPE) expect(valuesOf(data.patrimoine, 'classe_dpe').has(v)).toBe(true)
    for (const v of DECISION_CALEOL) {
      expect(valuesOf(data.candidatures, 'decision_caleol').has(v)).toBe(true)
    }
    for (const v of CONTEXTE_INTERVENTION) {
      expect(valuesOf(data.prestations_travaux, 'contexte_intervention').has(v)).toBe(true)
    }

    const byTable: Record<string, Row[]> = {
      communes: data.communes,
      patrimoine: data.patrimoine,
      baux: data.baux,
      ecritures_locataires: data.ecritures_locataires,
      reclamations: data.reclamations,
      candidatures: data.candidatures,
      prestations_travaux: data.prestations_travaux
    }
    for (const table of CORE_DATA_CONTRACT) {
      const rows = byTable[table.table]!
      for (const col of table.columns) {
        expect(rows.some((row) => (row[col.name] ?? '') !== '')).toBe(true)
      }
    }

    // Couverture réaliste prestations_travaux : unités, comptes, TVA mixte, charge récupérable, multi-lots, remise négative
    expect(valuesOf(data.prestations_travaux, 'unite')).toEqual(
      new Set(['m2', 'ml', 'u', 'forfait', 'h'])
    )
    expect(valuesOf(data.prestations_travaux, 'taux_tva_en_pourcent')).toEqual(
      new Set(['5.5', '10', '20'])
    )
    expect(valuesOf(data.prestations_travaux, 'est_charge_recuperable')).toEqual(
      new Set(['true', 'false'])
    )
    expect(valuesOf(data.prestations_travaux, 'compte_comptable')).toEqual(
      new Set(['61522', '615228', '6063', '611', '2132'])
    )
    expect(
      data.prestations_travaux.some(
        (r) =>
          cents(r['montant_engage_ht_en_euros'] ?? '') < 0 &&
          cents(r['montant_facture_ht_en_euros'] ?? '') < 0 &&
          (r['facturation_soldee_le'] ?? '') !== ''
      )
    ).toBe(true)
    const lotsByCommande = new Map<string, Set<string>>()
    for (const r of data.prestations_travaux) {
      const cmd = r['id_commande'] ?? ''
      const lot = r['id_lot'] ?? ''
      if (!cmd || !lot) continue
      let set = lotsByCommande.get(cmd)
      if (!set) {
        set = new Set()
        lotsByCommande.set(cmd, set)
      }
      set.add(lot)
    }
    expect([...lotsByCommande.values()].some((set) => set.size >= 2)).toBe(true)

    const ecritureCategories = valuesOf(data.ecritures_locataires, 'categorie_ecriture')
    for (const category of Object.keys(RECOMMENDED_ECRITURE_SIGNS)) {
      expect(ecritureCategories.has(category)).toBe(true)
    }
    expect(ecritureCategories.has('solde_initial')).toBe(true)
    expect(data.ecritures_locataires.some((r) => r['categorie_ecriture'] === '')).toBe(true)

    expect(
      data.patrimoine.every(
        (r) =>
          (r['extra_reference_porte'] ?? '') !== '' && r['extra_reference_porte'] !== r['entree']
      )
    ).toBe(true)
    const serviceRoots = new Set(
      data.reclamations
        .map((r) => (r['service_en_charge_hierarchie'] ?? '').split(' > ')[0])
        .filter(Boolean)
    )
    expect(serviceRoots.size).toBeGreaterThan(1)

    expect(data.baux.some((r) => (r['noms_titulaires'] ?? '').includes('\n'))).toBe(true)
    expect(data.candidatures.some((r) => (r['noms_candidats'] ?? '').includes('\n'))).toBe(true)
    expect(valuesOf(data.ecritures_locataires, 'compte_comptable')).toEqual(
      new Set(['411', '4116', '416', '4191'])
    )
  })

  it('scelle les archives core-data-hlm.zip publiées (docs/src et docs/site) contre generateCoreData et audit --strict', async () => {
    const expectedFiles = serializeCoreData(data)
    const expectedNames = [...expectedFiles.keys()].toSorted()

    for (const zipPath of PUBLISHED_DEMO_ZIPS) {
      const report = await auditBundle(zipPath, { strict: true })
      expect(report.issues).toEqual([])
      expect(report.valid).toBe(true)
      expect(report.specVersion).toBe(CORE_DATA_SPEC_VERSION)
      expect(report.summary).toEqual({
        errors: 0,
        warnings: 0,
        errorRules: 0,
        warningRules: 0
      })

      const zip = readZip(new Uint8Array(await Bun.file(zipPath).arrayBuffer()))
      const actualNames = zip.entries
        .filter((entry) => !entry.dir)
        .map((entry) => entry.name)
        .toSorted()
      expect(actualNames).toEqual(expectedNames)
      for (const name of expectedNames) {
        expect(zip.get(name)?.text()).toBe(expectedFiles.get(name))
      }
    }
  })

  it('garantit la cohérence bâtiment, DPE/année, gradient de loyers et zéros en tête', () => {
    const oldHousings = data.patrimoine.filter(
      (r) =>
        r['nature_du_lot'] === 'logement' &&
        r['classe_dpe'] !== '' &&
        Number(r['annee_construction']) < 1960
    )
    const newHousings = data.patrimoine.filter(
      (r) =>
        r['nature_du_lot'] === 'logement' &&
        r['classe_dpe'] !== '' &&
        Number(r['annee_construction']) >= 2016
    )
    expect(oldHousings.length).toBeGreaterThan(20)
    expect(newHousings.length).toBeGreaterThan(20)
    for (const r of oldHousings) expect(['e', 'f', 'g']).toContain(r['classe_dpe'] ?? '')
    for (const r of newHousings) expect(['a', 'b']).toContain(r['classe_dpe'] ?? '')

    function avgPerSqm(funding: string): number {
      const subset = data.patrimoine.filter(
        (r) => r['mode_financement'] === funding && r['loyer_mensuel_hors_charges_en_euros'] !== ''
      )
      expect(subset.length).toBeGreaterThan(0)
      const total = subset.reduce(
        (sum, r) =>
          sum + cents(r['loyer_mensuel_hors_charges_en_euros'] ?? '') / Number(r['surface_en_m2']),
        0
      )
      return total / subset.length
    }
    expect(avgPerSqm('plai')).toBeLessThan(avgPerSqm('plus'))
    expect(avgPerSqm('plus')).toBeLessThan(avgPerSqm('pls'))
    expect(avgPerSqm('pls')).toBeLessThan(avgPerSqm('pli'))
    expect(avgPerSqm('pli')).toBeLessThan(avgPerSqm('libre'))

    expect(data.patrimoine.some((r) => (r['id_rpls'] ?? '').startsWith('0'))).toBe(true)
    expect(data.candidatures.some((r) => (r['numero_demande_sne'] ?? '').startsWith('0'))).toBe(
      true
    )
    expect(data.prestations_travaux.some((r) => (r['id_prestataire'] ?? '').startsWith('0'))).toBe(
      true
    )
  })

  it('couvre vacance, préavis, OSDT, multi-lots, impayés réalistes, travaux et vitrines Frise', () => {
    const occupiedHousings = data.patrimoine.filter(
      (p) => p['nature_du_lot'] === 'logement' && p['id_bail_occupant'] !== ''
    )
    const debtors = occupiedHousings.filter((p) => exigible(p['id_bail_occupant'] ?? '') > 0)
    const rate = debtors.length / occupiedHousings.length
    expect(rate).toBeGreaterThanOrEqual(0.15)
    expect(rate).toBeLessThanOrEqual(0.35)

    expect(
      occupiedHousings.some(
        (p) =>
          exigible(p['id_bail_occupant'] ?? '') === 0 && accounting(p['id_bail_occupant'] ?? '') > 0
      )
    ).toBe(true)
    expect(occupiedHousings.some((p) => exigible(p['id_bail_occupant'] ?? '') < 0)).toBe(true)

    const ratios = debtors.map(
      (p) => exigible(p['id_bail_occupant'] ?? '') / rentCents(p['id_lot'] ?? '')
    )
    expect(ratios.some((r) => r > 0 && r < 1)).toBe(true)
    expect(ratios.some((r) => r >= 1 && r < 2)).toBe(true)
    expect(ratios.some((r) => r >= 2 && r <= 4)).toBe(true)
    expect(ratios.some((r) => r > 4)).toBe(true)

    const becquerelLeases = data.baux.filter((b) => b['noms_titulaires'] === 'BECQUEREL Henri')
    expect(becquerelLeases.length).toBe(3)
    const curie = data.baux.find((b) => b['noms_titulaires'] === 'CURIE Marie')
    expect(curie).toBeDefined()
    expect(bailById.has(curie!['id_bail']!)).toBe(true)

    // Calibration démo Pierre Habitat : coordonnées unifiées & échéances MRH
    for (const row of data.baux) {
      if (row['emails_titulaires']) {
        expect(row['emails_titulaires']).toBe('charnould@pierre-ia.org')
      }
      if (row['telephones_titulaires'] && /\+33[67]/.test(row['telephones_titulaires'])) {
        expect(row['telephones_titulaires']).toBe('+33621804969')
      }
    }
    const activeWindowCutoff = addDays(TODAY, 40)
    const activeInsuranceLeases = occupiedHousings.filter((p) => {
      const b = bailById.get(p['id_bail_occupant'] ?? '')
      if (!b || b['liberation_physique_le'] !== '') return false
      const due = b['echeance_assurance_habitation_le'] ?? ''
      return due === '' || due <= activeWindowCutoff
    })
    expect(activeInsuranceLeases.length).toBe(80)
  })
})
