import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CONTRACT_BY_TABLE, CORE_DATA_SPEC_VERSION, type DatastoreTable } from '../shared/core-data'
import { auditBundle } from './audit'
import { type BundleData, SQLITE_META_TABLE, type TableData, writeBundle } from './bundle'
import { buildCommunesTuples } from './communes'

function makeSampleBundle(): BundleData {
  const stamp = '2026-12-02T06:00:00'
  const tables = new Map<DatastoreTable, TableData>()

  tables.set('communes', {
    columns: CONTRACT_BY_TABLE.get('communes')!.columns.map((c) => c.name),
    rows: buildCommunesTuples(['21231'])
  })
  tables.set('patrimoine', {
    columns: [
      'id_lot',
      'id_bail_occupant',
      'statut_patrimonial',
      'nature_du_lot',
      'code_commune_insee',
      'surface_en_m2',
      'est_en_qpv',
      'extra_code_porte'
    ],
    rows: [['LOT-1', 'BAIL-1', 'en_exploitation', 'logement', '21231', '65.5', 'true', 'P-01']]
  })
  tables.set('baux', {
    columns: ['id_bail', 'id_client', 'id_lot_principal', 'type_titulaire', 'debut_bail_le'],
    rows: [['BAIL-1', 'CLI-1', 'LOT-1', 'personne_physique', '2024-01-01']]
  })

  return {
    meta: {
      version_standard: CORE_DATA_SPEC_VERSION,
      fuseau_horaire_iana: 'Europe/Paris',
      extractions: {
        'core.patrimoine.csv': stamp,
        'core.baux.csv': stamp,
        'core.communes.csv': stamp
      }
    },
    tables
  }
}

describe('bundle : écriture atomique dossier / .zip / .sqlite et parité stricte', () => {
  it('écrit proprement les 3 formats sans fichier .tmp résiduel, préserve extra_* et omet les tables optionnelles absentes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-bundle-'))
    try {
      const bundle = makeSampleBundle()
      const outDir = join(dir, 'lot')
      const outZip = join(dir, 'lot.zip')
      const outSqlite = join(dir, 'lot.sqlite')

      expect(await writeBundle(outDir, bundle)).toBe('dir')
      expect(await writeBundle(outZip, bundle)).toBe('zip')
      expect(await writeBundle(outSqlite, bundle)).toBe('sqlite')

      // Aucun fichier temporaire résiduel
      const topFiles = await readdir(dir)
      expect(topFiles.some((name) => name.includes('.tmp'))).toBe(false)

      // Les 3 formats passent l’audit strict à l’identique
      const [repDir, repZip, repSqlite] = await Promise.all([
        auditBundle(outDir, { strict: true }),
        auditBundle(outZip, { strict: true }),
        auditBundle(outSqlite, { strict: true })
      ])
      for (const rep of [repDir, repZip, repSqlite]) {
        expect(rep.valid).toBe(true)
        expect(rep.metrics).toEqual({
          lots: 1,
          logements: 1,
          vacants: 0,
          baux: 1,
          communes: 1,
          modules: []
        })
      }

      // SQLite : 3 tables socles + _core_meta uniquement, colonne extra_code_porte présente
      const db = new Database(outSqlite, { readonly: true })
      try {
        const tableNames = db
          .query<{ name: string }, []>(
            `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
          )
          .all()
          .map((r) => r.name)
        expect(tableNames).toEqual([SQLITE_META_TABLE, 'baux', 'communes', 'patrimoine'])

        const row = db
          .query<{ extra_code_porte: string; est_en_qpv: number }, []>(
            'SELECT extra_code_porte, est_en_qpv FROM patrimoine WHERE id_lot = "LOT-1"'
          )
          .get()
        expect(row).toEqual({ extra_code_porte: 'P-01', est_en_qpv: 1 })
      } finally {
        db.close()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('remplace atomiquement un dossier existant et refuse d’écraser un fichier ordinaire comme dossier', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-bundle-atomic-'))
    try {
      const bundle = makeSampleBundle()
      const existingDir = join(dir, 'existing')
      await Bun.write(join(existingDir, 'stale.txt'), 'old')
      await writeBundle(existingDir, bundle)
      const files = (await readdir(existingDir)).toSorted()
      expect(files).not.toContain('stale.txt')
      expect(files).toEqual([
        'core.baux.csv',
        'core.communes.csv',
        'core.meta.json',
        'core.patrimoine.csv'
      ])

      const regularFile = join(dir, 'not-a-dir')
      await Bun.write(regularFile, 'plain file')
      await expect(writeBundle(regularFile, bundle)).rejects.toThrow(/n’est pas un dossier/)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
