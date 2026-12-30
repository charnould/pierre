import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import type { CarlRegister } from '../../../../shared/carl'

const CARL_SCRIPT = resolve(import.meta.dir, '../../../microvm/guest/skills/carl/scripts/carl.mjs')

type MockHandler = (texte: string, registre: CarlRegister) => Response

let handler: MockHandler = () => new Response('not configured', { status: 500 })
let server: ReturnType<typeof Bun.serve>
let workDir: string

function sampleReclamation(motif: string) {
  return {
    domaine: 'technique',
    motif,
    integrite: 'intacte',
    ton: 'neutre',
    metiers: ['menuiserie'],
    ouvrages: ['volet'],
    lieux: ['logement'],
    espaces: [],
    imputations: ['bailleur'],
    signaux: []
  }
}

function sampleTravaux(metier: string) {
  return {
    actes: ['remplacement'],
    metiers: [metier],
    ouvrages: [],
    lieux: ['logement'],
    espaces: ['salle_de_bain'],
    imputations: [],
    signaux: []
  }
}

async function runCli(args: string[], stdin?: string) {
  const proc = Bun.spawn(['node', CARL_SCRIPT, ...args], {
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
      if (request.method !== 'POST' || pathname !== '/carl') {
        return new Response('Not found', { status: 404 })
      }
      const body = (await request.json()) as { texte?: string; registre?: CarlRegister }
      return handler(body.texte ?? '', body.registre ?? 'reclamation')
    }
  })
})

afterAll(async () => {
  await server.stop(true)
  await rm(workDir, { recursive: true, force: true })
})

describe('guest carl CLI', () => {
  it('classifies a direct CLI argument in both reclamation (default) and travaux registers', async () => {
    const received: Array<[CarlRegister, string]> = []
    handler = (texte, registre) => {
      received.push([registre, texte])
      return Response.json({
        data: {
          input: texte,
          milliseconds: 12,
          output:
            registre === 'reclamation'
              ? sampleReclamation('volet_defectueux')
              : sampleTravaux('plomberie')
        }
      })
    }

    const recRes = await runCli(['Bonjour, mon volet roulant est bloqué'])
    expect(recRes.exitCode).toBe(0)
    expect(recRes.stderr).toBe('')
    expect(JSON.parse(recRes.stdout)).toEqual(sampleReclamation('volet_defectueux'))

    const travRes = await runCli([
      '--registre',
      'travaux',
      'Salle bain - Remplacement mitigeur douche'
    ])
    expect(travRes.exitCode).toBe(0)
    expect(travRes.stderr).toBe('')
    expect(JSON.parse(travRes.stdout)).toEqual(sampleTravaux('plomberie'))

    expect(received).toEqual([
      ['reclamation', 'Bonjour, mon volet roulant est bloqué'],
      ['travaux', 'Salle bain - Remplacement mitigeur douche']
    ])
  })

  it('classifies a multiline input from stdin with --registre travaux', async () => {
    const received: Array<[CarlRegister, string]> = []
    handler = (texte, registre) => {
      received.push([registre, texte])
      return Response.json({
        data: {
          input: texte,
          milliseconds: 9,
          output: sampleTravaux('peinture')
        }
      })
    }

    const bpu = 'Plafonds Peinture 2 couches\nDépose faïence existante\n'
    const result = await runCli(['--registre=travaux'], bpu)
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    expect(received).toEqual([['travaux', bpu]])
    expect(JSON.parse(result.stdout)).toEqual(sampleTravaux('peinture'))
  })

  it('processes --batch line by line while skipping blank lines', async () => {
    const file = join(workDir, 'messages.txt')
    await Bun.write(file, 'Volet bloqué\n\n   \nFuite robinet\n')

    handler = (texte) =>
      Response.json({
        data: {
          input: texte,
          milliseconds: 5,
          output: sampleReclamation(texte.includes('Volet') ? 'volet_defectueux' : 'robinet_fuite')
        }
      })

    const result = await runCli(['--batch', file])
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines).toEqual([
      { texte: 'Volet bloqué', output: sampleReclamation('volet_defectueux') },
      { texte: 'Fuite robinet', output: sampleReclamation('robinet_fuite') }
    ])
  })

  it('processes --batch --registre travaux with JSON string array and per-item HTTP 400 errors', async () => {
    const file = join(workDir, 'batch.json')
    const items = ['Ligne 1\nLigne 2', '   ', 'Dernier bon']
    await Bun.write(file, JSON.stringify(items))

    handler = (texte, registre) => {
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
          output: registre === 'travaux' ? sampleTravaux('plomberie') : sampleReclamation('autre')
        }
      })
    }

    const result = await runCli(['--batch', '--registre', 'travaux', file])
    expect(result.exitCode).toBe(0)
    expect(result.stderr).toBe('')
    const lines = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines).toEqual([
      { texte: 'Ligne 1\nLigne 2', output: sampleTravaux('plomberie') },
      { texte: '   ', error: 'Texte vide.' },
      { texte: 'Dernier bon', output: sampleTravaux('plomberie') }
    ])
  })

  it('fails fast on HTTP 503 during --batch', async () => {
    const received: string[] = []
    handler = (texte) => {
      received.push(texte)
      return Response.json(
        {
          error: {
            code: 'missing',
            message: "Le modèle Carl n'est pas installé."
          }
        },
        { status: 503 }
      )
    }

    const result = await runCli(['--batch'], 'Premier bon\nDeuxième bon\n')
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain("Le modèle Carl n'est pas installé.")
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

    const proc = Bun.spawn(['node', CARL_SCRIPT, '--registre', 'travaux', 'Mitigeur'], {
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
