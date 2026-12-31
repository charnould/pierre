import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CONTRACT_BY_TABLE } from '../shared/core-data'
import { type CliIo, runCli } from './cli'
import { generateCoreData } from './demo'
import {
  assetNameFor,
  checkPassiveUpdate,
  cleanupOldBinary,
  isCompiledBinary,
  OTTO_VERSION,
  parseChecksumFor,
  runUpdate,
  sha256Bytes
} from './update'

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

function hasAnsi(text: string): boolean {
  return text.includes('\u001b[')
}

describe('OTTO (8 verbes)', () => {
  it('affiche l’écran d’accueil auto-porteur, la version (otto-x.y.z), rejette --help, les anciens verbes et erreurs d’usage (code 2)', async () => {
    const home = await runCaptured([])
    expect(home.code).toBe(0)
    expect(home.err).toBe('')
    expect(home.out).toContain('  PIERRE\n  OTTO  ')
    expect(home.out).toContain('Core Data HLM v1.0.0-beta.8')
    expect(home.out).toContain('audit   <source> [--strict] [--no-pii] [--json]')
    expect(home.out).toContain(
      'build   <source> <sortie> [--no-pii] [--date YYYY-MM-DD[THH:MM:SS]] [--json]'
    )
    expect(home.out).toContain('push    <source> <url> [--strict] [--no-pii] [--json]')
    expect(home.out).toContain('pull    <url> <sortie.sqlite> [--no-documents] [--json]')
    expect(home.out).toContain(
      'ack     <url> [id ...] [--status envoye|echoue] [--reason <texte>] [--json]'
    )
    expect(home.out).toContain('demo    [sortie] [--date YYYY-MM-DD]')
    expect(home.out).toContain(
      'schema  [core|datapackage|sqlite|postgres|duckdb|sqlserver|oracle|db2|mysql]'
    )
    expect(home.out).toContain(
      'bench   [source.sqlite] --model <id> [--readme] [--thinking <niveau>] [--question <Qxx>] [--concurrency <n>] [--json]'
    )
    expect(home.out).toContain('update  [--check]')
    expect(hasAnsi(home.out)).toBe(false)

    const ttyHome = await runCaptured([], {
      tty: true,
      columns: 100,
      env: { COLORTERM: 'truecolor' }
    })
    expect(ttyHome.code).toBe(0)
    expect(ttyHome.out).toContain('\u001b[38;2;')
    expect(ttyHome.out).toContain('▀')

    const noColorHome = await runCaptured([], {
      tty: true,
      columns: 100,
      env: { NO_COLOR: '1', COLORTERM: 'truecolor' }
    })
    expect(hasAnsi(noColorHome.out)).toBe(false)

    const ver = await runCaptured(['--version'])
    expect(ver.code).toBe(0)
    expect(ver.out.trim()).toBe(OTTO_VERSION)
    expect(ver.out.trim()).toMatch(/^otto-\d+\.\d+\.\d+$/u)

    expect((await runCaptured(['--help'])).code).toBe(2)
    expect((await runCaptured(['-h'])).code).toBe(2)
    expect((await runCaptured(['audit', '--help'])).code).toBe(2)
    expect((await runCaptured(['inconnue'])).code).toBe(2)
    // Zéro alias legacy
    expect((await runCaptured(['validate', '.'])).code).toBe(2)
    expect((await runCaptured(['generate'])).code).toBe(2)
    expect((await runCaptured(['ddl', 'sqlite'])).code).toBe(2)
    expect((await runCaptured(['upload', '.', 'https://exemple.fr'])).code).toBe(2)
    expect((await runCaptured(['build', '.', './out', '--anonymize'])).code).toBe(2)
    expect((await runCaptured(['audit'])).code).toBe(2)
    expect((await runCaptured(['audit', '.', '--max-examples', '10'])).code).toBe(2)
    expect((await runCaptured(['build', './src'])).code).toBe(2)
    expect((await runCaptured(['build', './same', './same'])).code).toBe(2)
    expect((await runCaptured(['push', './src'])).code).toBe(2)
    expect((await runCaptured(['push', '-zip', './src', 'https://exemple.fr'])).code).toBe(2)
    expect(
      (await runCaptured(['push', './src', 'https://exemple.fr', '--auth-bearer=secret'])).code
    ).toBe(2)
    expect((await runCaptured(['push', './src', '--url=https://exemple.fr'])).code).toBe(2)
    expect((await runCaptured(['demo', '--date', '2026-02-29'])).code).toBe(2)
    expect((await runCaptured(['schema', 'informix'])).code).toBe(2)
    expect((await runCaptured(['schema', '--format', 'datapackage'])).code).toBe(2)
    expect((await runCaptured(['benchmark'])).code).toBe(2)
    expect((await runCaptured(['bench'])).code).toBe(2)
    expect((await runCaptured(['bench', '--cli', 'grok', '--model', 'x'])).code).toBe(2)
    expect((await runCaptured(['bench', '--model', 'x', '--thinking', 'turbo'])).code).toBe(2)
    expect((await runCaptured(['bench', '--model', 'x', '--format', 'sqlite'])).code).toBe(2)
    expect((await runCaptured(['bench', '--model', 'x', '--format', 'csv'])).code).toBe(2)
    expect((await runCaptured(['update', '--unknown'])).code).toBe(2)
  })

  it('émet un DDL SQLite exécutable chargeant intégralement le jeu de référence (7 tables métier, 3 FK critiques)', async () => {
    const res = await runCaptured(['schema', 'sqlite'])
    expect(res.code).toBe(0)

    const db = new Database(':memory:')
    try {
      db.exec(res.out)

      const data = generateCoreData('2026-12-02')
      expect(res.out).not.toContain('CREATE TABLE IF NOT EXISTS meta')
      expect(res.out.indexOf('CREATE TABLE IF NOT EXISTS communes')).toBeLessThan(
        res.out.indexOf('CREATE TABLE IF NOT EXISTS patrimoine')
      )

      const tables = [
        ['communes', data.communes],
        ['baux', data.baux],
        ['patrimoine', data.patrimoine],
        ['candidatures', data.candidatures],
        ['reclamations', data.reclamations],
        ['prestations_travaux', data.prestations_travaux],
        ['ecritures_locataires', data.ecritures_locataires]
      ] as const

      db.exec('BEGIN')
      for (const [name, rows] of tables) {
        const schema = CONTRACT_BY_TABLE.get(name)!
        const cols = schema.columns.map((c) => c.name)
        const stmt = db.prepare(
          `INSERT INTO ${name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
        )
        for (const row of rows) {
          const values = schema.columns.map((col) => {
            const raw = row[col.name] ?? ''
            if (raw === '') return null
            if (col.type === 'BOOL') return raw === 'true' || raw === '1' ? 1 : 0
            if (col.type === 'INTEGER' || col.type === 'REAL') return Number(raw)
            return raw
          })
          stmt.run(...values)
        }
      }
      db.exec('COMMIT')

      const lotCount = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM patrimoine').get()
      expect(lotCount?.n).toBe(data.patrimoine.length)

      // 3e FK critique : patrimoine.code_commune_insee → communes
      expect(() =>
        db.run(
          `INSERT INTO patrimoine (id_lot, code_commune_insee, nature_du_lot, statut_patrimonial) VALUES ('T-BAD-COM', '75056', 'logement', 'en_exploitation')`
        )
      ).toThrow()

      // Énumération close rejetée par CHECK
      expect(() =>
        db.run(
          `INSERT INTO patrimoine (id_lot, code_commune_insee, nature_du_lot, statut_patrimonial) VALUES ('T-BAD-STATUT', '21231', 'logement', 'invalide')`
        )
      ).toThrow()

      // FK critique (ERROR) rejetée par REFERENCES
      expect(() =>
        db.run(
          `INSERT INTO patrimoine (id_lot, code_commune_insee, nature_du_lot, statut_patrimonial, id_bail_occupant) VALUES ('T-BAD-FK', '21231', 'logement', 'en_exploitation', 'BAIL-INEXISTANT')`
        )
      ).toThrow()

      // Énumération extensible v1.x (nature_du_lot) acceptée sans rupture
      expect(() =>
        db.run(
          `INSERT INTO patrimoine (id_lot, code_commune_insee, nature_du_lot, statut_patrimonial) VALUES ('T-EXT-V1X', '21231', 'coliving', 'en_exploitation')`
        )
      ).not.toThrow()
    } finally {
      db.close()
    }
  })

  it('projette core (défaut), datapackage et les 7 dialectes SQL via `schema` (7 tables métier / 124 colonnes + manifeste core.meta.json)', async () => {
    const pg = await runCaptured(['schema', 'postgres'])
    expect(pg.code).toBe(0)
    expect(pg.out).toContain('NUMERIC(12, 2)')
    expect(pg.out).toContain('REFERENCES communes(code_commune_insee)')
    expect(pg.out).toContain('REFERENCES baux(id_bail)')

    const duck = await runCaptured(['schema', 'duckdb'])
    expect(duck.code).toBe(0)
    expect(duck.out).toContain('DECIMAL(12, 2)')

    const sqlserver = await runCaptured(['schema', 'sqlserver'])
    expect(sqlserver.code).toBe(0)
    expect(sqlserver.out).toContain("IF OBJECT_ID(N'dbo.communes', N'U') IS NULL")

    const oracle = await runCaptured(['schema', 'oracle'])
    expect(oracle.code).toBe(0)
    expect(oracle.out).toContain('NUMBER(1) CHECK (est_zone_tendue IN (0, 1))')

    const db2 = await runCaptured(['schema', 'db2'])
    expect(db2.code).toBe(0)
    expect(db2.out).toContain('EXCLUDE NULL KEYS;')

    const mysql = await runCaptured(['schema', 'mysql'])
    expect(mysql.code).toBe(0)
    expect(mysql.out).toContain(
      'FOREIGN KEY (code_commune_insee) REFERENCES communes(code_commune_insee)'
    )

    const core = await runCaptured(['schema'])
    expect(core.code).toBe(0)
    const coreJson = JSON.parse(core.out) as {
      spec_version: string
      manifest: { filename: string }
      tables: Array<{ name: string; columns: unknown[] }>
    }
    expect(coreJson.spec_version).toBe('1.0')
    expect(coreJson.manifest.filename).toBe('core.meta.json')
    expect(coreJson.tables).toHaveLength(7)
    expect(coreJson.tables.reduce((sum, t) => sum + t.columns.length, 0)).toBe(124)

    const dp = await runCaptured(['schema', 'datapackage'])
    expect(dp.code).toBe(0)
    const dpJson = JSON.parse(dp.out) as {
      $schema: string
      resources: Array<{ name: string; schema: { fields: unknown[] } }>
    }
    expect(dpJson.$schema).toContain('datapackage.org/profiles/2.0/datapackage.json')
    expect(dpJson.resources).toHaveLength(7)
    expect(dpJson.resources.reduce((sum, r) => sum + r.schema.fields.length, 0)).toBe(124)
  })

  it('exécute demo (.zip / dossier / .sqlite), audit (ANSI TTY, NO_COLOR, JSON) et build (ETL + gatekeeper)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-cli-'))
    try {
      const zipOut = join(dir, 'sample.zip')
      const genZip = await runCaptured(['demo', zipOut, '--date', '2026-12-02'])
      expect(genZip.code).toBe(0)
      expect(genZip.out).toContain(zipOut)

      const sqliteOut = join(dir, 'sample.sqlite')
      const genSqlite = await runCaptured(['demo', sqliteOut, '--date=2026-12-02'])
      expect(genSqlite.code).toBe(0)

      // Audit couleur TTY sur .zip
      const valColor = await runCaptured(['audit', zipOut, '--strict'], {
        tty: true,
        env: {}
      })
      expect(valColor.code).toBe(0)
      expect(valColor.out).toContain('CONFORME')
      expect(hasAnsi(valColor.out)).toBe(true)

      // Audit sans couleur (NO_COLOR) sur .sqlite
      const valSqlite = await runCaptured(['audit', sqliteOut, '--strict'], {
        tty: true,
        env: { NO_COLOR: '1' }
      })
      expect(valSqlite.code).toBe(0)
      expect(hasAnsi(valSqlite.out)).toBe(false)

      // Audit JSON sur dossier
      const csvDir = join(dir, 'csv-bundle')
      expect((await runCaptured(['demo', csvDir, '--date=2026-12-02'])).code).toBe(0)
      const valJson = await runCaptured(['audit', csvDir, '--json', '--strict'], {
        tty: true,
        env: {}
      })
      expect(valJson.code).toBe(0)
      expect(hasAnsi(valJson.out)).toBe(false)
      const parsed = JSON.parse(valJson.out) as {
        valid: boolean
        summary: { errors: number; warnings: number }
      }
      expect(parsed.valid).toBe(true)
      expect(parsed.summary.errors).toBe(0)

      // BOM sur core.meta.json : ERROR (exit 1 même sans --strict)
      const metaPath = join(csvDir, 'core.meta.json')
      await Bun.write(metaPath, `\uFEFF${await Bun.file(metaPath).text()}`)
      expect((await runCaptured(['audit', csvDir])).code).toBe(1)

      // build répare le BOM et publie proprement en .sqlite
      const builtSqlite = join(dir, 'built.sqlite')
      const buildRes = await runCaptured([
        'build',
        csvDir,
        builtSqlite,
        '--date',
        '2026-12-02T06:00:00',
        '--json'
      ])
      expect(buildRes.code).toBe(0)
      const buildJson = JSON.parse(buildRes.out) as {
        published: boolean
        format: string
      }
      expect(buildJson.published).toBe(true)
      expect(buildJson.format).toBe('sqlite')
      expect((await runCaptured(['audit', builtSqlite, '--strict'])).code).toBe(0)

      // push --json contre serveur loopback (et coupure de la notif passive)
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
          if (req.method === 'HEAD') return new Response(null, { status: 404 })
          return new Response(null, { status: 204 })
        }
      })
      try {
        const pushRes = await runCaptured(
          ['push', zipOut, `http://127.0.0.1:${server.port}/api/core-data`, '--strict', '--json'],
          {
            tty: true,
            env: { OTTO_TOKEN: 'tok-cli' },
            updateDeps: {
              currentVersion: 'otto-0.1.0',
              execPath: '/home/user/.local/bin/otto',
              cachePath: join(dir, 'push-update-cache.json'),
              loadReleasePage: async () => ({
                status: 200,
                body: JSON.stringify([
                  {
                    tag_name: 'otto-9.9.9',
                    draft: false,
                    prerelease: false,
                    assets: []
                  }
                ])
              })
            }
          }
        )
        expect(pushRes.code).toBe(0)
        expect(pushRes.err).toBe('')
        expect(hasAnsi(pushRes.out)).toBe(false)
        const pushJson = JSON.parse(pushRes.out) as {
          pushed: boolean
          unchanged: boolean
        }
        expect(pushJson.pushed).toBe(true)
        expect(pushJson.unchanged).toBe(true)
      } finally {
        await server.stop(true)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('auto-update SHA-256 et notification passive 24 h', () => {
  it('détecte la plateforme cible et le mode exécutable compilé', () => {
    expect(assetNameFor('linux', 'x64')).toBe('otto-linux-x64')
    expect(assetNameFor('linux', 'arm64')).toBe('otto-linux-arm64')
    expect(assetNameFor('darwin', 'arm64')).toBe('otto-macos-arm64')
    expect(assetNameFor('win32', 'x64')).toBe('otto-windows-x64.exe')
    expect(assetNameFor('darwin', 'x64')).toBeNull()

    expect(isCompiledBinary('/usr/local/bin/bun')).toBe(false)
    expect(isCompiledBinary('C:\\bun\\bun.exe')).toBe(false)
    expect(isCompiledBinary('/home/user/.local/bin/otto')).toBe(true)
  })

  it('met en cache la vérification passive 24 h et la coupe sur non-TTY, CI, NO_UPDATE_CHECK, schema et --json', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-cache-'))
    try {
      const cachePath = join(dir, 'update.json')
      let fetchCalls = 0
      let currentTime = 1_700_000_000_000

      async function loadReleasePage() {
        fetchCalls++
        return {
          status: 200,
          body: JSON.stringify({ tag: 'otto-0.2.0', assets: {} })
        }
      }

      const deps = {
        currentVersion: 'otto-0.1.0',
        execPath: '/home/user/.local/bin/otto',
        cachePath,
        now: () => currentTime,
        loadReleasePage
      }

      expect(await checkPassiveUpdate({ tty: false, env: {}, deps })).toBeNull()
      expect(await checkPassiveUpdate({ tty: true, env: { CI: 'true' }, deps })).toBeNull()
      expect(
        await checkPassiveUpdate({
          tty: true,
          env: { OTTO_NO_UPDATE_CHECK: '1' },
          deps
        })
      ).toBeNull()
      expect(fetchCalls).toBe(0)

      const first = await checkPassiveUpdate({ tty: true, env: {}, deps })
      expect(first).toContain('otto-0.2.0')
      expect(fetchCalls).toBe(1)

      currentTime += 12 * 60 * 60 * 1000
      expect(await checkPassiveUpdate({ tty: true, env: {}, deps })).toContain('otto-0.2.0')
      expect(fetchCalls).toBe(1)

      currentTime += 13 * 60 * 60 * 1000
      await checkPassiveUpdate({ tty: true, env: {}, deps })
      expect(fetchCalls).toBe(2)

      // `schema` n’émet jamais de notification sur stderr, `--version` en TTY oui
      const schemaRes = await runCaptured(['schema', 'sqlite'], {
        tty: true,
        env: {},
        updateDeps: deps
      })
      expect(schemaRes.err).toBe('')

      const verRes = await runCaptured(['--version'], {
        tty: true,
        env: {},
        updateDeps: deps
      })
      expect(verRes.err).toContain('otto-0.2.0')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuse le remplacement hors exécutable compilé, contrôle SHA-256 et remplace atomiquement (Unix & Windows)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'otto-update-'))
    try {
      const payload = new TextEncoder().encode('#!/bin/sh\necho otto-0.2.0\n')
      const goodHash = sha256Bytes(payload)
      const asset = 'otto-linux-x64'
      const checksums = `${goodHash}  ${asset}\n`
      expect(parseChecksumFor(checksums, asset)).toBe(goodHash)

      const releasesBody = JSON.stringify({ tag: 'otto-0.2.0', assets: {} })

      let errText = ''
      const refused = await runUpdate({
        checkOnly: false,
        stdout: () => {},
        stderr: (t) => {
          errText += t
        },
        deps: {
          currentVersion: 'otto-0.1.0',
          execPath: '/usr/local/bin/bun',
          cachePath: join(dir, 'cache1.json')
        }
      })
      expect(refused).toBe(2)
      expect(errText).toContain('exécutable compilé')

      const unixBin = join(dir, 'otto')
      await Bun.write(unixBin, 'OLD-BINARY')
      const unixCode = await runUpdate({
        checkOnly: false,
        stdout: () => {},
        stderr: () => {},
        deps: {
          currentVersion: 'otto-0.1.0',
          execPath: unixBin,
          platform: 'linux',
          arch: 'x64',
          cachePath: join(dir, 'cache4.json'),
          loadReleasePage: async () => ({ status: 200, body: releasesBody }),
          downloadText: async () => checksums,
          downloadBytes: async () => payload,
          verifyBinaryVersion: async () => 'otto-0.2.0'
        }
      })
      expect(unixCode).toBe(0)
      expect(await Bun.file(unixBin).text()).toContain('otto-0.2.0')

      const winBin = join(dir, 'otto.exe')
      const winAsset = 'otto-windows-x64.exe'
      await Bun.write(winBin, 'OLD-WIN-BINARY')
      const winCode = await runUpdate({
        checkOnly: false,
        stdout: () => {},
        stderr: () => {},
        deps: {
          currentVersion: 'otto-0.1.0',
          execPath: winBin,
          platform: 'win32',
          arch: 'x64',
          cachePath: join(dir, 'cache5.json'),
          loadReleasePage: async () => ({ status: 200, body: releasesBody }),
          downloadText: async () => `${goodHash}  ${winAsset}\n`,
          downloadBytes: async () => payload,
          verifyBinaryVersion: async () => 'otto-0.2.0'
        }
      })
      expect(winCode).toBe(0)
      expect(existsSync(`${winBin}.old`)).toBe(true)
      cleanupOldBinary(winBin)
      expect(existsSync(`${winBin}.old`)).toBe(false)

      // Cas d’erreur : SHA-256 invalide, asset absent, version renvoyée invalide, plateforme non supportée
      const intactBin = join(dir, 'otto-intact')
      await Bun.write(intactBin, 'ORIGINAL-SAFE')

      await expect(
        runUpdate({
          checkOnly: false,
          stdout: () => {},
          stderr: () => {},
          deps: {
            currentVersion: 'otto-0.1.0',
            execPath: intactBin,
            platform: 'linux',
            arch: 'x64',
            cachePath: join(dir, 'cache-bad-sha.json'),
            loadReleasePage: async () => ({ status: 200, body: releasesBody }),
            downloadText: async () => `${'0'.repeat(64)}  ${asset}\n`,
            downloadBytes: async () => payload
          }
        })
      ).rejects.toThrow(/SHA-256 invalide/)
      expect(await Bun.file(intactBin).text()).toBe('ORIGINAL-SAFE')

      await expect(
        runUpdate({
          checkOnly: false,
          stdout: () => {},
          stderr: () => {},
          deps: {
            currentVersion: 'otto-0.1.0',
            execPath: intactBin,
            platform: 'linux',
            arch: 'x64',
            cachePath: join(dir, 'cache-no-asset.json'),
            loadReleasePage: async () => ({ status: 200, body: releasesBody }),
            downloadText: async () => `${goodHash}  autre-binaire\n`,
            downloadBytes: async () => payload
          }
        })
      ).rejects.toThrow(/absente de checksums\.txt/)

      await expect(
        runUpdate({
          checkOnly: false,
          stdout: () => {},
          stderr: () => {},
          deps: {
            currentVersion: 'otto-0.1.0',
            execPath: intactBin,
            platform: 'linux',
            arch: 'x64',
            cachePath: join(dir, 'cache-bad-ver.json'),
            loadReleasePage: async () => ({ status: 200, body: releasesBody }),
            downloadText: async () => checksums,
            downloadBytes: async () => payload,
            verifyBinaryVersion: async () => 'otto-0.0.1'
          }
        })
      ).rejects.toThrow(/au lieu de « otto-0\.2\.0 »/)
      expect(await Bun.file(intactBin).text()).toBe('ORIGINAL-SAFE')

      // `--check` à jour, disponible, aucune release + cache passif corrompu silencieux
      let checkOut = ''
      const upToDate = await runUpdate({
        checkOnly: true,
        stdout: (t) => {
          checkOut += t
        },
        stderr: () => {},
        deps: {
          currentVersion: 'otto-0.2.0',
          cachePath: join(dir, 'cache-uptodate.json'),
          loadReleasePage: async () => ({ status: 200, body: releasesBody })
        }
      })
      expect(upToDate).toBe(0)
      expect(checkOut).toContain('déjà à jour')

      let emptyOut = ''
      const noRelease = await runUpdate({
        checkOnly: true,
        stdout: (t) => {
          emptyOut += t
        },
        stderr: () => {},
        deps: {
          currentVersion: 'otto-0.1.0',
          cachePath: join(dir, 'cache-empty.json'),
          loadReleasePage: async () => ({ status: 404, body: '' })
        }
      })
      expect(noRelease).toBe(0)
      expect(emptyOut).toContain('Aucune release')

      const corruptCache = join(dir, 'corrupt-cache.json')
      await Bun.write(corruptCache, '{not-json')
      expect(
        await checkPassiveUpdate({
          tty: true,
          env: {},
          deps: {
            currentVersion: 'otto-0.1.0',
            execPath: '/usr/local/bin/otto',
            cachePath: corruptCache,
            loadReleasePage: async () => {
              throw new Error('offline')
            }
          }
        })
      ).toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
