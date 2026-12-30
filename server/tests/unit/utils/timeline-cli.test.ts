import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SCRIPT = resolve(
  import.meta.dir,
  '../../../microvm/guest/skills/timeline/scripts/timeline.mjs'
)

type CapturedRequest = {
  pathname: string
  idBail: string | null
  idReclamation: string | null
  idLot: string | null
  comptes: string | null
  depuis: string | null
  authorization: string | null
}

type MockHandler = (req: CapturedRequest) => Response

let handler: MockHandler = () => new Response('not configured', { status: 500 })
let server: ReturnType<typeof Bun.serve>
let workDir: string

async function runTimeline(args: string[], options: { tokenPath?: string; url?: string } = {}) {
  const proc = Bun.spawn(['node', SCRIPT, ...args], {
    env: {
      ...process.env,
      PIERRE_URL: options.url ?? server.url.origin,
      PIERRE_TOKEN_PATH: options.tokenPath ?? join(workDir, '.runtime', 'token')
    },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text()
  ])
  return { exitCode, stdout, stderr }
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'timeline-cli-'))
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      return handler({
        pathname: url.pathname,
        idBail: url.searchParams.get('id_bail'),
        idReclamation: url.searchParams.get('id_reclamation'),
        idLot: url.searchParams.get('id_lot'),
        comptes: url.searchParams.get('comptes'),
        depuis: url.searchParams.get('depuis'),
        authorization: request.headers.get('authorization')
      })
    }
  })
})

afterAll(async () => {
  await server.stop(true)
  await rm(workDir, { recursive: true, force: true })
})

describe('timeline CLI', () => {
  it('calls GET /timeline for bail, reclamation, and lot with --comptes and --depuis', async () => {
    const tokenPath = join(workDir, 'valid-token')
    await Bun.write(tokenPath, 'secret-vm-token\n')

    const seen: CapturedRequest[] = []
    handler = (req) => {
      seen.push(req)
      return Response.json({
        a_la_date: '2026-06-15T09:00:00Z',
        cible: {
          type: req.idBail ? 'bail' : req.idReclamation ? 'reclamation' : 'lot',
          id: req.idBail ?? req.idReclamation ?? req.idLot
        },
        en_cours: {
          echeances: [],
          communications: [],
          reclamations: [],
          commandes_travaux: [],
          taches: []
        },
        evenements: []
      })
    }

    const bailDefault = await runTimeline(['bail', 'BAIL-100'], { tokenPath })
    expect(bailDefault.exitCode).toBe(0)
    expect(bailDefault.stderr).toBe('')
    expect(JSON.parse(bailDefault.stdout).cible).toEqual({
      type: 'bail',
      id: 'BAIL-100'
    })

    const bailComptesDepuis = await runTimeline(
      ['bail', 'BAIL-100', '--comptes', '--depuis', '2026-01-01'],
      { tokenPath }
    )
    expect(bailComptesDepuis.exitCode).toBe(0)

    const rec = await runTimeline(['reclamation', 'REC-42'], { tokenPath })
    expect(rec.exitCode).toBe(0)
    expect(JSON.parse(rec.stdout).cible).toEqual({
      type: 'reclamation',
      id: 'REC-42'
    })

    const lot = await runTimeline(['lot', 'LOT-7', '--depuis', '2025-06-01'], {
      tokenPath
    })
    expect(lot.exitCode).toBe(0)
    expect(JSON.parse(lot.stdout).cible).toEqual({ type: 'lot', id: 'LOT-7' })

    expect(seen).toEqual([
      {
        pathname: '/timeline',
        idBail: 'BAIL-100',
        idReclamation: null,
        idLot: null,
        comptes: '0',
        depuis: null,
        authorization: 'Bearer secret-vm-token'
      },
      {
        pathname: '/timeline',
        idBail: 'BAIL-100',
        idReclamation: null,
        idLot: null,
        comptes: '1',
        depuis: '2026-01-01',
        authorization: 'Bearer secret-vm-token'
      },
      {
        pathname: '/timeline',
        idBail: null,
        idReclamation: 'REC-42',
        idLot: null,
        comptes: '0',
        depuis: null,
        authorization: 'Bearer secret-vm-token'
      },
      {
        pathname: '/timeline',
        idBail: null,
        idReclamation: null,
        idLot: 'LOT-7',
        comptes: '0',
        depuis: '2025-06-01',
        authorization: 'Bearer secret-vm-token'
      }
    ])
  })

  it('fails cleanly when the token file is absent', async () => {
    const result = await runTimeline(['bail', 'BAIL-100'], {
      tokenPath: join(workDir, 'missing-token')
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('non autorisé')
  })

  it('rejects invalid CLI arguments', async () => {
    const tokenPath = join(workDir, 'args-token')
    await Bun.write(tokenPath, 'token')
    for (const args of [
      [],
      ['BAIL-100'],
      ['id_bail', 'BAIL-100'],
      ['bail', '--comptes'],
      ['bail', 'BAIL-100', '--ledger'],
      ['bail', 'BAIL-100', '--depuis'],
      ['bail', 'BAIL-100', '--depuis', 'not-a-date'],
      ['bail', 'BAIL-100', '--comptes', '--comptes'],
      ['bail', 'BAIL-100', '--bogus']
    ]) {
      const result = await runTimeline(args, { tokenPath })
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain(
        'usage: timeline <bail|reclamation|lot> <id> [--comptes] [--depuis YYYY-MM-DD]'
      )
    }
  })

  it('propagates HTTP error messages and unreachable host failures to stderr', async () => {
    const tokenPath = join(workDir, 'err-token')
    await Bun.write(tokenPath, 'token')

    handler = () =>
      Response.json(
        { error: { code: 'forbidden', message: 'Target not authorized' } },
        { status: 403 }
      )
    const forbidden = await runTimeline(['bail', 'BAIL-999'], { tokenPath })
    expect(forbidden.exitCode).toBe(1)
    expect(forbidden.stdout).toBe('')
    expect(forbidden.stderr).toContain('Target not authorized')

    const closed = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response()
    })
    const closedOrigin = closed.url.origin
    await closed.stop(true)
    const unreachable = await runTimeline(['bail', 'BAIL-100'], {
      tokenPath,
      url: closedOrigin
    })
    expect(unreachable.exitCode).toBe(1)
    expect(unreachable.stderr).toContain('Impossible de joindre')
  })
})
