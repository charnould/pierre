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
import { BASE_CORE_CSVS, buildCoreSqliteBytes } from '../../../helpers/core-sqlite'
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

function sha256(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

let ottoToken = ''
let pullOnlyToken = ''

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
    ottoToken = createOttoToken('Test receiver', 'all').token
    pullOnlyToken = createOttoToken('Pull only', 'pull').token
  }
})

beforeEach(() => {
  const db = new Database(datastorePaths().database)
  db.run('DELETE FROM knowledge_records')
  db.run('DELETE FROM lease_balances')
  db.run('DELETE FROM contacts')
  db.run("DELETE FROM settings WHERE key IN ('otto/core_meta', 'otto/core_sha256')")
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

describe('/otto inbound (HEAD/PUT /core & GET/PUT /files)', () => {
  it('enforces Bearer OTTO_TOKEN and push scope on inbound routes', async () => {
    const form = new FormData()
    form.set('files[]', new File(['# Note'], 'Note.md'))
    const knowRes = await app.request('/knowledge/sources', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ottoToken}` },
      body: form
    })
    expect(knowRes.status).toBe(401)

    expect((await app.request('/otto/core', { method: 'HEAD' })).status).toBe(401)
    expect(
      (
        await app.request('/otto/core', {
          method: 'HEAD',
          headers: { Authorization: 'Bearer wrong' }
        })
      ).status
    ).toBe(401)
    expect(
      (
        await app.request('/otto/core', {
          method: 'HEAD',
          headers: { Authorization: `Bearer ${pullOnlyToken}` }
        })
      ).status
    ).toBe(403)
    expect(
      (
        await app.request('/otto/files', {
          method: 'GET',
          headers: { Authorization: `Bearer ${pullOnlyToken}` }
        })
      ).status
    ).toBe(403)
  })

  it('ingests annex files via otto push (GET /files -> PUT /files/:name Zstd), deduplicates via SHA-256, and preserves visibility', async () => {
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
      expect(second.filesReused).toBe(2)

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

  it('handles HEAD/PUT /otto/core atomically, rejects bad digests, views/triggers, and oversized Zstd FCS before decompression', async () => {
    const requestBuild = spyOn(projectionModule, 'scheduleCorePostImport').mockResolvedValue()
    try {
      const auth = { Authorization: `Bearer ${ottoToken}` }

      // No Core Data yet -> HEAD 404
      expect((await app.request('/otto/core', { method: 'HEAD', headers: auth })).status).toBe(404)

      // Crafted Zstd frame declaring Frame_Content_Size = 600 MiB (> 512 MiB) -> 413 before allocation
      const hugeFcsFrame = new Uint8Array(9)
      hugeFcsFrame.set([0x28, 0xb5, 0x2f, 0xfd, 0xa0], 0) // magic + FHD: fcsFlag=2 (4B), singleSegment=1
      new DataView(hugeFcsFrame.buffer).setUint32(5, 600 * 1024 * 1024, true)
      const bombRes = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': 'a'.repeat(64)
        },
        body: hugeFcsFrame
      })
      expect(bombRes.status).toBe(413)

      // Reject Zstd frame without Frame_Content_Size (fcsFlag=0, singleSegment=0)
      const noFcsFrame = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00, 0x01])
      const noFcsRes = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': 'a'.repeat(64)
        },
        body: noFcsFrame
      })
      expect(noFcsRes.status).toBe(400)

      // Reject unsupported encoding (gzip)
      const gzipRes = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'gzip',
          'X-Content-SHA256': 'a'.repeat(64)
        },
        body: new Uint8Array([1, 2, 3])
      })
      expect(gzipRes.status).toBe(400)

      // Reject SQLite containing a VIEW or TRIGGER
      const withView = buildCoreSqliteBytes(BASE_CORE_CSVS, {
        extraSql: ['CREATE VIEW evil_view AS SELECT * FROM baux']
      })
      const viewRes = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'X-Content-SHA256': sha256(withView)
        },
        body: new Uint8Array(withView)
      })
      expect(viewRes.status).toBe(400)

      // Valid snapshot with prestations_travaux
      const snap1 = buildCoreSqliteBytes({
        ...BASE_CORE_CSVS,
        'core.prestations_travaux.csv':
          'id_prestation,id_commande,commande_emise_le\nTRV-1-01,TRV-1,2026-11-01\n'
      })
      const sha1 = sha256(snap1)

      // Bad SHA-256 -> 400
      const badSha = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': '0'.repeat(64)
        },
        body: new Uint8Array(Bun.zstdCompressSync(snap1))
      })
      expect(badSha.status).toBe(400)

      // Good PUT (zstd) -> 200
      const put1 = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': sha1
        },
        body: new Uint8Array(Bun.zstdCompressSync(snap1))
      })
      expect(put1.status).toBe(200)
      expect(await put1.json()).toEqual({
        data: {
          tables: ['patrimoine', 'baux', 'communes', 'prestations_travaux'],
          changed: true
        }
      })
      expect(requestBuild).toHaveBeenCalledTimes(1)

      // HEAD /otto/core returns ETag matching sha1
      const head1 = await app.request('/otto/core', { method: 'HEAD', headers: auth })
      expect(head1.status).toBe(200)
      expect(head1.headers.get('etag')).toBe(`"${sha1}"`)

      // Re-PUT identical bytes -> 204 (no rebuild)
      const putDup = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'X-Content-SHA256': sha1
        },
        body: new Uint8Array(snap1)
      })
      expect(putDup.status).toBe(204)
      expect(requestBuild).toHaveBeenCalledTimes(1)

      // Next snapshot without prestations_travaux -> drops table atomically
      const snap2 = buildCoreSqliteBytes(BASE_CORE_CSVS)
      const put2 = await app.request('/otto/core', {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': sha256(snap2)
        },
        body: new Uint8Array(Bun.zstdCompressSync(snap2))
      })
      expect(put2.status).toBe(200)
      expect(
        getKnowledgeCatalogSnapshot()
          .sources.map((s) => s.originalName)
          .toSorted()
      ).toEqual(['core.baux.csv', 'core.communes.csv', 'core.patrimoine.csv'])
    } finally {
      requestBuild.mockRestore()
    }
  })

  it('runs full E2E otto demo -> otto build (.sqlite) -> otto push -> /otto/core -> ledger/tickets/timeline/bulk/projection', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pierre-otto-e2e-'))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (req) => app.fetch(req)
    })
    const requestBuild = spyOn(projectionModule, 'scheduleCorePostImport').mockResolvedValue()
    const carlSpy = spyOn(qualifyModel, 'qualifyMissing').mockResolvedValue(0)
    try {
      const targetUrl = `http://127.0.0.1:${server.port}/otto`
      const demoDir = join(dir, 'demo')
      const builtSqlite = join(dir, 'built.sqlite')

      // 1. Real `otto demo` + `otto build` (.sqlite) + `otto push`
      await runOtto(['demo', demoDir, '--date', '2026-12-02'])
      await runOtto(['build', demoDir, builtSqlite, '--date', '2026-12-02T06:00:00'])

      const first = await runOttoPush(builtSqlite, targetUrl, ottoToken)
      expect(first.pushed).toBe(true)
      expect(first.unchanged).toBe(false)
      expect(first.mode).toBe('core')
      expect(first.encoding).toBe('zstd')
      expect(first.filesSent).toBe(1)

      // 2. Second identical push -> HEAD ETag hit (0 bytes sent)
      const second = await runOttoPush(builtSqlite, targetUrl, ottoToken)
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
      requestBuild.mockRestore()
      await server.stop(true)
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
