import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CONTRACT_BY_TABLE, CORE_DATA_SPEC_VERSION, type DatastoreTable } from '../shared/core-data'
import { type Row } from '../shared/csv'
import { type BundleData, type TableData, writeBundle } from './bundle'
import { buildCommunesTuples } from './communes'
import { generateCoreData, writeCoreData } from './demo'
import {
  formatPushReport,
  normalizePushUrl,
  pushBundle,
  type PushEncoding,
  resolveAuthToken
} from './push'
import { sha256Bytes } from './update'

type MockReceiverOptions = {
  encoding?: PushEncoding
  expectedToken?: string | null
}

function startMockReceiver(options: MockReceiverOptions = {}) {
  const encoding = options.encoding ?? 'zstd'
  const storedByHash = new Map<string, Uint8Array>()
  let lastSnapshot: Record<string, string> | null = null
  const sessions = new Map<
    string,
    {
      files: Record<string, { sha256: string; bytes: number }>
      received: Set<string>
    }
  >()
  const log: Array<{
    method: string
    path: string
    contentType: string | null
    encoding: string | null
    auth: string | null
  }> = []
  let seq = 1

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      const auth = req.headers.get('authorization')
      log.push({
        method: req.method,
        path: url.pathname,
        contentType: req.headers.get('content-type'),
        encoding: req.headers.get('content-encoding'),
        auth
      })

      if (options.expectedToken !== undefined) {
        const expected = options.expectedToken ? `Bearer ${options.expectedToken}` : null
        if (auth !== expected) {
          return new Response('unauthorized', { status: 401 })
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/core-data') {
        const body = (await req.json()) as {
          spec_version: string
          files: Record<string, { sha256: string; bytes: number }>
        }
        const incomingHashes = Object.fromEntries(
          Object.entries(body.files).map(([name, meta]) => [name, meta.sha256])
        )
        if (
          lastSnapshot &&
          Object.keys(lastSnapshot).length === Object.keys(incomingHashes).length &&
          Object.entries(incomingHashes).every(([name, hash]) => lastSnapshot![name] === hash)
        ) {
          return new Response(null, { status: 304 })
        }

        const id = `push_${seq++}`
        const missing = Object.entries(body.files)
          .filter(([, meta]) => !storedByHash.has(meta.sha256))
          .map(([name]) => name)
        sessions.set(id, { files: body.files, received: new Set() })
        return Response.json({ id, missing, encoding }, { status: 201 })
      }

      const putMatch = /^\/api\/core-data\/([^/]+)\/([^/]+)$/u.exec(url.pathname)
      if (req.method === 'PUT' && putMatch) {
        const id = decodeURIComponent(putMatch[1]!)
        const filename = decodeURIComponent(putMatch[2]!)
        const session = sessions.get(id)
        const expected = session?.files[filename]
        if (!session || !expected) return new Response('unknown session/file', { status: 404 })

        const wire = new Uint8Array(await req.arrayBuffer())
        const contentEncoding = req.headers.get('content-encoding')
        let raw: Uint8Array
        if (contentEncoding === 'zstd') {
          raw = new Uint8Array(Bun.zstdDecompressSync(wire))
        } else if (contentEncoding === 'gzip') {
          raw = new Uint8Array(Bun.gunzipSync(wire))
        } else {
          raw = wire
        }

        const headerHash = req.headers.get('x-content-sha256')
        const actualHash = sha256Bytes(raw)
        if (headerHash !== expected.sha256 || actualHash !== expected.sha256) {
          return new Response('digest mismatch', { status: 400 })
        }
        storedByHash.set(actualHash, raw)
        session.received.add(filename)
        return new Response(null, { status: 204 })
      }

      const commitMatch = /^\/api\/core-data\/([^/]+)\/commit$/u.exec(url.pathname)
      if (req.method === 'POST' && commitMatch) {
        const id = decodeURIComponent(commitMatch[1]!)
        const session = sessions.get(id)
        if (!session) return new Response('unknown session', { status: 404 })
        if (req.headers.get('idempotency-key') !== id) {
          return new Response('missing idempotency-key', { status: 400 })
        }
        lastSnapshot = Object.fromEntries(
          Object.entries(session.files).map(([name, meta]) => [name, meta.sha256])
        )
        return Response.json(
          {
            snapshot_id: id,
            tables_updated: session.received.size,
            tables_reused: Object.keys(session.files).length - session.received.size
          },
          { status: 200 }
        )
      }

      return new Response('not found', { status: 404 })
    }
  })

  return {
    url: `http://127.0.0.1:${server.port}/api/core-data`,
    log,
    storedByHash,
    stop: () => server.stop(true)
  }
}

function makeMinimalBundle(stamp: string): BundleData {
  const tables = new Map<DatastoreTable, TableData>()
  const communesCols = CONTRACT_BY_TABLE.get('communes')!.columns.map((c) => c.name)
  const patCols = CONTRACT_BY_TABLE.get('patrimoine')!.columns.map((c) => c.name)
  const bauxCols = CONTRACT_BY_TABLE.get('baux')!.columns.map((c) => c.name)

  function blankRow(cols: readonly string[], values: Row): string[] {
    return cols.map((c) => values[c] ?? '')
  }

  tables.set('communes', {
    columns: communesCols,
    rows: buildCommunesTuples(['21231'])
  })
  tables.set('patrimoine', {
    columns: patCols,
    rows: [
      blankRow(patCols, {
        id_lot: 'LOT-1',
        id_bail_occupant: 'BAIL-1',
        statut_patrimonial: 'en_exploitation',
        nature_du_lot: 'logement',
        adresse_voie: '1 rue de Test',
        code_commune_insee: '21231',
        batiment: 'Immeuble Test',
        nombre_de_pieces: '3',
        surface_en_m2: '65.5',
        loyer_mensuel_hors_charges_en_euros: '450',
        charges_mensuelles_en_euros: '80'
      })
    ]
  })
  tables.set('baux', {
    columns: bauxCols,
    rows: [
      blankRow(bauxCols, {
        id_bail: 'BAIL-1',
        id_client: 'CLI-1',
        id_lot_principal: 'LOT-1',
        type_titulaire: 'personne_physique',
        noms_titulaires: 'DUPONT Jean',
        debut_bail_le: '2024-01-01'
      })
    ]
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

describe('sécurité URL et authentification push', () => {
  it('exige HTTPS hors loopback et refuse les identifiants dans l’URL', () => {
    expect(normalizePushUrl('https://agent.bailleur.fr/api/core-data/')).toBe(
      'https://agent.bailleur.fr/api/core-data'
    )
    expect(normalizePushUrl('http://127.0.0.1:8080/api/core-data/')).toBe(
      'http://127.0.0.1:8080/api/core-data'
    )
    expect(normalizePushUrl('http://localhost:3000/push')).toBe('http://localhost:3000/push')
    expect(normalizePushUrl('http://[::1]:3000/push')).toBe('http://[::1]:3000/push')

    expect(() => normalizePushUrl('http://agent.bailleur.fr/api/core-data')).toThrow(/HTTPS/)
    expect(() => normalizePushUrl('ftp://agent.bailleur.fr/core-data')).toThrow(/HTTPS/)
    expect(() => normalizePushUrl('https://user:pass@agent.bailleur.fr/push')).toThrow(
      /Identifiants/
    )
    expect(() => normalizePushUrl('not-a-url')).toThrow(/URL invalide/)
  })

  it('résout OTTO_TOKEN, OTTO_TOKEN_FILE, absence et conflit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-token-'))
    try {
      expect(await resolveAuthToken({})).toBeNull()
      expect(await resolveAuthToken({ OTTO_TOKEN: '  secret-123 \n' })).toBe('secret-123')
      await expect(resolveAuthToken({ OTTO_TOKEN: '   ' })).rejects.toThrow(/vide/)

      const tokenFile = join(dir, 'token.txt')
      await Bun.write(tokenFile, 'file-secret-456\n')
      expect(await resolveAuthToken({ OTTO_TOKEN_FILE: tokenFile })).toBe('file-secret-456')

      await expect(
        resolveAuthToken({ OTTO_TOKEN: 'a', OTTO_TOKEN_FILE: tokenFile })
      ).rejects.toThrow(/pas les deux/)

      await expect(resolveAuthToken({ OTTO_TOKEN_FILE: join(dir, 'absent.txt') })).rejects.toThrow(
        /Impossible de lire/
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('protocole ouvert PLAN -> PUT (zstd/gzip) -> COMMIT', () => {
  it('pousse en zstd depuis dossier, .zip et .sqlite avec hashes canoniques identiques, déduplique partiellement puis 304', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-'))
    const receiver = startMockReceiver({
      encoding: 'zstd',
      expectedToken: 'tok-abc'
    })
    try {
      const bundleV1 = makeMinimalBundle('2026-12-02T06:00:00')
      const dirPath = join(dir, 'bundle-dir')
      const zipPath = join(dir, 'bundle.zip')
      const sqlitePath = join(dir, 'bundle.sqlite')
      await writeBundle(dirPath, bundleV1)
      await writeBundle(zipPath, bundleV1)
      await writeBundle(sqlitePath, bundleV1)

      // 1. Premier push depuis dossier -> 4 fichiers envoyés en zstd + COMMIT
      const first = await pushBundle(dirPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(first.pushed).toBe(true)
      expect(first.unchanged).toBe(false)
      expect(first.encoding).toBe('zstd')
      expect(first.filesSent).toBe(4)
      expect(first.filesReused).toBe(0)
      expect(first.wireBytes).toBeGreaterThan(0)
      expect(first.serverResponse).toEqual({
        snapshot_id: 'push_1',
        tables_updated: 4,
        tables_reused: 0
      })
      expect(
        receiver.log.some((entry) => entry.method === 'PUT' && entry.encoding === 'zstd')
      ).toBe(true)

      // 2. Même contenu depuis .zip -> 304 Not Modified (0 fichier envoyé)
      const secondZip = await pushBundle(zipPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(secondZip.pushed).toBe(true)
      expect(secondZip.unchanged).toBe(true)
      expect(secondZip.filesSent).toBe(0)
      expect(secondZip.filesReused).toBe(4)
      expect(secondZip.wireBytes).toBe(0)
      expect(formatPushReport(secondZip)).toContain('INCHANGÉ')

      // 3. Même contenu depuis .sqlite -> 304 Not Modified (hashes canoniques identiques)
      const thirdSqlite = await pushBundle(sqlitePath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(thirdSqlite.pushed).toBe(true)
      expect(thirdSqlite.unchanged).toBe(true)
      expect(thirdSqlite.filesSent).toBe(0)
      expect(thirdSqlite.filesReused).toBe(4)

      // 4. Seul core.meta.json change (horodatage d’extraction) -> 1 seul fichier envoyé, 3 réutilisés
      const dirPathV2 = join(dir, 'bundle-dir-v2')
      await writeBundle(dirPathV2, makeMinimalBundle('2026-12-03T06:00:00'))
      const fourth = await pushBundle(dirPathV2, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(fourth.pushed).toBe(true)
      expect(fourth.unchanged).toBe(false)
      expect(fourth.filesSent).toBe(1)
      expect(fourth.filesReused).toBe(3)
      expect(
        receiver.log.some(
          (entry) =>
            entry.method === 'PUT' &&
            entry.path.endsWith('/core.meta.json') &&
            entry.contentType === 'application/json; charset=utf-8'
        )
      ).toBe(true)
      expect(
        receiver.log.some(
          (entry) =>
            entry.method === 'PUT' &&
            entry.path.endsWith('/core.patrimoine.csv') &&
            entry.contentType === 'text/csv; charset=utf-8'
        )
      ).toBe(true)
      expect(fourth.serverResponse).toEqual({
        snapshot_id: 'push_2',
        tables_updated: 1,
        tables_reused: 3
      })
      expect(formatPushReport(fourth)).toContain('POUSSÉ (zstd)')
    } finally {
      await receiver.stop()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('supporte le repli gzip et l’envoi sans jeton Authorization', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-gzip-'))
    const receiver = startMockReceiver({
      encoding: 'gzip',
      expectedToken: null
    })
    try {
      const zipPath = join(dir, 'demo.zip')
      await writeCoreData(zipPath, generateCoreData('2026-12-02'))

      const result = await pushBundle(zipPath, receiver.url, { env: {} })
      expect(result.pushed).toBe(true)
      expect(result.encoding).toBe('gzip')
      expect(result.filesSent).toBe(8)
      expect(result.wireBytes).toBeLessThan(result.rawBytes)
      expect(receiver.log.every((entry) => entry.auth === null)).toBe(true)
      expect(
        receiver.log.some((entry) => entry.method === 'PUT' && entry.encoding === 'gzip')
      ).toBe(true)
    } finally {
      await receiver.stop()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('gatekeeper local : bloque sur ERROR (ou WARNING avec --strict) avec 0 appel HTTP', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-gate-'))
    let fetchCalls = 0
    async function spyFetch(): Promise<Response> {
      fetchCalls++
      return new Response(null, { status: 204 })
    }
    try {
      // Lot avec BOM UTF-8 (ERROR)
      const badDir = join(dir, 'bad')
      await writeBundle(badDir, makeMinimalBundle('2026-12-02T06:00:00'))
      const metaPath = join(badDir, 'core.meta.json')
      await Bun.write(metaPath, `\uFEFF${await Bun.file(metaPath).text()}`)

      const blockedErr = await pushBundle(badDir, 'https://agent.exemple.fr/api/core-data', {
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(blockedErr.pushed).toBe(false)
      expect(blockedErr.report?.summary.errors).toBeGreaterThan(0)
      expect(fetchCalls).toBe(0)
      expect(formatPushReport(blockedErr)).toContain('BLOQUÉ')

      // Lot avec WARNING uniquement (dpe_realise_le sans classe_dpe) -> bloqué uniquement avec --strict
      const warnDir = join(dir, 'warn')
      const warnBundle = makeMinimalBundle('2026-12-02T06:00:00')
      const pat = warnBundle.tables.get('patrimoine')!
      const dpeIdx = pat.columns.indexOf('dpe_realise_le')
      ;(pat.rows[0] as string[])[dpeIdx] = '2025-01-10'
      await writeBundle(warnDir, warnBundle)

      const blockedStrict = await pushBundle(warnDir, 'https://agent.exemple.fr/api/core-data', {
        strict: true,
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(blockedStrict.pushed).toBe(false)
      expect(blockedStrict.report?.summary.warnings).toBeGreaterThan(0)
      expect(fetchCalls).toBe(0)

      // Sans --strict, le lot passe le gatekeeper et atteint le réseau
      const allowedNonStrict = await pushBundle(warnDir, 'https://agent.exemple.fr/api/core-data', {
        strict: false,
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(allowedNonStrict.pushed).toBe(true)
      expect(fetchCalls).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('réessaie sur 503 / erreur réseau, mais échoue immédiatement sans retry sur 401 et 413', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-retry-'))
    try {
      const bundleDir = join(dir, 'ok')
      await writeBundle(bundleDir, makeMinimalBundle('2026-12-02T06:00:00'))

      // Retry 503 -> erreur réseau -> 204
      let attempts = 0
      const sleeps: number[] = []
      const res = await pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
        env: {},
        deps: {
          sleep: async (ms) => {
            sleeps.push(ms)
          },
          fetch: async () => {
            attempts++
            if (attempts === 1) return new Response('unavailable', { status: 503 })
            if (attempts === 2) throw new TypeError('connection reset')
            return new Response(null, { status: 204 })
          }
        }
      })
      expect(res.pushed).toBe(true)
      expect(res.unchanged).toBe(true)
      expect(attempts).toBe(3)
      expect(sleeps).toEqual([1_000, 3_000])

      // 401 : aucun retry
      let calls401 = 0
      await expect(
        pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
          env: {},
          deps: {
            sleep: async () => {},
            fetch: async () => {
              calls401++
              return new Response('bad token', { status: 401 })
            }
          }
        })
      ).rejects.toThrow(/HTTP 401/)
      expect(calls401).toBe(1)

      // 413 : aucun retry
      let calls413 = 0
      await expect(
        pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
          env: {},
          deps: {
            sleep: async () => {},
            fetch: async () => {
              calls413++
              return new Response('payload too large', { status: 413 })
            }
          }
        })
      ).rejects.toThrow(/HTTP 413/)
      expect(calls413).toBe(1)

      // CRLF dans un fichier produit le même hash que LF
      const crlfDir = join(dir, 'crlf')
      await writeBundle(crlfDir, makeMinimalBundle('2026-12-02T06:00:00'))
      const metaRaw = await Bun.file(join(crlfDir, 'core.meta.json')).text()
      await Bun.write(join(crlfDir, 'core.meta.json'), metaRaw.replaceAll('\n', '\r\n'))
      const receiver = startMockReceiver()
      try {
        await pushBundle(bundleDir, receiver.url, { env: {} })
        const crlfPush = await pushBundle(crlfDir, receiver.url, { env: {} })
        expect(crlfPush.unchanged).toBe(true)
        expect(crlfPush.filesSent).toBe(0)
      } finally {
        await receiver.stop()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('gère encoding=identity, missing=[], HTTP 204, query/fragment refusés et réponses PLAN/PUT/COMMIT invalides', async () => {
    expect(() => normalizePushUrl('https://agent.bailleur.fr/push?x=1')).toThrow(/query/)
    expect(() => normalizePushUrl('https://agent.bailleur.fr/push#frag')).toThrow(/fragment/)

    const dir = await mkdtemp(join(tmpdir(), 'otto-push-edge-'))
    try {
      const bundleDir = join(dir, 'lot')
      await writeBundle(bundleDir, makeMinimalBundle('2026-12-02T06:00:00'))

      // identity + missing: [] + COMMIT corps vide
      const calls: string[] = []
      const resEmpty = await pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
        env: {},
        deps: {
          fetch: async (url, init) => {
            calls.push(`${init?.method} ${url}`)
            if (url.endsWith('/commit')) return new Response('', { status: 200 })
            return Response.json(
              { id: 'sess_1', missing: [], encoding: 'identity' },
              { status: 200 }
            )
          }
        }
      })
      expect(resEmpty.pushed).toBe(true)
      expect(resEmpty.filesSent).toBe(0)
      expect(resEmpty.filesReused).toBe(4)
      expect(resEmpty.encoding).toBe('identity')
      expect(calls).toHaveLength(2)

      // PLAN invalide : traversal dans id, fichier inconnu dans missing, encodage inconnu, non-JSON
      for (const badBody of [
        JSON.stringify({ id: '../evil', missing: [] }),
        JSON.stringify({ id: 's1', missing: ['evil.csv'] }),
        JSON.stringify({ id: 's1', missing: [], encoding: 'brotli' }),
        'not-json'
      ]) {
        await expect(
          pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
            env: {},
            deps: { fetch: async () => new Response(badBody, { status: 200 }) }
          })
        ).rejects.toThrow()
      }

      // PUT refusé (400) puis COMMIT refusé (500)
      await expect(
        pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
          env: {},
          deps: {
            fetch: async (_url, init) => {
              if (init?.method === 'PUT') return new Response('bad digest', { status: 400 })
              return Response.json({
                id: 's1',
                missing: ['core.meta.json'],
                encoding: 'identity'
              })
            }
          }
        })
      ).rejects.toThrow(/Transfert refusé/)

      await expect(
        pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
          env: {},
          deps: {
            fetch: async (url) => {
              if (url.endsWith('/commit')) return new Response('db fail', { status: 500 })
              return Response.json({
                id: 's1',
                missing: [],
                encoding: 'identity'
              })
            }
          }
        })
      ).rejects.toThrow(/COMMIT refusé/)

      // --no-pii bloque tout appel réseau si le lot contient des cellules PII
      let networkCalled = false
      const blockedNoPii = await pushBundle(bundleDir, 'https://agent.exemple.fr/api/core-data', {
        noPii: true,
        env: {},
        deps: {
          fetch: async () => {
            networkCalled = true
            return new Response(null, { status: 204 })
          }
        }
      })
      expect(blockedNoPii.pushed).toBe(false)
      expect(networkCalled).toBe(false)
      expect(blockedNoPii.report?.issues.some((i) => i.code === 'ERR_PII_PRESENT')).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('pousse un fichier ou dossier annexe (.md, .csv, .docx, .xlsx) en Zstd/SHA-256 et bloque les entrées invalides', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-annex-'))
    const receiver = startMockReceiver({
      encoding: 'zstd',
      expectedToken: 'tok-annex'
    })
    try {
      const mdPath = join(dir, 'procedure.md')
      await Bun.write(mdPath, '# Procédure CALEOL\n\nContenu.\n')

      const single = await pushBundle(mdPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-annex' }
      })
      expect(single.pushed).toBe(true)
      expect(single.mode).toBe('files')
      expect(single.report).toBeUndefined()
      expect(single.filesSent).toBe(1)
      expect(
        receiver.log.some(
          (entry) =>
            entry.method === 'PUT' &&
            entry.path.endsWith('/procedure.md') &&
            entry.contentType === 'text/markdown; charset=utf-8'
        )
      ).toBe(true)

      // Déduplication 304 sur le même fichier
      const again = await pushBundle(mdPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-annex' }
      })
      expect(again.pushed).toBe(true)
      expect(again.unchanged).toBe(true)
      expect(again.filesSent).toBe(0)

      // Dossier d’annexes mixtes (ignore les fichiers cachés)
      const folder = join(dir, 'docs')
      await Bun.write(join(folder, '.DS_Store'), 'ignored')
      await Bun.write(join(folder, 'indicateurs.csv'), 'agence;taux\nNord;98\n')
      await Bun.write(join(folder, 'annuaire.xlsx'), new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
      await Bun.write(join(folder, 'note.docx'), new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
      const folderRes = await pushBundle(folder, receiver.url, {
        env: { OTTO_TOKEN: 'tok-annex' }
      })
      expect(folderRes.pushed).toBe(true)
      expect(folderRes.mode).toBe('files')
      expect(folderRes.filesSent).toBe(3)

      // Refus : fichier core.* isolé, extension non supportée, UTF-8 invalide, fichier vide, --no-pii
      const isolatedCore = join(dir, 'core.patrimoine.csv')
      await Bun.write(isolatedCore, 'id_lot\nL1\n')
      await expect(pushBundle(isolatedCore, receiver.url, { env: {} })).rejects.toThrow(
        /lot complet/
      )

      const badExt = join(dir, 'scan.pdf')
      await Bun.write(badExt, '%PDF-1.4')
      await expect(pushBundle(badExt, receiver.url, { env: {} })).rejects.toThrow(
        /Format non pris en charge/
      )

      const badUtf8 = join(dir, 'latin1.csv')
      await Bun.write(badUtf8, new Uint8Array([0xff, 0xfe, 0x80]))
      await expect(pushBundle(badUtf8, receiver.url, { env: {} })).rejects.toThrow(/UTF-8/)

      const emptyFile = join(dir, 'vide.md')
      await Bun.write(emptyFile, '')
      await expect(pushBundle(emptyFile, receiver.url, { env: {} })).rejects.toThrow(/Fichier vide/)

      await expect(
        pushBundle(mdPath, receiver.url, {
          noPii: true,
          env: { OTTO_TOKEN: 'tok-annex' }
        })
      ).rejects.toThrow(/--no-pii/)
    } finally {
      await receiver.stop()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
