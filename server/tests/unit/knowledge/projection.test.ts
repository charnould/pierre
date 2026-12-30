import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createActivity, createTrustedActivity } from '../../../utils/activities/write'
import { openDatastore } from '../../../utils/datastore-db'
import { createIntake, publishIntake } from '../../../utils/intakes/store'
import { importCoreDataSnapshot } from '../../../utils/knowledge/core-import'
import {
  findKnowledgeSourcesByFilename,
  insertKnowledgeSource
} from '../../../utils/knowledge/knowledge-sources'
import {
  ACTIVITES_SWR_MS,
  computeProjectionKey,
  ensureKnowledgeProjection,
  initKnowledgeProjections,
  type KnowledgeProjectionSpec,
  MAX_PROJECTION_CACHE_ENTRIES,
  resetProjectionCacheForTests
} from '../../../utils/knowledge/projection'
import { mountProjectionDb } from '../../../utils/smolvm'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const paths = withTestDatastore('knowledge_projection', {
  scope: 'each',
  afterInit: async () => {
    resetProjectionCacheForTests()
    await seedInstanceSetup()
    await createTestUser({
      email: 'alice@example.org',
      isAdministrator: true,
      moduleIds: ['tickets', 'repayment', 'intake', 'automations'],
      profileId: null
    })
  }
})

function enc(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

async function seedCoreData(): Promise<void> {
  const files: Record<string, string> = {
    'core.patrimoine.csv':
      'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,BAIL-1,en_exploitation,logement,21231\n',
    'core.baux.csv':
      'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,emails_titulaires,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,Alice Secret,secret@example.org,2021-01-01\n',
    'core.communes.csv':
      'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n',
    'core.ecritures_locataires.csv':
      'id_ecriture,id_bail,variation_dette_ttc_en_euros,exigible_le\nEC-1,BAIL-1,450,2026-01-05\n',
    'core.reclamations.csv':
      'id_reclamation,id_bail,id_lot,date_heure_creation,message_initial\nREC-1,BAIL-1,LOT-1,2026-01-10T09:00:00,Fuite chauffage\n'
  }
  const meta = JSON.stringify({
    version_standard: '1.0',
    fuseau_horaire_iana: 'Europe/Paris',
    extractions: Object.fromEntries(Object.keys(files).map((name) => [name, '2026-12-02T06:00:00']))
  })
  await importCoreDataSnapshot({
    delivered: Object.entries(files).map(([name, text]) => ({ name, bytes: enc(text) })),
    expectedCoreFilenames: new Set(Object.keys(files)),
    manifestBytes: enc(meta)
  })
}

function makeSpec(
  overrides: Partial<Omit<KnowledgeProjectionSpec, 'projectionKey'>> = {}
): KnowledgeProjectionSpec {
  const base: Omit<KnowledgeProjectionSpec, 'projectionKey'> = {
    includeRecords: false,
    allowedActivitesModules: [],
    includeReference: false,
    visibilities: ['public'],
    restrictedSourceIds: [],
    ...overrides
  }
  return { projectionKey: computeProjectionKey(base), ...base }
}

describe('lazy knowledge projections', () => {
  it('cleans legacy profile directories and orphan .tmp files on initKnowledgeProjections', async () => {
    const legacyDir = join(paths.knowledge, 'default')
    const ottoDir = join(paths.knowledge, '.otto')
    const projDir = join(paths.knowledge, 'projections')
    mkdirSync(legacyDir, { recursive: true })
    mkdirSync(ottoDir, { recursive: true })
    mkdirSync(projDir, { recursive: true })
    writeFileSync(join(legacyDir, 'db.sqlite'), 'old')
    writeFileSync(join(ottoDir, 'keep.json'), '{}')
    writeFileSync(join(projDir, 'public.tmp-orphan.sqlite'), 'partial')

    await initKnowledgeProjections()

    expect(existsSync(legacyDir)).toBe(false)
    expect(existsSync(join(ottoDir, 'keep.json'))).toBe(true)
    expect(existsSync(join(projDir, 'public.tmp-orphan.sqlite'))).toBe(false)
  })

  it('isolates impayes/collectes/automatisations, includes ecritures_locataires on records, defaults intakes to restricted, and supports FR FTS5 + TOC', async () => {
    await seedCoreData()

    // Seed activities across reclamations, impayes, collectes, automatisations
    createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: 'Note réclamation visible'
    })
    createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: 'Note sociale DSF sensible'
    })
    createTrustedActivity({
      module: 'automatisations',
      targetRef: 'AUTO-1',
      type: 'automatisation',
      subject: 'Rapport privé',
      content: '<article class="report"></article>'
    })
    createTrustedActivity({
      module: 'collectes',
      targetRef: 'INT-1',
      type: 'collecte',
      subject: 'Soumission privée',
      details: null
    })

    // Seed docs with FR accents & descriptions
    insertKnowledgeSource(
      {
        originalName: 'Procedure.md',
        fileType: 'md',
        sizeBytes: 50,
        contentHash: 'a'.repeat(64),
        title: 'Procédure Réclamation',
        description: 'Guide des réclamations locataires',
        visibility: 'internal'
      },
      'Procédure d’intervention en cas d’électricité coupée ou d’étanchéité défaillante.'
    )
    const restrictedDoc = insertKnowledgeSource(
      {
        originalName: 'Confidentiel.md',
        fileType: 'md',
        sizeBytes: 30,
        contentHash: 'b'.repeat(64),
        title: 'Note Direction',
        visibility: 'restricted'
      },
      'Contenu restreint direction.'
    )

    // Published intake defaults to visibility = 'restricted'
    const intake = createIntake('alice@example.org', {
      name: 'Enquête interne',
      description: 'Table restreinte',
      tableName: 'enquete_interne',
      publishToKnowledge: true,
      mentions: [],
      config: {
        form: {
          title: 'Enquête',
          fields: [{ type: 'short_text', label: 'Reponse', required: true }]
        },
        access: { passwords: [] },
        notifications: { frequency: 'none' }
      }
    })
    publishIntake(intake.id, { email: 'alice@example.org', isAdministrator: true })
    const intakeSource = findKnowledgeSourcesByFilename('intake:enquete_interne')[0]!
    expect(intakeSource.visibility).toBe('restricted')

    // Projection WITHOUT repayment ('impayes' excluded)
    const nonRepSpec = makeSpec({
      includeRecords: true,
      allowedActivitesModules: ['reclamations', 'bail'],
      includeReference: false,
      visibilities: ['public', 'internal'],
      restrictedSourceIds: []
    })
    const nonRepProj = await ensureKnowledgeProjection(nonRepSpec)
    expect(nonRepProj.tableNames.has('ecritures_locataires')).toBe(true)
    expect(nonRepProj.tableNames.has('enquete_interne')).toBe(false)
    expect(nonRepProj.readme).toContain(
      '--   - procedure_reclamation — Guide des réclamations locataires'
    )
    expect(nonRepProj.readme).not.toContain('note_direction')

    {
      using db = new Database(nonRepProj.dbPath, { readonly: true })
      // ecritures_locataires present even without repayment
      expect(
        db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM ecritures_locataires').get()?.n
      ).toBe(1)
      // PII stripped from baux
      const bauxCols = db
        .query<{ name: string }, []>('PRAGMA table_info("baux")')
        .all()
        .map((c) => c.name)
      expect(bauxCols).not.toContain('emails_titulaires')
      expect(bauxCols).not.toContain('noms_titulaires')
      // Only reclamations activites projected (no impayes, no collectes, no automatisations)
      const modules = db
        .query<{ module: string }, []>('SELECT DISTINCT module FROM activites')
        .all()
        .map((r) => r.module)
      expect(modules).toEqual(['reclamations'])
      // FTS5 French diacritic-insensitive search
      const hits = db
        .query<{ filename: string }, []>(
          "SELECT filename FROM documents WHERE documents MATCH 'electricite'"
        )
        .all()
      expect(hits.map((h) => h.filename)).toEqual(['procedure_reclamation'])
    }

    // Projection explicitly targeting restricted doc & intake via restrictedSourceIds
    const targetedSpec = makeSpec({
      includeRecords: false,
      allowedActivitesModules: [],
      includeReference: false,
      visibilities: [],
      restrictedSourceIds: [restrictedDoc.id, intakeSource.id]
    })
    const targeted = await ensureKnowledgeProjection(targetedSpec)
    expect(targeted.tableNames.has('enquete_interne')).toBe(true)
    expect(targeted.readme).toContain('--   - note_direction')
  })

  it('serves warm cache hits in < 2ms, deduplicates concurrent builds (singleflight), and honors the 3-case 60s SWR table on activites', async () => {
    await seedCoreData()
    createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: 'Note 1'
    })

    const spec = makeSpec({
      includeRecords: true,
      allowedActivitesModules: ['reclamations'],
      includeReference: false,
      visibilities: ['public', 'internal'],
      restrictedSourceIds: []
    })

    let fakeNow = 1_000_000
    // Concurrent singleflight build
    const [a, b] = await Promise.all([
      ensureKnowledgeProjection(spec, { nowMs: () => fakeNow }),
      ensureKnowledgeProjection(spec, { nowMs: () => fakeNow })
    ])
    expect(a.fingerprint).toBe(b.fingerprint)
    expect(a.dbPath).toBe(b.dbPath)

    // Warm cache hit latency (< 2 ms typical; allow generous 20 ms CI slack while verifying no rebuild)
    const t0 = performance.now()
    const warm = await ensureKnowledgeProjection(spec, { nowMs: () => fakeNow + 1_000 })
    const hitMs = performance.now() - t0
    expect(warm.fingerprint).toBe(a.fingerprint)
    expect(hitMs).toBeLessThan(20)

    // Case 2: new activity inserted, age < 60 s -> immediate cache hit with SAME fingerprint (no rebuild)
    createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: 'Note 2'
    })
    const staleWithinWindow = await ensureKnowledgeProjection(spec, {
      nowMs: () => fakeNow + ACTIVITES_SWR_MS - 1
    })
    expect(staleWithinWindow.fingerprint).toBe(a.fingerprint)

    // Case 3: age >= 60 s -> immediate cache hit returning old fingerprint + async background rebuild
    fakeNow += ACTIVITES_SWR_MS + 1_000
    const swrHit = await ensureKnowledgeProjection(spec, { nowMs: () => fakeNow })
    expect(swrHit.fingerprint).toBe(a.fingerprint)
    // Allow background singleflight rebuild to finish
    await Bun.sleep(50)
    const refreshed = await ensureKnowledgeProjection(spec, { nowMs: () => fakeNow + 100 })
    expect(refreshed.fingerprint).not.toBe(a.fingerprint)
    {
      using db = new Database(refreshed.dbPath, { readonly: true })
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM activites').get()?.n).toBe(2)
    }

    // Case 1: static change (new internal doc) -> immediate synchronous rebuild
    insertKnowledgeSource(
      {
        originalName: 'Nouveau.md',
        fileType: 'md',
        sizeBytes: 12,
        contentHash: 'c'.repeat(64),
        title: 'Nouveau',
        visibility: 'internal'
      },
      'Nouveau contenu'
    )
    const afterStatic = await ensureKnowledgeProjection(spec, { nowMs: () => fakeNow + 200 })
    expect(afterStatic.fingerprint).not.toBe(refreshed.fingerprint)
    expect(afterStatic.readme).toContain('--   - nouveau')
  })

  it('evicts oldest projections past LRU 16 without breaking already hardlinked VM inodes', async () => {
    const tempVmDir = await mkdtemp(join(tmpdir(), 'pierre-lru-vm-'))
    try {
      const sourceIds: string[] = []
      for (let i = 0; i < MAX_PROJECTION_CACHE_ENTRIES + 2; i++) {
        const src = insertKnowledgeSource(
          {
            originalName: `Doc${i}.md`,
            fileType: 'md',
            sizeBytes: 10,
            contentHash: String(i).padStart(64, '0'),
            title: `Doc ${i}`,
            visibility: 'restricted'
          },
          `Contenu document ${i}`
        )
        sourceIds.push(src.id)
      }

      // Build first projection and hardlink it into a simulated VM mount
      const firstSpec = makeSpec({ visibilities: [], restrictedSourceIds: [sourceIds[0]!] })
      const firstProj = await ensureKnowledgeProjection(firstSpec)
      const mountedDb = mountProjectionDb(firstProj.dbPath, tempVmDir)
      const mountedInode = statSync(mountedDb).ino
      expect(mountedInode).toBe(statSync(firstProj.dbPath).ino)

      // Build 17 more distinct projections -> triggers LRU eviction of the first projection
      for (let i = 1; i < sourceIds.length; i++) {
        await ensureKnowledgeProjection(
          makeSpec({ visibilities: [], restrictedSourceIds: [sourceIds[i]!] })
        )
      }

      // Evicted from cache directory, yet hardlinked VM file remains intact & readable!
      expect(existsSync(firstProj.dbPath)).toBe(false)
      expect(existsSync(mountedDb)).toBe(true)
      expect(statSync(mountedDb).ino).toBe(mountedInode)
      {
        using db = new Database(mountedDb, { readonly: true })
        const row = db
          .query<{ filename: string }, []>('SELECT filename FROM documents LIMIT 1')
          .get()
        expect(row?.filename).toBe('doc_0')
      }
      // Also confirm datastore unaffected
      using ds = openDatastore({ readonly: true })
      expect(
        ds.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM knowledge_records').get()?.n
      ).toBe(sourceIds.length)
    } finally {
      await rm(tempVmDir, { recursive: true, force: true })
    }
  })
})
