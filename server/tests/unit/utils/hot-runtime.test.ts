import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const HOT_RUNTIME_PATH = resolve(
  import.meta.dir,
  '../../../microvm/guest/extensions/hot-runtime.js'
)

let workDir = ''
let outsideFile = ''

async function runNodeCheck<T>(script: string, args: string[] = []): Promise<T> {
  const proc = Bun.spawn(['node', '--input-type=module', '-e', script, ...args], {
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text()
  ])
  if (exitCode !== 0) {
    throw new Error(`Node helper failed (${exitCode}): ${stderr}`)
  }
  return JSON.parse(stdout) as T
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'pierre-hot-runtime-'))
  outsideFile = join(tmpdir(), `pierre-outside-${Bun.randomUUIDv7()}.txt`)
  await writeFile(outsideFile, 'outside-secret\n')
  await mkdir(join(workDir, '.runtime'), { recursive: true })
  await mkdir(join(workDir, '_uploads'), { recursive: true })
  await writeFile(join(workDir, '.runtime', 'token'), 'secret-token\n')
  await writeFile(join(workDir, 'AGENTS.md'), 'system-agents\n')
  await writeFile(join(workDir, 'allowed.txt'), 'ok\n')
  await writeFile(join(workDir, '_uploads', 'doc.txt'), 'upload\n')
  await symlink(outsideFile, join(workDir, 'link-outside.txt'))
  await symlink(join(workDir, '.runtime', 'token'), join(workDir, 'link-token.txt'))
  await symlink(join(workDir, 'AGENTS.md'), join(workDir, 'link-agents.txt'))
  await symlink('/etc/nonexistent-pierre-target', join(workDir, 'dangling-link.txt'))
  await symlink(tmpdir(), join(workDir, 'link-dir'))
})

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true })
  await rm(outsideFile, { force: true })
})

describe('hot-runtime guest helpers', () => {
  it('validates single read-only SELECT/WITH queries and rejects mutating or multi-statement SQL', async () => {
    const result = await runNodeCheck<{
      allowed: string[]
      rejected: Array<{ query: string; error: string }>
      ftsHint: string
    }>(
      `
      import { formatSqlError, validateReadOnlySql } from ${JSON.stringify(HOT_RUNTIME_PATH)}
      const okCases = [
        "SELECT 1",
        "SELECT 1;",
        "SELECT 1; -- trailing comment",
        "-- leading\\n/* block */ SELECT id FROM t WHERE label = 'a;b';",
        'WITH cte AS (SELECT "col;1" FROM t) SELECT * FROM cte;',
        "SELECT 'it''s;fine' AS v"
      ]
      const badCases = [
        "",
        "   -- only comment",
        "/* unclosed",
        "PRAGMA table_info(baux)",
        "ATTACH DATABASE '/tmp/x.db' AS x",
        "INSERT INTO t VALUES (1)",
        "UPDATE t SET a = 1",
        "DELETE FROM t",
        "DROP TABLE t",
        "VACUUM",
        "SELECT 1; SELECT 2",
        "SELECT 1; ;",
        "SELECT_FOO"
      ]
      const allowed = okCases.map((q) => validateReadOnlySql(q))
      const rejected = badCases.map((query) => {
        try {
          validateReadOnlySql(query)
          return { query, error: 'UNEXPECTED_OK' }
        } catch (error) {
          return { query, error: error instanceof Error ? error.message : String(error) }
        }
      })
      const ftsHint = formatSqlError(new Error('no such column: location'), "SELECT * FROM documents WHERE documents MATCH 'sous-location'")
      process.stdout.write(JSON.stringify({ allowed, rejected, ftsHint }))
      `
    )

    expect(result.allowed).toEqual([
      'SELECT 1',
      'SELECT 1',
      'SELECT 1',
      "SELECT id FROM t WHERE label = 'a;b'",
      'WITH cte AS (SELECT "col;1" FROM t) SELECT * FROM cte',
      "SELECT 'it''s;fine' AS v"
    ])
    for (const item of result.rejected) {
      expect(item.error).not.toBe('UNEXPECTED_OK')
    }
    expect(result.ftsHint).toContain('Astuce FTS5')
  })

  it('confines read paths strictly to workRoot when bash is disabled', async () => {
    const result = await runNodeCheck<{
      allowed: Array<{ input: string; ok: boolean }>
      blocked: Array<{ input: string; ok: boolean; reason?: string }>
    }>(
      `
      import { resolveConfinedReadPath } from ${JSON.stringify(HOT_RUNTIME_PATH)}
      const workRoot = process.argv[1]
      const allowInputs = [
        'allowed.txt',
        '@allowed.txt',
        workRoot + '/allowed.txt',
        '_uploads/doc.txt',
        'dossier.json',
        'sub/missing.txt'
      ]
      const blockInputs = [
        '',
        '.',
        workRoot,
        '.runtime/token',
        '@.runtime/token',
        workRoot + '/.runtime/token',
        workRoot + '/.runtime/tools.json',
        'AGENTS.md',
        '@AGENTS.md',
        workRoot + '/AGENTS.md',
        workRoot + '/agents.md',
        '/proc/self/environ',
        '../outside.txt',
        '~/secret.txt',
        'file:///etc/hostname',
        'file://' + workRoot + '/.runtime/token',
        'link-outside.txt',
        'link-token.txt',
        'link-agents.txt',
        'dangling-link.txt',
        'link-dir/nonexistent.txt',
        'allowed.txt\\0.png'
      ]
      const allowed = allowInputs.map((input) => ({ input, ok: resolveConfinedReadPath(input, workRoot).ok }))
      const blocked = blockInputs.map((input) => {
        const res = resolveConfinedReadPath(input, workRoot)
        return { input, ok: res.ok, reason: res.reason }
      })
      process.stdout.write(JSON.stringify({ allowed, blocked }))
      `,
      [workDir]
    )

    for (const item of result.allowed) {
      expect(item).toEqual({ input: item.input, ok: true })
    }
    for (const item of result.blocked) {
      expect(item.ok).toBe(false)
      expect(item.reason).toContain('Access denied')
    }
  })
})
