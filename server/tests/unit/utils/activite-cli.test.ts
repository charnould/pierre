import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SCRIPT = resolve(
  import.meta.dir,
  '../../../microvm/guest/skills/activite/scripts/activite.mjs'
)

type CapturedRequest = {
  method: string
  pathname: string
  authorization: string | null
  body: unknown
}

type MockHandler = (req: CapturedRequest) => Response

let handler: MockHandler = () => new Response('not configured', { status: 500 })
let server: ReturnType<typeof Bun.serve>
let workDir: string

async function runActivite(
  args: string[],
  options: { tokenPath?: string; url?: string; stdin?: string } = {}
) {
  const proc = Bun.spawn(['node', SCRIPT, ...args], {
    env: {
      ...process.env,
      PIERRE_URL: options.url ?? server.url.origin,
      PIERRE_TOKEN_PATH: options.tokenPath ?? join(workDir, '.runtime', 'token')
    },
    stdin: options.stdin !== undefined ? new Blob([options.stdin]) : 'ignore',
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
  workDir = await mkdtemp(join(tmpdir(), 'activite-cli-'))
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = await request.json().catch(() => null)
      return handler({
        method: request.method,
        pathname: url.pathname,
        authorization: request.headers.get('authorization'),
        body
      })
    }
  })
})

afterAll(async () => {
  await server.stop(true)
  await rm(workDir, { recursive: true, force: true })
})

describe('activite CLI', () => {
  it('posts notes via argument or stdin and tasks with all supported flags', async () => {
    const tokenPath = join(workDir, 'valid-token')
    await Bun.write(tokenPath, 'secret-vm-token\n')

    const seen: CapturedRequest[] = []
    let seq = 10
    handler = (req) => {
      seen.push(req)
      seq += 1
      const body = req.body as { type?: string }
      return Response.json({ data: { id: seq, type: body.type ?? 'note' } }, { status: 201 })
    }

    const noteArg = await runActivite(['note', '@alice Synthèse rapide.'], {
      tokenPath
    })
    expect(noteArg.exitCode).toBe(0)
    expect(noteArg.stderr).toBe('')
    expect(JSON.parse(noteArg.stdout)).toEqual({
      data: { id: 11, type: 'note' }
    })

    const noteStdin = await runActivite(['note'], {
      tokenPath,
      stdin: '@alice Ligne 1\nLigne 2\n'
    })
    expect(noteStdin.exitCode).toBe(0)
    expect(JSON.parse(noteStdin.stdout)).toEqual({
      data: { id: 12, type: 'note' }
    })

    const taskMin = await runActivite(
      ['tache', '--action', 'Analyser le dossier', '--echeance', '2026-07-01'],
      { tokenPath }
    )
    expect(taskMin.exitCode).toBe(0)
    expect(JSON.parse(taskMin.stdout)).toEqual({
      data: { id: 13, type: 'tache' }
    })

    const taskFull = await runActivite(
      [
        'tache',
        '--action',
        'Joindre le locataire',
        '--echeance',
        '2026-07-02',
        '--assigne',
        '@alice,@bob',
        '--note',
        '-'
      ],
      { tokenPath, stdin: 'Appeler avant 12h\n' }
    )
    expect(taskFull.exitCode).toBe(0)

    expect(seen).toEqual([
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer secret-vm-token',
        body: { type: 'note', content: '@alice Synthèse rapide.' }
      },
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer secret-vm-token',
        body: { type: 'note', content: '@alice Ligne 1\nLigne 2' }
      },
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer secret-vm-token',
        body: {
          type: 'tache',
          subject: 'Analyser le dossier',
          dueOn: '2026-07-01'
        }
      },
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer secret-vm-token',
        body: {
          type: 'tache',
          subject: 'Joindre le locataire',
          dueOn: '2026-07-02',
          assignees: ['@alice', '@bob'],
          content: 'Appeler avant 12h'
        }
      }
    ])
  })

  it('supports --module and --dossier together on note and tache for open mode', async () => {
    const tokenPath = join(workDir, 'open-token')
    await Bun.write(tokenPath, 'open-vm-token\n')

    const seen: CapturedRequest[] = []
    handler = (req) => {
      seen.push(req)
      const body = req.body as { type?: string }
      return Response.json({ data: { id: 99, type: body.type ?? 'note' } }, { status: 201 })
    }

    const openNote = await runActivite(
      ['note', '--module', 'impayes', '--dossier', 'BAIL-42', 'Relance effectuée.'],
      { tokenPath }
    )
    expect(openNote.exitCode).toBe(0)

    const openNoteStdin = await runActivite(
      ['note', '--dossier', 'REC-7', '--module', 'reclamations', '-'],
      { tokenPath, stdin: 'Constat sur place\n' }
    )
    expect(openNoteStdin.exitCode).toBe(0)

    const openTask = await runActivite(
      [
        'tache',
        '--module',
        'relocation',
        '--dossier',
        'LOT-12',
        '--action',
        'Planifier une visite',
        '--echeance',
        '2026-08-15',
        '--assigne',
        '@alice'
      ],
      { tokenPath }
    )
    expect(openTask.exitCode).toBe(0)

    expect(seen).toEqual([
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer open-vm-token',
        body: {
          type: 'note',
          module: 'impayes',
          targetRef: 'BAIL-42',
          content: 'Relance effectuée.'
        }
      },
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer open-vm-token',
        body: {
          type: 'note',
          module: 'reclamations',
          targetRef: 'REC-7',
          content: 'Constat sur place'
        }
      },
      {
        method: 'POST',
        pathname: '/activities',
        authorization: 'Bearer open-vm-token',
        body: {
          type: 'tache',
          module: 'relocation',
          targetRef: 'LOT-12',
          subject: 'Planifier une visite',
          dueOn: '2026-08-15',
          assignees: ['@alice']
        }
      }
    ])
  })

  it('fails cleanly when the token file is absent', async () => {
    const result = await runActivite(['note', 'Bonjour'], {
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
      ['unknown'],
      ['note'],
      ['note', '   '],
      ['note', 'a', 'b'],
      ['note', '--module', 'impayes', 'Texte sans dossier'],
      ['note', '--dossier', 'BAIL-1', 'Texte sans module'],
      ['note', '--module', 'impayes', '--dossier'],
      ['tache'],
      [
        'tache',
        '--module',
        'impayes',
        '--action',
        'Analyser le dossier',
        '--echeance',
        '2026-07-01'
      ],
      [
        'tache',
        '--dossier',
        'BAIL-1',
        '--action',
        'Analyser le dossier',
        '--echeance',
        '2026-07-01'
      ],
      ['tache', '--action', 'Analyser le dossier'],
      ['tache', '--echeance', '2026-07-01'],
      ['tache', '--action', 'Analyser le dossier', '--echeance', '2026-02-30'],
      ['tache', '--action', 'Analyser le dossier', '--echeance', '2026-07-01', '--unknown', 'x']
    ]) {
      const result = await runActivite(args, { tokenPath })
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('usage:')
    }
  })

  it('propagates HTTP error messages and unreachable host failures to stderr', async () => {
    const tokenPath = join(workDir, 'err-token')
    await Bun.write(tokenPath, 'token')

    handler = () =>
      Response.json(
        { error: { code: 'invalid_body', message: 'Action non autorisée' } },
        { status: 400 }
      )
    const bad = await runActivite(['tache', '--action', 'Mauvaise', '--echeance', '2026-07-01'], {
      tokenPath
    })
    expect(bad.exitCode).toBe(1)
    expect(bad.stdout).toBe('')
    expect(bad.stderr).toContain('Action non autorisée')

    const closed = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response()
    })
    const closedOrigin = closed.url.origin
    await closed.stop(true)
    const unreachable = await runActivite(['note', 'Test'], {
      tokenPath,
      url: closedOrigin
    })
    expect(unreachable.exitCode).toBe(1)
    expect(unreachable.stderr).toContain('Impossible de joindre')
  })
})
