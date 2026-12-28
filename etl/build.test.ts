import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseCsvText } from '../shared/csv'
import { auditBundle } from './audit'
import { buildBundle } from './build'
import { readZip, writeZip } from './zip'

// Encode une chaîne en Windows-1252 (octets ISO-8859-1 + € = 0x80) pour tester le repli d’encodage.
function encodeWin1252(text: string): Uint8Array {
  const bytes: number[] = []
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code === 0x20ac) bytes.push(0x80)
    else if (code <= 0xff) bytes.push(code)
    else bytes.push(0x3f)
  }
  return new Uint8Array(bytes)
}

describe('moteur ETL build (build.ts)', () => {
  it('nettoie un export ERP sale (Win-1252, BOM, ;, CRLF, DD/MM/YYYY, décimaux FR, contacts, anciens COG) et publie vers .zip, dossier et .sqlite avec 0 ERROR', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-build-'))
    try {
      const srcDir = join(dir, 'erp-brut')
      await Bun.write(
        join(srcDir, 'PATRIMOINE.CSV'),
        encodeWin1252(
          [
            'ID_LOT;ID_BAIL_OCCUPANT;STATUT_PATRIMONIAL;NATURE_DU_LOT;ADRESSE_VOIE;CODE_COMMUNE_INSEE;BATIMENT;NOMBRE_DE_PIECES;SURFACE_EN_M2;CLASSE_DPE;EST_EN_QPV;LOYER_MENSUEL_HORS_CHARGES_EN_EUROS;CHARGES_MENSUELLES_EN_EUROS',
            ' LOT-1 ; BAIL-1 ;en_exploitation;logement; 12 rue de l\xE9glise ;1053;BAT-1;03; 65,50 ;C;Oui; 450,50 € ; 80.5000 ',
            'LOT-2;;en_exploitation;logement; #N/A ;01003;BAT-2;2;45;b;NON;-0.00;0',
            'LOT-3;;en_exploitation;logement;3 rue Corse;2a004;BAT-3;4;82;d;Vrai;1 200,00€;120,00'
          ].join('\r\n') + '\r\n'
        )
      )

      const bauxCsv =
        '\uFEFF' +
        [
          'id_bail;id_client;id_lot_principal;type_titulaire;noms_titulaires;emails_titulaires;telephones_titulaires;signature_bail_le;debut_bail_le;conge_recu_le;fin_juridique_bail_le;liberation_physique_le;motif_fin_bail',
          'BAIL-1;CLI-1;LOT-1;personne_physique;" DUPONT Jean \n DUPONT Jean \n N/A ";" Jean.Dupont@Exemple.FR \n pas-un-email \n jean.dupont@exemple.fr ";" 06 12 34 56 78 \n 612345678 \n 06.92.12.34.56 \n 0041 79 123 45 67 \n 0000000000 \n numero_faux ";15/12/2023;01/01/2024;null;NULL;aucun;-'
        ].join('\r\n') +
        '\r\n'
      await Bun.write(join(srcDir, 'core.baux.csv'), bauxCsv)

      const recCsv =
        [
          'id_reclamation;date_heure_creation;date_heure_cloture;service_en_charge_hierarchie;message_initial;id_client_declarant;id_bail;id_lot;batiment',
          'REC-1;10/11/2026 09:30:00;; Direction >  > Secteur Nord ;Bonjour, fuite sous évier.;CLI-1;BAIL-1;LOT-1;BAT-1'
        ].join('\n') + '\n'
      await Bun.write(join(srcDir, 'Reclamations.csv'), recCsv)

      // 1. Sortie dossier CSV
      const outDir = join(dir, 'out-dir')
      const resDir = await buildBundle(srcDir, outDir)
      expect(resDir.published).toBe(true)
      expect(resDir.format).toBe('dir')
      expect(resDir.report.valid).toBe(true)
      expect(resDir.report.summary.errors).toBe(0)
      expect(resDir.stats.encodingConverted).toBe(1)
      expect(resDir.stats.bomStripped).toBe(1)
      expect(resDir.stats.semicolonConverted).toBe(3)
      expect(resDir.stats.cogMigrated).toBe(1) // 01003 → 01165
      expect(resDir.stats.inseeNormalized).toBe(2) // 1053 → 01053, 2a004 → 2A004
      expect(resDir.stats.emailsPurged).toBe(1)
      expect(resDir.stats.phonesPurged).toBe(2)
      expect(resDir.stats.columnsReordered).toBe(1)
      expect(resDir.stats.communesGenerated).toBe(3)

      const patParsed = await parseCsvText(
        await Bun.file(join(outDir, 'core.patrimoine.csv')).text()
      )
      expect(patParsed.header).toEqual([
        'id_lot',
        'id_bail_occupant',
        'statut_patrimonial',
        'nature_du_lot',
        'batiment',
        'adresse_voie',
        'code_commune_insee',
        'nombre_de_pieces',
        'surface_en_m2',
        'classe_dpe',
        'est_en_qpv',
        'loyer_mensuel_hors_charges_en_euros',
        'charges_mensuelles_en_euros'
      ])
      expect(patParsed.rows[0]?.['code_commune_insee']).toBe('01053')
      expect(patParsed.rows[0]?.['surface_en_m2']).toBe('65.50')
      expect(patParsed.rows[0]?.['loyer_mensuel_hors_charges_en_euros']).toBe('450.50')
      expect(patParsed.rows[0]?.['charges_mensuelles_en_euros']).toBe('80.50')
      expect(patParsed.rows[0]?.['est_en_qpv']).toBe('true')
      expect(patParsed.rows[0]?.['classe_dpe']).toBe('c')
      expect(patParsed.rows[1]?.['adresse_voie']).toBe('')
      expect(patParsed.rows[1]?.['code_commune_insee']).toBe('01165')
      expect(patParsed.rows[1]?.['loyer_mensuel_hors_charges_en_euros']).toBe('0')
      expect(patParsed.rows[2]?.['code_commune_insee']).toBe('2A004')
      expect(patParsed.rows[2]?.['loyer_mensuel_hors_charges_en_euros']).toBe('1200.00')

      const bauxParsed = await parseCsvText(await Bun.file(join(outDir, 'core.baux.csv')).text())
      expect(bauxParsed.rows[0]?.['noms_titulaires']).toBe('DUPONT Jean')
      expect(bauxParsed.rows[0]?.['emails_titulaires']).toBe('jean.dupont@exemple.fr')
      expect(bauxParsed.rows[0]?.['telephones_titulaires']).toBe(
        '+33612345678\n+262692123456\n+41791234567'
      )
      expect(bauxParsed.rows[0]?.['signature_bail_le']).toBe('2023-12-15')
      expect(bauxParsed.rows[0]?.['debut_bail_le']).toBe('2024-01-01')
      expect(bauxParsed.rows[0]?.['conge_recu_le']).toBe('')

      const recParsed = await parseCsvText(
        await Bun.file(join(outDir, 'core.reclamations.csv')).text()
      )
      expect(recParsed.rows[0]?.['date_heure_creation']).toBe('2026-11-10T09:30:00')
      expect(recParsed.rows[0]?.['service_en_charge_hierarchie']).toBe('direction > secteur_nord')

      const communesParsed = await parseCsvText(
        await Bun.file(join(outDir, 'core.communes.csv')).text()
      )
      expect(communesParsed.rows.map((r) => r['code_commune_insee'])).toEqual([
        '01053',
        '01165',
        '2A004'
      ])

      const metaParsed = JSON.parse(await Bun.file(join(outDir, 'core.meta.json')).text()) as {
        version_standard: string
        fuseau_horaire_iana: string
        extractions: Record<string, string>
      }
      expect(Object.keys(metaParsed.extractions)).toEqual([
        'core.patrimoine.csv',
        'core.baux.csv',
        'core.communes.csv',
        'core.reclamations.csv'
      ])
      expect(metaParsed.fuseau_horaire_iana).toBe('Europe/Paris')
      expect(metaParsed.version_standard).toBe('1.0')
      expect(metaParsed.extractions['core.patrimoine.csv']).toBe(
        metaParsed.extractions['core.communes.csv']
      )

      // 2. Sortie .sqlite + audit symétrique
      const outSqlite = join(dir, 'out.sqlite')
      const resSqlite = await buildBundle(srcDir, outSqlite)
      expect(resSqlite.published).toBe(true)
      expect(resSqlite.format).toBe('sqlite')
      const sqliteAudit = await auditBundle(outSqlite, { strict: true })
      expect(sqliteAudit.valid).toBe(true)
      expect(sqliteAudit.metrics.lots).toBe(3)
      expect(sqliteAudit.metrics.communes).toBe(3)
      expect(sqliteAudit.metrics.modules).toEqual(['reclamations'])

      // 3. Sortie .zip avec --no-pii
      const outZip = join(dir, 'out-no-pii.zip')
      const resNoPii = await buildBundle(srcDir, outZip, { noPii: true })
      expect(resNoPii.published).toBe(true)
      expect(resNoPii.noPii).toBe(true)
      expect(resNoPii.stats.piiCleared).toBeGreaterThan(0)
      expect(resNoPii.report.noPii).toBe(true)
      expect(resNoPii.report.pii.cells).toBe(0)
      const noPiiAudit = await auditBundle(outZip, {
        strict: true,
        noPii: true
      })
      expect(noPiiAudit.valid).toBe(true)
      expect(noPiiAudit.pii.cells).toBe(0)
      const zip = readZip(new Uint8Array(await Bun.file(outZip).arrayBuffer()))
      const anonBaux = await parseCsvText(zip.get('core.baux.csv')!.text())
      expect(anonBaux.rows[0]?.['noms_titulaires']).toBe('')
      expect(anonBaux.rows[0]?.['emails_titulaires']).toBe('')
      expect(anonBaux.rows[0]?.['telephones_titulaires']).toBe('')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('déduit le fuseau horaire DROM/COM depuis le département majoritaire, préserve core.meta.json et applique --date', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-drom-'))
    try {
      const srcZip = join(dir, 'reunion-brut.zip')
      const zipBytes = writeZip([
        {
          name: 'export_974/patrimoine.csv',
          data:
            [
              'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,adresse_voie,code_commune_insee,batiment,nombre_de_pieces,surface_en_m2,loyer_mensuel_hors_charges_en_euros,charges_mensuelles_en_euros',
              'LOT-1,BAIL-1,en_exploitation,logement,1 rue Saint-Denis,97411,BAT-1,3,65,500,50'
            ].join('\n') + '\n'
        },
        {
          name: 'export_974/baux.csv',
          data:
            [
              'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,telephones_titulaires,debut_bail_le,conge_recu_le,fin_juridique_bail_le,liberation_physique_le,motif_fin_bail',
              'BAIL-1,CLI-1,LOT-1,personne_physique,PAYET Marc,0262123456,2024-01-01,,,,'
            ].join('\n') + '\n'
        }
      ])
      await Bun.write(srcZip, zipBytes)

      const outDir = join(dir, 'out-974')
      const res = await buildBundle(srcZip, outDir)
      expect(res.published).toBe(true)
      const meta = JSON.parse(await Bun.file(join(outDir, 'core.meta.json')).text()) as {
        fuseau_horaire_iana: string
        extractions: Record<string, string>
      }
      expect(meta.fuseau_horaire_iana).toBe('Indian/Reunion')
      const baux = await parseCsvText(await Bun.file(join(outDir, 'core.baux.csv')).text())
      expect(baux.rows[0]?.['telephones_titulaires']).toBe('+262262123456')

      // COM : Nouvelle-Calédonie (98818 → Pacific/Noumea)
      const srcNc = join(dir, 'nc-brut')
      await Bun.write(
        join(srcNc, 'core.patrimoine.csv'),
        [
          'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,adresse_voie,code_commune_insee,batiment,nombre_de_pieces,surface_en_m2,loyer_mensuel_hors_charges_en_euros,charges_mensuelles_en_euros',
          'LOT-1,BAIL-1,en_exploitation,logement,1 rue de Nouméa,98818,BAT-1,3,65,500,50'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcNc, 'core.baux.csv'),
        [
          'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,debut_bail_le,conge_recu_le,fin_juridique_bail_le,liberation_physique_le,motif_fin_bail',
          'BAIL-1,CLI-1,LOT-1,personne_physique,DUPONT Jean,2024-01-01,,,,'
        ].join('\n') + '\n'
      )
      const outNc = join(dir, 'out-nc')
      const resNc = await buildBundle(srcNc, outNc)
      expect(resNc.published).toBe(true)
      const metaNc = JSON.parse(await Bun.file(join(outNc, 'core.meta.json')).text()) as {
        fuseau_horaire_iana: string
      }
      expect(metaNc.fuseau_horaire_iana).toBe('Pacific/Noumea')

      // Préservation de core.meta.json si présent en entrée
      const srcPreserved = join(dir, 'preserved')
      await Bun.write(
        join(srcPreserved, 'core.meta.json'),
        JSON.stringify(
          {
            version_standard: '1.0',
            fuseau_horaire_iana: 'Europe/Paris',
            extractions: {
              'core.patrimoine.csv': '2026-11-15T05:00:00',
              'core.baux.csv': '2026-11-15T05:00:00'
            }
          },
          null,
          2
        ) + '\n'
      )
      await Bun.write(
        join(srcPreserved, 'core.patrimoine.csv'),
        [
          'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,adresse_voie,code_commune_insee,batiment,nombre_de_pieces,surface_en_m2,loyer_mensuel_hors_charges_en_euros,charges_mensuelles_en_euros',
          'LOT-1,BAIL-1,en_exploitation,logement,1 rue A,21231,BAT-1,3,65,450,80'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcPreserved, 'core.baux.csv'),
        [
          'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,debut_bail_le,conge_recu_le,fin_juridique_bail_le,liberation_physique_le,motif_fin_bail',
          'BAIL-1,CLI-1,LOT-1,personne_physique,DUPONT Jean,2024-01-01,,,,'
        ].join('\n') + '\n'
      )

      const outPreserved = join(dir, 'out-preserved')
      const resPreserved = await buildBundle(srcPreserved, outPreserved)
      expect(resPreserved.published).toBe(true)
      const metaPreserved = JSON.parse(
        await Bun.file(join(outPreserved, 'core.meta.json')).text()
      ) as { extractions: Record<string, string> }
      expect(metaPreserved.extractions['core.patrimoine.csv']).toBe('2026-11-15T05:00:00')
      expect(metaPreserved.extractions['core.communes.csv']).toBe('2026-11-15T05:00:00')

      // Surcharge explicite par --date (prioritaire sur core.meta.json et mtime)
      const outForcedDate = join(dir, 'out-forced-date')
      const resForced = await buildBundle(srcPreserved, outForcedDate, {
        date: '2025-12-31T23:59:59'
      })
      expect(resForced.published).toBe(true)
      const metaForced = JSON.parse(
        await Bun.file(join(outForcedDate, 'core.meta.json')).text()
      ) as { extractions: Record<string, string> }
      expect(metaForced.extractions).toEqual({
        'core.patrimoine.csv': '2025-12-31T23:59:59',
        'core.baux.csv': '2025-12-31T23:59:59',
        'core.communes.csv': '2025-12-31T23:59:59'
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('gatekeeper atomique : bloque la publication si une ERROR subsiste après transformation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-gate-'))
    try {
      const srcDir = join(dir, 'src-broken')
      await Bun.write(
        join(srcDir, 'core.patrimoine.csv'),
        [
          'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,adresse_voie,code_commune_insee,batiment,nombre_de_pieces,surface_en_m2,loyer_mensuel_hors_charges_en_euros,charges_mensuelles_en_euros',
          'LOT-1,BAIL-INEXISTANT,en_exploitation,logement,1 rue A,99999,BAT-1,3,65,450,80'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.baux.csv'),
        [
          'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,debut_bail_le,conge_recu_le,fin_juridique_bail_le,liberation_physique_le,motif_fin_bail',
          'BAIL-1,CLI-1,LOT-1,personne_physique,DUPONT Jean,2024-01-01,,,,'
        ].join('\n') + '\n'
      )

      const outZip = join(dir, 'should-not-exist.zip')
      const res = await buildBundle(srcDir, outZip)
      expect(res.published).toBe(false)
      expect(res.format).toBeNull()
      expect(res.report.summary.errors).toBeGreaterThan(0)
      expect(existsSync(outZip)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('gère les erreurs d’entrée (socle manquant, --date invalide), la priorité core.* et les formats variés de nombres/dates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-build-edge-'))
    try {
      const missingDir = join(dir, 'missing-baux')
      await Bun.write(
        join(missingDir, 'patrimoine.csv'),
        'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,en_exploitation,logement,21231\n'
      )
      await expect(buildBundle(missingDir, join(dir, 'out.zip'))).rejects.toThrow(/core\.baux\.csv/)
      await expect(
        buildBundle(missingDir, join(dir, 'out.zip'), { date: '2026-02-29' })
      ).rejects.toThrow(/Horodatage invalide/)

      // Coexistence patrimoine.csv vs core.patrimoine.csv : core.patrimoine.csv gagne
      const bothDir = join(dir, 'both')
      await Bun.write(
        join(bothDir, 'patrimoine.csv'),
        'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nOLD-LOT,en_exploitation,logement,99999\n'
      )
      await Bun.write(
        join(bothDir, 'core.patrimoine.csv'),
        [
          'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee,surface_en_m2,loyer_mensuel_hors_charges_en_euros,dpe_realise_le,classe_dpe',
          'LOT-OK,en_exploitation,logement,21231,"1,234.50","1.234,50 EUR",2025/05/12,B'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(bothDir, 'core.baux.csv'),
        [
          'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le',
          'BAIL-1,CLI-1,LOT-OK,personne_physique,15-01-2024'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(bothDir, 'reclamations.csv'),
        [
          'id_reclamation,date_heure_creation,message_initial,id_lot',
          'REC-1,2026-11-10 08:15,Fuite,LOT-OK'
        ].join('\n') + '\n'
      )

      const outDir = join(dir, 'out-both')
      const res = await buildBundle(bothDir, outDir, {
        date: '2026-12-02T06:00:00'
      })
      expect(res.published).toBe(true)

      const pat = await parseCsvText(await Bun.file(join(outDir, 'core.patrimoine.csv')).text())
      expect(pat.header).toEqual([
        'id_lot',
        'statut_patrimonial',
        'nature_du_lot',
        'code_commune_insee',
        'surface_en_m2',
        'classe_dpe',
        'dpe_realise_le',
        'loyer_mensuel_hors_charges_en_euros'
      ])
      expect(pat.rows[0]?.['id_lot']).toBe('LOT-OK')
      expect(pat.rows[0]?.['surface_en_m2']).toBe('1234.50')
      expect(pat.rows[0]?.['loyer_mensuel_hors_charges_en_euros']).toBe('1234.50')
      expect(pat.rows[0]?.['dpe_realise_le']).toBe('2025-05-12')
      expect(pat.rows[0]?.['classe_dpe']).toBe('b')

      const baux = await parseCsvText(await Bun.file(join(outDir, 'core.baux.csv')).text())
      expect(baux.rows[0]?.['debut_bail_le']).toBe('2024-01-15')

      const rec = await parseCsvText(await Bun.file(join(outDir, 'core.reclamations.csv')).text())
      expect(rec.rows[0]?.['date_heure_creation']).toBe('2026-11-10T08:15:00')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('réordonne toujours les colonnes dans l’ordre logique du schéma (normatives puis extra_* dans leur ordre d’origine)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-build-order-'))
    try {
      const srcDir = join(dir, 'shuffled')
      await Bun.write(
        join(srcDir, 'core.patrimoine.csv'),
        [
          'extra_z,code_commune_insee,residence,extra_a,batiment,id_lot,entree,numero_etage,nature_du_lot,gestion_hierarchie,statut_patrimonial',
          'valZ,21231,Résidence Lilas,valA,Bat 1,LOT-1,A,2,logement,Agence Nord > Secteur A,en_exploitation'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.baux.csv'),
        [
          'debut_bail_le,extra_note,id_lot_principal,type_titulaire,id_client,id_bail',
          '2024-01-01,memo,LOT-1,personne_physique,CLI-1,BAIL-1'
        ].join('\n') + '\n'
      )

      const outDir = join(dir, 'out-ordered')
      const res = await buildBundle(srcDir, outDir, {
        date: '2026-12-02T06:00:00'
      })
      expect(res.published).toBe(true)
      expect(res.stats.columnsReordered).toBe(2)

      const pat = await parseCsvText(await Bun.file(join(outDir, 'core.patrimoine.csv')).text())
      expect(pat.header).toEqual([
        'id_lot',
        'statut_patrimonial',
        'nature_du_lot',
        'numero_etage',
        'entree',
        'batiment',
        'residence',
        'code_commune_insee',
        'gestion_hierarchie',
        'extra_z',
        'extra_a'
      ])
      expect(pat.rows[0]).toEqual({
        id_lot: 'LOT-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        numero_etage: '2',
        entree: 'A',
        batiment: 'Bat 1',
        residence: 'Résidence Lilas',
        code_commune_insee: '21231',
        gestion_hierarchie: 'agence_nord > secteur_a',
        extra_z: 'valZ',
        extra_a: 'valA'
      })

      const baux = await parseCsvText(await Bun.file(join(outDir, 'core.baux.csv')).text())
      expect(baux.header).toEqual([
        'id_bail',
        'id_client',
        'id_lot_principal',
        'type_titulaire',
        'debut_bail_le',
        'extra_note'
      ])
      expect(baux.rows[0]?.['extra_note']).toBe('memo')

      // Préserve les colonnes dupliquées pour que le gatekeeper les bloque en ERROR
      const dupDir = join(dir, 'dup')
      await Bun.write(
        join(dupDir, 'core.patrimoine.csv'),
        'code_commune_insee,id_lot,statut_patrimonial,nature_du_lot,id_lot\n21231,LOT-1,en_exploitation,logement,LOT-1\n'
      )
      await Bun.write(
        join(dupDir, 'core.baux.csv'),
        'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,2024-01-01\n'
      )
      const dupRes = await buildBundle(dupDir, join(dir, 'out-dup'))
      expect(dupRes.published).toBe(false)
      expect(dupRes.report.issues.some((i) => i.code === 'ERR_DUPLICATE_COLUMN')).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('normalise en-têtes accentués, hiérarchies, 7 référentiels ouverts, espaces short_label, DATETIME Z/offset, apostrophes et extra_* grammaticales', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-build-canonical-'))
    try {
      const srcDir = join(dir, 'raw')
      // La Réunion (97411 = Saint-Denis) -> fuseau Indian/Reunion (UTC+4)
      await Bun.write(
        join(srcDir, 'core.patrimoine.csv'),
        [
          'ID Lot;Statut Patrimonial;Nature du Lot;Code Commune INSEE;Résidence;Gestion Hiérarchie;Accessibilité;Mode Financement;Loyer Mensuel Hors Charges en Euros;extra_Qualification Hiérarchie;extra_Est Prioritaire;extra_Vérifié le;extra_Date Heure Maj;extra_Budget en Euros;extra_Taux en Pourcent;extra_IDs Équipements;extra_Note',
          "LOT-1;en_exploitation;logement;97411;  Résidence   Cœur\u00A0d’Île  ;Direction > Agence Côte & Beaune >  > Secteur Nord;Non accessible;PLAI;1'234.56;Technique > Plomberie > Fuite d'eau;Oui;15/06/2026;2026-06-15T12:30:00Z;2'500,50 €;12,5 %;\" EQ-1 \n EQ-1 \n N/A \n EQ-2 \";  Remarque   utile  "
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.baux.csv'),
        [
          'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,debut_bail_le,motif_fin_bail',
          'BAIL-1,CLI-1,LOT-1,Personne physique,"DUPONT   Jean\nMARTIN  Claire",2024-01-01,Congé locataire'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.reclamations.csv'),
        [
          'id_reclamation,date_heure_creation,date_heure_cloture,canal_entree,service_en_charge_hierarchie,message_initial,id_lot',
          'REC-1,2026-06-15T12:30:00.500Z,2026-06-15T18:30:00+02:00,Téléphone,Direction Relation Client > Service Proximité,  Message libre conservé  ,LOT-1'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.candidatures.csv'),
        [
          'id_candidature,id_lot,contingent_reservataire,proposition_emise_le',
          'CAND-1,LOT-1,Action Logement,2026-05-01'
        ].join('\n') + '\n'
      )
      await Bun.write(
        join(srcDir, 'core.ecritures_locataires.csv'),
        [
          'id_ecriture,id_bail,exigible_le,categorie_ecriture,libelle_ecriture,variation_dette_ttc_en_euros',
          'ECR-1,BAIL-1,2026-06-01,Loyer principal,Loyer   juin 2026,520.00'
        ].join('\n') + '\n'
      )

      const outDir = join(dir, 'out')
      const res = await buildBundle(srcDir, outDir, {
        date: '2026-12-02T06:00:00'
      })
      expect(res.published).toBe(true)
      expect(res.report.summary.errors).toBe(0)
      expect(res.stats.headersNormalized).toBeGreaterThan(0)
      expect(res.stats.openRefsNormalized).toBeGreaterThan(0)

      const pat = await parseCsvText(await Bun.file(join(outDir, 'core.patrimoine.csv')).text())
      expect(pat.rows[0]).toMatchObject({
        id_lot: 'LOT-1',
        code_commune_insee: '97411',
        residence: 'Résidence Cœur d’Île',
        gestion_hierarchie: 'direction > agence_cote_beaune > secteur_nord',
        accessibilite: 'non_accessible',
        mode_financement: 'plai',
        loyer_mensuel_hors_charges_en_euros: '1234.56',
        extra_qualification_hierarchie: 'technique > plomberie > fuite_d_eau',
        extra_est_prioritaire: 'true',
        extra_verifie_le: '2026-06-15',
        extra_date_heure_maj: '2026-06-15T14:30:00',
        extra_budget_en_euros: '2500.50',
        extra_taux_en_pourcent: '12.5',
        extra_ids_equipements: 'EQ-1\nEQ-2',
        extra_note: 'Remarque utile'
      })

      const baux = await parseCsvText(await Bun.file(join(outDir, 'core.baux.csv')).text())
      expect(baux.rows[0]).toMatchObject({
        type_titulaire: 'personne_physique',
        noms_titulaires: 'DUPONT Jean\nMARTIN Claire',
        motif_fin_bail: 'conge_locataire'
      })

      const rec = await parseCsvText(await Bun.file(join(outDir, 'core.reclamations.csv')).text())
      // Indian/Reunion (UTC+4) inféré depuis patrimoine 97411
      expect(rec.rows[0]).toMatchObject({
        date_heure_creation: '2026-06-15T16:30:00',
        date_heure_cloture: '2026-06-15T20:30:00',
        canal_entree: 'telephone',
        service_en_charge_hierarchie: 'direction_relation_client > service_proximite',
        message_initial: '  Message libre conservé  '
      })

      const cand = await parseCsvText(await Bun.file(join(outDir, 'core.candidatures.csv')).text())
      expect(cand.rows[0]?.['contingent_reservataire']).toBe('action_logement')

      const ecr = await parseCsvText(
        await Bun.file(join(outDir, 'core.ecritures_locataires.csv')).text()
      )
      expect(ecr.rows[0]).toMatchObject({
        categorie_ecriture: 'loyer_principal',
        libelle_ecriture: 'Loyer juin 2026'
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
