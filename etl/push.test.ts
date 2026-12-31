import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CONTRACT_BY_TABLE, CORE_DATA_SPEC_VERSION, type DatastoreTable } from '../shared/core-data'
import { type Row } from '../shared/csv'
import { type BundleData, type TableData, writeBundle } from './bundle'
import { buildCommunesTuples } from './communes'
import { generateCoreData, writeCoreData } from './demo'
import { formatPushReport, normalizePushUrl, pushBundle, resolveAuthToken } from './push'
import { sha256Bytes } from './update'

type MockReceiverOptions = {
  expectedToken?: string | null
}

function startMockReceiver(options: MockReceiverOptions = {}) {
  let coreSha: string | null = null
  const annexHashes = new Map<string, string>()
  const log: Array<{
    method: string
    path: string
    contentType: string | null
    encoding: string | null
    auth: string | null
  }> = []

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

      if (req.method === 'HEAD' && url.pathname === '/otto/core') {
        if (!coreSha) return new Response(null, { status: 404 })
        return new Response(null, { status: 200, headers: { ETag: `"${coreSha}"` } })
      }

      if (req.method === 'PUT' && url.pathname === '/otto/core') {
        const wire = new Uint8Array(await req.arrayBuffer())
        const raw =
          req.headers.get('content-encoding') === 'zstd'
            ? new Uint8Array(Bun.zstdDecompressSync(wire))
            : wire
        const headerHash = req.headers.get('x-content-sha256')
        const actualHash = sha256Bytes(raw)
        if (headerHash !== actualHash) {
          return new Response('digest mismatch', { status: 400 })
        }
        if (coreSha === actualHash) return new Response(null, { status: 204 })
        coreSha = actualHash
        return Response.json({
          data: { tables: ['patrimoine', 'baux', 'communes'], changed: true }
        })
      }

      if (req.method === 'GET' && url.pathname === '/otto/files') {
        return Response.json({ data: Object.fromEntries(annexHashes.entries()) })
      }

      const fileMatch = /^\/otto\/files\/([^/]+)$/u.exec(url.pathname)
      if (req.method === 'PUT' && fileMatch) {
        const filename = decodeURIComponent(fileMatch[1]!)
        const wire = new Uint8Array(await req.arrayBuffer())
        const raw =
          req.headers.get('content-encoding') === 'zstd'
            ? new Uint8Array(Bun.zstdDecompressSync(wire))
            : wire
        const headerHash = req.headers.get('x-content-sha256')
        const actualHash = sha256Bytes(raw)
        if (headerHash !== actualHash) {
          return new Response('digest mismatch', { status: 400 })
        }
        if (annexHashes.get(filename) === actualHash) {
          return new Response(null, { status: 204 })
        }
        annexHashes.set(filename, actualHash)
        return Response.json({ data: { filename, changed: true } })
      }

      return new Response('not found', { status: 404 })
    }
  })

  return {
    url: `http://127.0.0.1:${server.port}/otto`,
    log,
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
    expect(normalizePushUrl('https://agent.bailleur.fr/otto/')).toBe(
      'https://agent.bailleur.fr/otto'
    )
    expect(normalizePushUrl('http://127.0.0.1:8080/otto/')).toBe('http://127.0.0.1:8080/otto')
    expect(normalizePushUrl('http://localhost:3000/otto')).toBe('http://localhost:3000/otto')
    expect(normalizePushUrl('http://[::1]:3000/otto')).toBe('http://[::1]:3000/otto')

    expect(() => normalizePushUrl('http://agent.bailleur.fr/otto')).toThrow(/HTTPS/)
    expect(() => normalizePushUrl('ftp://agent.bailleur.fr/otto')).toThrow(/HTTPS/)
    expect(() => normalizePushUrl('https://user:pass@agent.bailleur.fr/otto')).toThrow(
      /Identifiants/
    )
    expect(() => normalizePushUrl('https://agent.bailleur.fr/otto?x=1')).toThrow(/query/)
    expect(() => normalizePushUrl('https://agent.bailleur.fr/otto#frag')).toThrow(/fragment/)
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

describe('protocole 1-format .sqlite (HEAD/PUT /core & GET/PUT /files)', () => {
  it('pousse en Zstd depuis .sqlite, .zip et dossier CSV, court-circuite par HEAD ETag puis renvoie sur évolution', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-'))
    const receiver = startMockReceiver({ expectedToken: 'tok-abc' })
    try {
      const bundleV1 = makeMinimalBundle('2026-12-02T06:00:00')
      const dirPath = join(dir, 'bundle-dir')
      const zipPath = join(dir, 'bundle.zip')
      const sqlitePath = join(dir, 'bundle.sqlite')
      await writeBundle(dirPath, bundleV1)
      await writeBundle(zipPath, bundleV1)
      await writeBundle(sqlitePath, bundleV1)

      // 1. Premier push depuis .sqlite -> HEAD 404 puis PUT /core Zstd
      const first = await pushBundle(sqlitePath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(first.pushed).toBe(true)
      expect(first.unchanged).toBe(false)
      expect(first.encoding).toBe('zstd')
      expect(first.filesSent).toBe(1)
      expect(first.filesReused).toBe(0)
      expect(first.wireBytes).toBeGreaterThan(0)
      expect(
        receiver.log.some(
          (entry) =>
            entry.method === 'PUT' &&
            entry.path === '/otto/core' &&
            entry.encoding === 'zstd' &&
            entry.contentType === 'application/vnd.sqlite3'
        )
      ).toBe(true)

      // 2. Même .sqlite -> HEAD 200 ETag match (0 octet envoyé, aucun PUT)
      const putCountBefore = receiver.log.filter((e) => e.method === 'PUT').length
      const second = await pushBundle(sqlitePath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(second.pushed).toBe(true)
      expect(second.unchanged).toBe(true)
      expect(second.filesSent).toBe(0)
      expect(second.filesReused).toBe(1)
      expect(second.wireBytes).toBe(0)
      expect(receiver.log.filter((e) => e.method === 'PUT').length).toBe(putCountBefore)
      expect(formatPushReport(second)).toContain('INCHANGÉ')

      // 3. Push depuis .zip -> converti automatiquement en .sqlite puis poussé
      const fromZip = await pushBundle(zipPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(fromZip.pushed).toBe(true)

      // 4. Push depuis dossier CSV (nouvelle date) -> matérialisé en .sqlite puis poussé
      const dirPathV2 = join(dir, 'bundle-dir-v2')
      await writeBundle(dirPathV2, makeMinimalBundle('2026-12-03T06:00:00'))
      const fromDir = await pushBundle(dirPathV2, receiver.url, {
        env: { OTTO_TOKEN: 'tok-abc' }
      })
      expect(fromDir.pushed).toBe(true)
      expect(fromDir.unchanged).toBe(false)
      expect(fromDir.filesSent).toBe(1)
      expect(formatPushReport(fromDir)).toContain('POUSSÉ (zstd)')
    } finally {
      await receiver.stop()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('supporte un lot complet demo .zip sans jeton Authorization', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-demo-'))
    const receiver = startMockReceiver({ expectedToken: null })
    try {
      const zipPath = join(dir, 'demo.zip')
      await writeCoreData(zipPath, generateCoreData('2026-12-02'))

      const result = await pushBundle(zipPath, receiver.url, { env: {} })
      expect(result.pushed).toBe(true)
      expect(result.encoding).toBe('zstd')
      expect(result.filesSent).toBe(1)
      expect(result.wireBytes).toBeLessThan(result.rawBytes)
      expect(receiver.log.every((entry) => entry.auth === null)).toBe(true)
    } finally {
      await receiver.stop()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('gatekeeper local : bloque sur ERROR, WARNING (--strict) et PII (--no-pii) avec 0 appel HTTP', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-gate-'))
    let fetchCalls = 0
    async function spyFetch(_url: string, init?: RequestInit): Promise<Response> {
      fetchCalls++
      if (init?.method === 'HEAD') return new Response(null, { status: 404 })
      return new Response(null, { status: 204 })
    }
    try {
      const badDir = join(dir, 'bad')
      await writeBundle(badDir, makeMinimalBundle('2026-12-02T06:00:00'))
      const metaPath = join(badDir, 'core.meta.json')
      await Bun.write(metaPath, `\uFEFF${await Bun.file(metaPath).text()}`)

      const blockedErr = await pushBundle(badDir, 'https://agent.exemple.fr/otto', {
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(blockedErr.pushed).toBe(false)
      expect(blockedErr.report?.summary.errors).toBeGreaterThan(0)
      expect(fetchCalls).toBe(0)
      expect(formatPushReport(blockedErr)).toContain('BLOQUÉ')

      const warnDir = join(dir, 'warn')
      const warnBundle = makeMinimalBundle('2026-12-02T06:00:00')
      const pat = warnBundle.tables.get('patrimoine')!
      const dpeIdx = pat.columns.indexOf('dpe_realise_le')
      ;(pat.rows[0] as string[])[dpeIdx] = '2025-01-10'
      await writeBundle(warnDir, warnBundle)

      const blockedStrict = await pushBundle(warnDir, 'https://agent.exemple.fr/otto', {
        strict: true,
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(blockedStrict.pushed).toBe(false)
      expect(blockedStrict.report?.summary.warnings).toBeGreaterThan(0)
      expect(fetchCalls).toBe(0)

      const blockedNoPii = await pushBundle(warnDir, 'https://agent.exemple.fr/otto', {
        noPii: true,
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(blockedNoPii.pushed).toBe(false)
      expect(blockedNoPii.report?.issues.some((i) => i.code === 'ERR_PII_PRESENT')).toBe(true)
      expect(fetchCalls).toBe(0)

      const allowed = await pushBundle(warnDir, 'https://agent.exemple.fr/otto', {
        strict: false,
        env: {},
        deps: { fetch: spyFetch }
      })
      expect(allowed.pushed).toBe(true)
      expect(fetchCalls).toBe(2) // HEAD 404 + PUT 204
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('réessaie sur 503 / erreur réseau, mais échoue immédiatement sans retry sur 401 et 413', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-retry-'))
    try {
      const sqlitePath = join(dir, 'ok.sqlite')
      await writeBundle(sqlitePath, makeMinimalBundle('2026-12-02T06:00:00'))

      let attempts = 0
      const sleeps: number[] = []
      const res = await pushBundle(sqlitePath, 'https://agent.exemple.fr/otto', {
        env: {},
        deps: {
          sleep: async (ms) => {
            sleeps.push(ms)
          },
          fetch: async (_url, init) => {
            if (init?.method === 'HEAD') return new Response(null, { status: 404 })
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

      let calls401 = 0
      await expect(
        pushBundle(sqlitePath, 'https://agent.exemple.fr/otto', {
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

      let calls413 = 0
      await expect(
        pushBundle(sqlitePath, 'https://agent.exemple.fr/otto', {
          env: {},
          deps: {
            sleep: async () => {},
            fetch: async (_url, init) => {
              if (init?.method === 'HEAD') return new Response(null, { status: 404 })
              calls413++
              return new Response('payload too large', { status: 413 })
            }
          }
        })
      ).rejects.toThrow(/HTTP 413/)
      expect(calls413).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('pousse un fichier ou dossier annexe (.md, .csv, .docx, .xlsx) via GET/PUT /files en Zstd/SHA-256 et bloque les entrées invalides', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-push-annex-'))
    const receiver = startMockReceiver({ expectedToken: 'tok-annex' })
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
            entry.path === '/otto/files/procedure.md' &&
            entry.contentType === 'text/markdown; charset=utf-8'
        )
      ).toBe(true)

      const again = await pushBundle(mdPath, receiver.url, {
        env: { OTTO_TOKEN: 'tok-annex' }
      })
      expect(again.pushed).toBe(true)
      expect(again.unchanged).toBe(true)
      expect(again.filesSent).toBe(0)
      expect(again.filesReused).toBe(1)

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
