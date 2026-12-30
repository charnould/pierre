import { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { Hono } from 'hono'
import * as XLSX from 'xlsx'

import { knowledge } from '../../../../routes/knowledge'
import { otto } from '../../../../routes/otto'
import { previewQuery } from '../../../../utils/bulk/preview'
import { formatSessionBlock } from '../../../../utils/copilot-agent'
import { getDatastoreTables } from '../../../../utils/datastore-tables'
import {
  getKnowledgeCatalogSnapshot,
  updateKnowledgeSourceMetadata
} from '../../../../utils/knowledge/knowledge-sources'
import * as projectionModule from '../../../../utils/knowledge/projection'
import { listLedgerBalances, listLedgerMovements } from '../../../../utils/ledger/query'
import { createOttoToken } from '../../../../utils/otto-tokens'
import { datastorePaths } from '../../../../utils/paths'
import * as qualifyModel from '../../../../utils/qualify-model'
import { listTickets, TicketsPaginationQuerySchema } from '../../../../utils/tickets-query'
import { getTimeline } from '../../../../utils/timeline'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

const OTTO_CLI = resolve(import.meta.dir, '../../../../../etl/cli.ts')

type OttoPushJson = {
  pushed: boolean
  unchanged: boolean
  mode: 'core' | 'files'
  encoding: string | null
  filesSent: number
  filesReused: number
  serverResponse?: Record<string, unknown>
}

async function runOtto(args: string[], token?: string): Promise<string> {
  const proc = Bun.spawn(['bun', OTTO_CLI, ...args], {
    env: {
      ...process.env,
      ...(token ? { OTTO_TOKEN: token } : {}),
      OTTO_NO_UPDATE_CHECK: '1',
      NO_COLOR: '1'
    },
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  if (exitCode !== 0) {
    throw new Error(`otto ${args[0]} exited ${exitCode}: ${stderr || stdout}`)
  }
  return stdout
}

async function runOttoPush(
  sourcePath: string,
  targetUrl: string,
  token: string
): Promise<OttoPushJson> {
  return JSON.parse(await runOtto(['push', sourcePath, targetUrl, '--json'], token)) as OttoPushJson
}

let ottoToken = ''

function buildWorkbookBytes(sheets: Array<[string, unknown[][]]>) {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as number[])
}

const app = new Hono()
app.route('/otto', otto)
app.route('/knowledge', knowledge)

withTestDatastore('otto_receiver', {
  afterInit: async () => {
    await seedInstanceSetup()
    ottoToken = createOttoToken('Test receiver').token
  }
})

beforeEach(() => {
  const db = new Database(datastorePaths().database)
  db.run('DELETE FROM knowledge_records')
  db.run('DELETE FROM lease_balances')
  db.run('DELETE FROM contacts')
  db.run("DELETE FROM settings WHERE key = 'otto/core_meta'")
  for (const table of [
    'patrimoine',
    'baux',
    'communes',
    'ecritures_locataires',
    'reclamations',
    'candidatures',
    'prestations_travaux'
  ]) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  for (const { name } of db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'knowledge_source_%'"
    )
    .all()) {
    db.run(`DROP TABLE IF EXISTS "${name}"`)
  }
  db.close()
})

describe('/otto receiver (PLAN -> PUT Zstd -> COMMIT)', () => {
  it('rejects Bearer OTTO_TOKEN on /knowledge/sources and enforces it on /otto', async () => {
    const form = new FormData()
    form.set('files[]', new File(['# Note'], 'Note.md'))
    const knowRes = await app.request('/knowledge/sources', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ottoToken}` },
      body: form
    })
    expect(knowRes.status).toBe(401)

    const noAuthOtto = await app.request('/otto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: {} })
    })
    expect(noAuthOtto.status).toBe(401)

    const badAuthOtto = await app.request('/otto', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer wrong',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ files: {} })
    })
    expect(badAuthOtto.status).toBe(401)
  })

  it('ingests annex files end-to-end via otto push with Zstd, SHA-256 dedup (204), and preserves visibility on re-upload', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pierre-otto-annex-'))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (req) => app.fetch(req)
    })
    const postImportSpy = spyOn(projectionModule, 'scheduleCorePostImport').mockResolvedValue()
    try {
      const targetUrl = `http://127.0.0.1:${server.port}/otto`
      const docsDir = join(dir, 'docs')
      await Bun.write(join(docsDir, 'Guide.md'), '# Guide v1\n')
      await Bun.write(join(docsDir, 'indicateurs.csv'), 'agence;taux\nNord;97\n')

      const first = await runOttoPush(docsDir, targetUrl, ottoToken)
      expect(first.pushed).toBe(true)
      expect(first.unchanged).toBe(false)
      expect(first.encoding).toBe('zstd')
      expect(first.filesSent).toBe(2)
      expect(postImportSpy).not.toHaveBeenCalled()

      const second = await runOttoPush(docsDir, targetUrl, ottoToken)
      expect(second.pushed).toBe(true)
      expect(second.unchanged).toBe(true)
      expect(second.filesSent).toBe(0)

      const guide = getKnowledgeCatalogSnapshot().sources.find(
        (source) => source.originalName === 'Guide.md'
      )!
      expect(guide.visibility).toBe('internal')
      updateKnowledgeSourceMetadata(guide.id, { title: 'Guide interne', visibility: 'public' })
      await Bun.write(join(docsDir, 'Guide.md'), '# Guide v2\n')

      const third = await runOttoPush(docsDir, targetUrl, ottoToken)
      expect(third.pushed).toBe(true)
      expect(third.filesSent).toBe(1)
      expect(third.filesReused).toBe(1)
      expect(postImportSpy).not.toHaveBeenCalled()
      expect(third.serverResponse).toMatchObject({
        mode: 'files',
        files_updated: 1,
        files_reused: 1
      })
      const refreshedGuide = getKnowledgeCatalogSnapshot().sources.find(
        (source) => source.id === guide.id
      )!
      expect(refreshedGuide.visibility).toBe('public')
      expect(refreshedGuide.title).toBe('Guide interne')
    } finally {
      postImportSpy.mockRestore()
      await server.stop(true)
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('never blocks a DSI push on a messy multi-sheet .xlsx and lets admin configure headerRow later without re-upload', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pierre-otto-xlsx-'))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (req) => app.fetch(req)
    })
    try {
      const targetUrl = `http://127.0.0.1:${server.port}/otto`
      const xlsxPath = join(dir, 'Annuaire.xlsx')
      const bytes = buildWorkbookBytes([
        [
          'Agences',
          [
            ['Bandeau titre sans colonnes', null],
            ['Agence', 'Téléphone'],
            ['Nord', '0380000001']
          ]
        ],
        [
          'Brouillon',
          [
            ['Col', 'col'],
            ['x', 'x']
          ]
        ]
      ])
      await Bun.write(xlsxPath, bytes)

      const pushed = await runOttoPush(xlsxPath, targetUrl, ottoToken)
      expect(pushed.pushed).toBe(true)
      expect(pushed.filesSent).toBe(1)

      const sources = getKnowledgeCatalogSnapshot().sources
      expect(sources).toHaveLength(2)
      const agences = sources.find((source) => source.sheetName === 'Agences')!
      const brouillon = sources.find((source) => source.sheetName === 'Brouillon')!
      expect(agences.headerRow).toBe(2)
      expect(brouillon.headerRow).toBeNull()

      const second = await runOttoPush(xlsxPath, targetUrl, ottoToken)
      expect(second.unchanged).toBe(true)
      expect(second.filesSent).toBe(0)
    } finally {
      await server.stop(true)
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('commits Core Data snapshots atomically, enforces socle & digest, handles idempotent COMMIT retries, and drops removed optional tables', async () => {
    const requestBuild = spyOn(projectionModule, 'scheduleCorePostImport').mockResolvedValue()
    try {
      const headers = {
        Authorization: `Bearer ${ottoToken}`,
        'Content-Type': 'application/json'
      }
      function enc(text: string) {
        return new TextEncoder().encode(text)
      }
      function sha(b: Uint8Array) {
        return new Bun.CryptoHasher('sha256').update(b).digest('hex')
      }

      const patBytes = enc(
        'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,en_exploitation,logement,21231\n'
      )
      const bauxBytes = enc(
        'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,2020-01-01\n'
      )
      const comBytes = enc(
        'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n'
      )
      const travBytes = enc(
        'id_prestation,id_commande,commande_emise_le\nTRV-1-01,TRV-1,2026-11-01\n'
      )
      const meta1Bytes = enc(
        JSON.stringify({
          version_standard: '1.0',
          fuseau_horaire_iana: 'Europe/Paris',
          extractions: {
            'core.patrimoine.csv': '2026-12-02T06:00:00',
            'core.baux.csv': '2026-12-02T06:00:00',
            'core.communes.csv': '2026-12-02T06:00:00',
            'core.prestations_travaux.csv': '2026-12-02T06:00:00'
          }
        })
      )

      // Incomplete socle rejected with 400
      const missingSocle = await app.request('/otto', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          spec_version: '1.0',
          files: {
            'core.meta.json': {
              sha256: sha(meta1Bytes),
              bytes: meta1Bytes.byteLength
            },
            'core.patrimoine.csv': {
              sha256: sha(patBytes),
              bytes: patBytes.byteLength
            }
          }
        })
      })
      expect(missingSocle.status).toBe(400)

      const planRes = await app.request('/otto', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          spec_version: '1.0',
          files: {
            'core.meta.json': {
              sha256: sha(meta1Bytes),
              bytes: meta1Bytes.byteLength
            },
            'core.patrimoine.csv': {
              sha256: sha(patBytes),
              bytes: patBytes.byteLength
            },
            'core.baux.csv': {
              sha256: sha(bauxBytes),
              bytes: bauxBytes.byteLength
            },
            'core.communes.csv': {
              sha256: sha(comBytes),
              bytes: comBytes.byteLength
            },
            'core.prestations_travaux.csv': {
              sha256: sha(travBytes),
              bytes: travBytes.byteLength
            }
          }
        })
      })
      expect(planRes.status).toBe(201)
      const plan = (await planRes.json()) as {
        id: string
        missing: string[]
        encoding: string
      }
      expect(plan.encoding).toBe('zstd')
      expect(plan.missing).toHaveLength(5)

      // Bad SHA-256 rejected with 400
      const badPut = await app.request(`/otto/${plan.id}/core.patrimoine.csv`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ottoToken}`,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': '0'.repeat(64)
        },
        body: new Uint8Array(Bun.zstdCompressSync(patBytes))
      })
      expect(badPut.status).toBe(400)

      // PUT all 5 files (mix Zstd + uncompressed identity to verify both paths)
      for (const [name, raw, useIdentity] of [
        ['core.meta.json', meta1Bytes, true],
        ['core.patrimoine.csv', patBytes, false],
        ['core.baux.csv', bauxBytes, false],
        ['core.communes.csv', comBytes, false],
        ['core.prestations_travaux.csv', travBytes, false]
      ] as const) {
        const putRes = await app.request(`/otto/${plan.id}/${encodeURIComponent(name)}`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${ottoToken}`,
            ...(useIdentity ? {} : { 'Content-Encoding': 'zstd' }),
            'X-Content-SHA256': sha(raw)
          },
          body: useIdentity ? raw : new Uint8Array(Bun.zstdCompressSync(raw))
        })
        expect(putRes.status).toBe(204)
      }

      // COMMIT + idempotent retry
      const commitRes = await app.request(`/otto/${plan.id}/commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ottoToken}`,
          'Idempotency-Key': plan.id
        }
      })
      expect(commitRes.status).toBe(200)
      const firstCommit = await commitRes.json()
      expect(firstCommit).toMatchObject({
        snapshot_id: plan.id,
        mode: 'core',
        files_updated: 5,
        files_reused: 0,
        files_removed: 0
      })
      expect(firstCommit).not.toHaveProperty('build_id')
      expect(requestBuild).toHaveBeenCalledTimes(1)

      const retryCommit = await app.request(`/otto/${plan.id}/commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ottoToken}`,
          'Idempotency-Key': plan.id
        }
      })
      expect(retryCommit.status).toBe(200)
      expect(await retryCommit.json()).toEqual(firstCommit)
      expect(requestBuild).toHaveBeenCalledTimes(1)

      // Identical snapshot -> 204
      const unchangedPlan = await app.request('/otto', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          spec_version: '1.0',
          files: {
            'core.meta.json': {
              sha256: sha(meta1Bytes),
              bytes: meta1Bytes.byteLength
            },
            'core.patrimoine.csv': {
              sha256: sha(patBytes),
              bytes: patBytes.byteLength
            },
            'core.baux.csv': {
              sha256: sha(bauxBytes),
              bytes: bauxBytes.byteLength
            },
            'core.communes.csv': {
              sha256: sha(comBytes),
              bytes: comBytes.byteLength
            },
            'core.prestations_travaux.csv': {
              sha256: sha(travBytes),
              bytes: travBytes.byteLength
            }
          }
        })
      })
      expect(unchangedPlan.status).toBe(204)

      // Next snapshot without core.prestations_travaux.csv -> drops prestations_travaux atomically
      const meta2Bytes = enc(
        JSON.stringify({
          version_standard: '1.0',
          fuseau_horaire_iana: 'Europe/Paris',
          extractions: {
            'core.patrimoine.csv': '2026-12-02T06:00:00',
            'core.baux.csv': '2026-12-02T06:00:00',
            'core.communes.csv': '2026-12-02T06:00:00'
          }
        })
      )
      const nextPlanRes = await app.request('/otto', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          spec_version: '1.0',
          files: {
            'core.meta.json': {
              sha256: sha(meta2Bytes),
              bytes: meta2Bytes.byteLength
            },
            'core.patrimoine.csv': {
              sha256: sha(patBytes),
              bytes: patBytes.byteLength
            },
            'core.baux.csv': {
              sha256: sha(bauxBytes),
              bytes: bauxBytes.byteLength
            },
            'core.communes.csv': {
              sha256: sha(comBytes),
              bytes: comBytes.byteLength
            }
          }
        })
      })
      expect(nextPlanRes.status).toBe(201)
      const nextPlan = (await nextPlanRes.json()) as {
        id: string
        missing: string[]
      }
      expect(nextPlan.missing).toEqual(['core.meta.json'])
      await app.request(`/otto/${nextPlan.id}/core.meta.json`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ottoToken}`,
          'X-Content-SHA256': sha(meta2Bytes)
        },
        body: meta2Bytes
      })
      const nextCommit = await app.request(`/otto/${nextPlan.id}/commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ottoToken}`,
          'Idempotency-Key': nextPlan.id
        }
      })
      expect(nextCommit.status).toBe(200)
      expect(await nextCommit.json()).toMatchObject({ files_removed: 1 })
      expect(
        getKnowledgeCatalogSnapshot()
          .sources.map((s) => s.originalName)
          .toSorted()
      ).toEqual(['core.baux.csv', 'core.communes.csv', 'core.patrimoine.csv'])
    } finally {
      requestBuild.mockRestore()
    }
  })

  it('runs full E2E otto demo -> otto build -> otto push -> /otto -> pipeline -> ledger/tickets/timeline/bulk/profile/<session>', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pierre-otto-e2e-'))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (req) => app.fetch(req)
    })
    const requestBuild = spyOn(projectionModule, 'scheduleCorePostImport').mockResolvedValue()
    const carlSpy = spyOn(qualifyModel, 'qualifyMissingReclamations').mockResolvedValue(0)
    const marioSpy = spyOn(qualifyModel, 'qualifyMissingPrestationsTravaux').mockResolvedValue(0)
    try {
      const targetUrl = `http://127.0.0.1:${server.port}/otto`
      const demoDir = join(dir, 'demo')
      const builtZip = join(dir, 'built.zip')

      // 1. Real `otto demo` + `otto build` + `otto push`
      await runOtto(['demo', demoDir, '--date', '2026-12-02'])
      await runOtto(['build', demoDir, builtZip, '--date', '2026-12-02T06:00:00'])

      const first = await runOttoPush(builtZip, targetUrl, ottoToken)
      expect(first.pushed).toBe(true)
      expect(first.unchanged).toBe(false)
      expect(first.mode).toBe('core')
      expect(first.encoding).toBe('zstd')
      expect(first.filesSent).toBe(8)

      // 2. Second identical push -> 204 INCHANGÉ (0 bytes sent)
      const second = await runOttoPush(builtZip, targetUrl, ottoToken)
      expect(second.pushed).toBe(true)
      expect(second.unchanged).toBe(true)
      expect(second.filesSent).toBe(0)

      // 3. Zero duplicate knowledge_source_* tables for Core Data in datastore.sqlite
      const db = new Database(datastorePaths().database, { readonly: true })
      const dupTables = db
        .query<{ name: string }, []>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'knowledge_source_%'"
        )
        .all()
      expect(dupTables).toEqual([])
      expect(getDatastoreTables().tables.every((t) => t.exists)).toBe(true)

      // 4. Operational APIs: ledger, movements, tickets, timeline, bulk preview
      const ledger = listLedgerBalances({ limit: 5, offset: 0, filters: {} })
      expect(ledger.meta.total).toBeGreaterThan(0)
      const debtor = ledger.data[0]!
      const idBail = String(debtor['id_bail'])
      expect(idBail).toBeTruthy()
      expect(Number(debtor['solde_locataire'])).toBeGreaterThan(0)
      expect(debtor['nom_commune']).toBeTruthy()

      const movements = listLedgerMovements(idBail)
      expect(movements.meta.total).toBeGreaterThan(0)
      expect(movements.data[0]).toHaveProperty('variation_dette_ttc_en_euros')

      const tickets = listTickets({
        ...TicketsPaginationQuerySchema.parse({ limit: 5 }),
        filters: {}
      })
      expect(tickets.meta.total).toBeGreaterThan(0)
      expect(tickets.data[0]).toHaveProperty('pierre_adresse')
      expect(tickets.data[0]).toHaveProperty('pierre_ville')

      const tl = getTimeline(db, {
        anchor: { type: 'bail', id: idBail },
        includeLedger: true
      })
      expect(tl?.cible).toEqual({ type: 'bail', id: idBail })
      expect(tl?.bail?.finances?.solde_exigible_en_euros).toBeGreaterThan(0)
      expect(tl?.evenements.length).toBeGreaterThan(0)
      db.close()

      const bulkPreview = previewQuery({
        definition: {
          source: 'ecritures_locataires',
          bucketId: 'Non traités',
          delivery: {
            kind: 'fallback',
            steps: [
              {
                medium: 'email',
                action: 'Envoyer un e-mail de relance',
                subject: 'Relance {{id_bail}}',
                body: 'Solde {{solde}}',
                placeholderBindings: {
                  id_bail: 'id_bail',
                  solde: 'solde_locataire'
                }
              }
            ]
          },
          notifyManager: false,
          requiredBuckets: [],
          requiredActions: [],
          requiredTags: [],
          excludedTags: []
        }
      })
      expect(bulkPreview.totals.total).toBeGreaterThan(0)

      // 5. Ensure lazy internal projection builds a 0-PII SQLite DB and formats <session>
      const proj = await projectionModule.ensureKnowledgeProjection({
        projectionKey: 'view-otto-e2e',
        includeRecords: true,
        allowedActivitesModules: ['reclamations', 'impayes', 'bail'],
        includeReference: false,
        visibilities: ['public', 'internal'],
        restrictedSourceIds: []
      })

      const profileDb = new Database(proj.dbPath, { readonly: true })
      const bauxCols = profileDb
        .query<{ name: string }, []>('PRAGMA table_info("baux")')
        .all()
        .map((c) => c.name)
      expect(bauxCols).toContain('id_bail')
      expect(bauxCols).not.toContain('emails_titulaires')
      expect(bauxCols).not.toContain('telephones_titulaires')
      expect(bauxCols).not.toContain('noms_titulaires')
      const comCount = profileDb
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM communes')
        .get()!.n
      expect(comCount).toBeGreaterThan(0)
      profileDb.close()

      const sessionXml = formatSessionBlock(
        proj.tableNames,
        undefined,
        new Date('2026-12-02T08:00:00Z')
      )
      expect(sessionXml).toContain('<session>')
      expect(sessionXml).toContain('Date et heure courantes (Europe/Paris) : 2026-12-02T09:00:00')
      expect(sessionXml).toContain('2026-12-02T06:00:00')
      expect(sessionXml).not.toContain('version_standard')
    } finally {
      carlSpy.mockRestore()
      marioSpy.mockRestore()
      requestBuild.mockRestore()
      await server.stop(true)
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
