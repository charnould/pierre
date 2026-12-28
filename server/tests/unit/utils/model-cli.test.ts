import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SCRIPTS = {
  carl: resolve(import.meta.dir, '../../../microvm/guest/skills/carl/scripts/carl.mjs'),
  mario: resolve(import.meta.dir, '../../../microvm/guest/skills/mario/scripts/mario.mjs')
} as const

type ModelKey = keyof typeof SCRIPTS
type MockHandler = (model: ModelKey, texte: string) => Response

let handler: MockHandler = () => new Response('not configured', { status: 500 })
let server: ReturnType<typeof Bun.serve>
let workDir: string

function sampleCarl(motif: string) {
  return {
    domaine: 'technique',
    sous_domaine: 'menuiserie',
    motif,
    integrite_physique: 'intacte',
    lieu: 'logement',
    obligation_reglementaire: 'bailleur',
    ton: 'neutre'
  }
}

function sampleMario(corps: string) {
  return {
    corps_etat: [corps],
    acte: ['intervention'],
    lieu: ['logement'],
    espaces: ['salle_de_bain'],
    signaux: [],
    sous_domaines_carl: [corps]
  }
}

async function runCli(model: ModelKey, args: string[], stdin?: string) {
  const proc = Bun.spawn(['node', SCRIPTS[model], ...args], {
    env: { ...process.env, PIERRE_URL: server.url.origin },
    stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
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
  workDir = await mkdtemp(join(tmpdir(), 'model-cli-'))
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname
      if (request.method !== 'POST' || (pathname !== '/carl' && pathname !== '/mario')) {
        return new Response('Not found', { status: 404 })
      }
      const body = (await request.json()) as { texte?: string }
      return handler(pathname.slice(1) as ModelKey, body.texte ?? '')
    }
  })
})

afterAll(async () => {
  await server.stop(true)
  await rm(workDir, { recursive: true, force: true })
})

describe('guest model CLIs (carl & mario)', () => {
  it('classifies a direct CLI argument for both carl and mario', async () => {
    const received: Array<[ModelKey, string]> = []
    handler = (model, texte) => {
      received.push([model, texte])
      return Response.json({
        data: {
          input: texte,
          milliseconds: 12,
          output: model === 'carl' ? sampleCarl('volet_bloque') : sampleMario('plomberie')
        }
      })
    }

    const carlRes = await runCli('carl', ['Bonjour, mon volet roulant est bloqué'])
    expect(carlRes.exitCode).toBe(0)
    expect(carlRes.stderr).toBe('')
    expect(JSON.parse(carlRes.stdout)).toEqual(sampleCarl('volet_bloque'))

    const marioRes = await runCli('mario', ['Salle bain - Remplacement mitigeur douche'])
    expect(marioRes.exitCode).toBe(0)
    expect(marioRes.stderr).toBe('')
    expect(JSON.parse(marioRes.stdout)).toEqual(sampleMario('plomberie'))

    expect(received).toEqual([
      ['carl', 'Bonjour, mon volet roulant est bloqué'],
      ['mario', 'Salle bain - Remplacement mitigeur douche']
    ])
  })

  it('classifies a multiline input from stdin', async () => {
    const received: string[] = []
    handler = (_model, texte) => {
      received.push(texte)
      return Response.json({
        data: {
          input: texte,
          milliseconds: 9,
          output: sampleMario('peinture')
        }
      })
    }

    const bpu = 'Plafonds Peinture 2 couches\nDépose faïence existante\n'
    const result = await runCli('mario', [], bpu)
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(received).toEqual([bpu])
    expect(JSON.parse(result.stdout)).toEqual(sampleMario('peinture'))
  })

  it('processes --batch line by line while skipping blank lines', async () => {
    const file = join(workDir, 'messages.txt')
    await Bun.write(file, 'Volet bloqué\n\n   \nFuite robinet\n')

    handler = (_model, texte) =>
      Response.json({
        data: {
          input: texte,
          milliseconds: 5,
          output: sampleCarl(texte.includes('Volet') ? 'volet' : 'fuite')
        }
      })

    const result = await runCli('carl', ['--batch', file])
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines).toEqual([
      { texte: 'Volet bloqué', output: sampleCarl('volet') },
      { texte: 'Fuite robinet', output: sampleCarl('fuite') }
    ])
  })

  it('processes --batch JSON string array including multiline BPU and per-item HTTP 400 errors', async () => {
    const file = join(workDir, 'batch.json')
    const items = ['Ligne 1\nLigne 2', '   ', 'Dernier bon']
    await Bun.write(file, JSON.stringify(items))

    handler = (_model, texte) => {
      if (!texte.trim()) {
        return Response.json(
          { error: { code: 'invalid', message: 'Texte vide.' } },
          { status: 400 }
        )
      }
      return Response.json({
        data: {
          input: texte,
          milliseconds: 4,
          output: sampleMario('plomberie')
        }
      })
    }

    const result = await runCli('mario', ['--batch', file])
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines).toEqual([
      { texte: 'Ligne 1\nLigne 2', output: sampleMario('plomberie') },
      { texte: '   ', error: 'Texte vide.' },
      { texte: 'Dernier bon', output: sampleMario('plomberie') }
    ])
  })

  it('fails fast on HTTP 503 during --batch', async () => {
    const received: string[] = []
    handler = (_model, texte) => {
      received.push(texte)
      return Response.json(
        {
          error: {
            code: 'missing',
            message: "Le modèle Mario n'est pas installé."
          }
        },
        { status: 503 }
      )
    }

    const result = await runCli('mario', ['--batch'], 'Premier bon\nDeuxième bon\n')
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain("Le modèle Mario n'est pas installé.")
    expect(received).toEqual(['Premier bon'])
  })

  it('includes the underlying network error code when the server is unreachable', async () => {
    const closed = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response()
    })
    const closedOrigin = closed.url.origin
    await closed.stop(true)

    const proc = Bun.spawn(['node', SCRIPTS.mario, 'Mitigeur'], {
      env: { ...process.env, PIERRE_URL: closedOrigin },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe'
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text()
    ])
    expect(exitCode).toBe(1)
    expect(stdout).toBe('')
    expect(stderr).toContain('ECONNREFUSED')
  })
})
