import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCli } from './cli'
import { formatPullReport, pullBundle } from './pull'

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

async function buildMockOttoSqlite(
  dir: string,
  options: {
    etag: string
    erpDateRef: string
    docs: Array<{ id: string; filename: string; bytes: Uint8Array }>
  }
): Promise<Uint8Array> {
  const path = join(dir, `mock-${options.etag}.sqlite`)
  const db = new Database(path, { create: true })
  try {
    db.run(
      `CREATE TABLE "_otto_meta" (
        erp_date_ref TEXT,
        generated_at TEXT NOT NULL,
        core_fp TEXT NOT NULL,
        etag TEXT NOT NULL,
        spec_version TEXT NOT NULL
      )`
    )
    db.run(`INSERT INTO "_otto_meta" VALUES (?, '2026-06-10T10:00:00Z', 'corefp', ?, '1.0')`, [
      options.erpDateRef,
      options.etag
    ])
    db.run(
      `CREATE TABLE "documents" (
        id_document TEXT PRIMARY KEY NOT NULL,
        nom_fichier TEXT NOT NULL,
        taille_octets INTEGER NOT NULL,
        sha256 TEXT NOT NULL
      )`
    )
    for (const doc of options.docs) {
      db.run('INSERT INTO "documents" VALUES (?, ?, ?, ?)', [
        doc.id,
        doc.filename,
        doc.bytes.byteLength,
        sha256Hex(doc.bytes)
      ])
    }
    db.run('PRAGMA journal_mode = DELETE')
  } finally {
    db.close()
  }
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer())
  await rm(path, { force: true })
  return bytes
}

describe('otto pull (GET /otto/db + ETag/304 + <base>.documents/)', () => {
  let workDir: string

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'otto-pull-test-'))
  })

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  it('rejects non-.sqlite output path with exit code 2', async () => {
    let stderr = ''
    const code = await runCli(['pull', 'https://ia.bailleur.fr/otto', join(workDir, 'export')], {
      env: { OTTO_TOKEN: 'tok', OTTO_NO_UPDATE_CHECK: '1' },
      stdout: () => {},
      stderr: (t) => {
        stderr += t
      }
    })
    expect(code).toBe(2)
    expect(stderr).toContain('.sqlite')
  })

  it('downloads Zstd-compressed /db, syncs Windows-safe documents, auto-repairs on 304, and prunes orphans', async () => {
    const pdf1 = new TextEncoder().encode('%PDF-1.4 doc one')
    const pdf2 = new TextEncoder().encode('%PDF-1.4 doc two')
    const dbV1 = await buildMockOttoSqlite(workDir, {
      etag: 'etag_v1_000000000000000000000001',
      erpDateRef: '2026-06-10',
      docs: [
        { id: 'doc-1', filename: 'relance:2026?.pdf', bytes: pdf1 },
        { id: 'doc-2', filename: 'attestation.pdf', bytes: pdf2 }
      ]
    })
    const dbV2 = await buildMockOttoSqlite(workDir, {
      etag: 'etag_v2_000000000000000000000002',
      erpDateRef: '2026-06-11',
      docs: [{ id: 'doc-1', filename: 'relance:2026?.pdf', bytes: pdf1 }]
    })

    let currentVersion: 1 | 2 = 1
    let dbDownloads = 0
    let docDownloads = 0

    async function mockFetch(input: string, init?: RequestInit): Promise<Response> {
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer secret-token')
      const url = new URL(input)

      if (url.pathname === '/otto/db') {
        const expectedEtag =
          currentVersion === 1
            ? 'etag_v1_000000000000000000000001'
            : 'etag_v2_000000000000000000000002'
        if (headers.get('if-none-match') === `"${expectedEtag}"`) {
          return new Response(null, { status: 304, headers: { ETag: `"${expectedEtag}"` } })
        }
        dbDownloads += 1
        const payload = currentVersion === 1 ? dbV1 : dbV2
        // Return Zstd-compressed bytes to test magic sniffing (simulates raw mock Response)
        return new Response(new Uint8Array(Bun.zstdCompressSync(payload)), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.sqlite3',
            'Content-Encoding': 'zstd',
            ETag: `"${expectedEtag}"`
          }
        })
      }

      if (url.pathname === '/otto/documents/doc-1/content') {
        docDownloads += 1
        return new Response(pdf1, { status: 200 })
      }
      if (url.pathname === '/otto/documents/doc-2/content') {
        docDownloads += 1
        return new Response(pdf2, { status: 200 })
      }
      return new Response('not found', { status: 404 })
    }

    const sqlitePath = join(workDir, 'pierre.sqlite')
    const docsDir = join(workDir, 'pierre.documents')

    // 1. Initial pull via CLI --json
    let stdout = ''
    const code = await runCli(['pull', 'https://ia.bailleur.fr/otto', sqlitePath, '--json'], {
      env: { OTTO_TOKEN: 'secret-token', OTTO_NO_UPDATE_CHECK: '1' },
      stdout: (t) => {
        stdout += t
      },
      stderr: () => {},
      pullDeps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(code).toBe(0)
    const r1 = JSON.parse(stdout) as Awaited<ReturnType<typeof pullBundle>>
    expect(r1).toEqual({
      sqlite: sqlitePath,
      documentsDir: docsDir,
      unchanged: false,
      etag: 'etag_v1_000000000000000000000001',
      erpDateRef: '2026-06-10',
      documentsDownloaded: 2,
      documentsReused: 0,
      documentsPruned: 0
    })
    expect(dbDownloads).toBe(1)
    expect(docDownloads).toBe(2)
    // Windows-safe filename sanitization (: and ? replaced with _)
    const doc1Path = join(docsDir, 'doc-1_relance_2026_.pdf')
    const doc2Path = join(docsDir, 'doc-2_attestation.pdf')
    expect(new Uint8Array(await Bun.file(doc1Path).arrayBuffer())).toEqual(pdf1)
    expect(new Uint8Array(await Bun.file(doc2Path).arrayBuffer())).toEqual(pdf2)

    // 2. Delete one local document, pull again -> 304 on /db, auto-repairs missing doc-2!
    await rm(doc2Path)
    const r2 = await pullBundle('https://ia.bailleur.fr/otto', sqlitePath, {
      env: { OTTO_TOKEN: 'secret-token' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(r2.unchanged).toBe(true)
    expect(r2.documentsReused).toBe(1)
    expect(r2.documentsDownloaded).toBe(1)
    expect(r2.documentsPruned).toBe(0)
    expect(dbDownloads).toBe(1)
    expect(docDownloads).toBe(3)
    expect(existsSync(doc2Path)).toBe(true)
    expect(formatPullReport(r2)).toContain('INCHANGÉ')

    // 3. Server moves to v2 (doc-2 removed) -> downloads new sqlite, reuses doc-1, prunes doc-2!
    currentVersion = 2
    const r3 = await pullBundle('https://ia.bailleur.fr/otto', sqlitePath, {
      env: { OTTO_TOKEN: 'secret-token' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(r3.unchanged).toBe(false)
    expect(r3.etag).toBe('etag_v2_000000000000000000000002')
    expect(r3.erpDateRef).toBe('2026-06-11')
    expect(r3.documentsDownloaded).toBe(0)
    expect(r3.documentsReused).toBe(1)
    expect(r3.documentsPruned).toBe(1)
    expect(existsSync(doc2Path)).toBe(false)

    // 4. --no-documents skips document directory altogether
    const noDocSqlite = join(workDir, 'nodoc.sqlite')
    const r4 = await pullBundle('https://ia.bailleur.fr/otto', noDocSqlite, {
      noDocuments: true,
      env: { OTTO_TOKEN: 'secret-token' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(r4.documentsDir).toBeNull()
    expect(r4.documentsDownloaded).toBe(0)
    expect(existsSync(join(workDir, 'nodoc.documents'))).toBe(false)
  })

  it('rejects non-SQLite response payload from /db without touching existing mirror', async () => {
    const sqlitePath = join(workDir, 'safe.sqlite')
    await expect(
      pullBundle('https://ia.bailleur.fr/otto', sqlitePath, {
        env: { OTTO_TOKEN: 'tok' },
        deps: {
          fetch: async () => new Response('<html>502 proxy error</html>', { status: 200 }),
          sleep: async () => {}
        }
      })
    ).rejects.toThrow(/SQLite attendu/)
    expect(existsSync(sqlitePath)).toBe(false)
  })
})
