import { describe, expect, it } from 'bun:test'

import { ackActivities, formatAckReport, parseActivityIds } from './ack'
import { runCli } from './cli'

describe('otto ack', () => {
  it('parses IDs separated by spaces, commas, and newlines and rejects invalid tokens', () => {
    expect(parseActivityIds('10, 20\n30\t40')).toEqual([10, 20, 30, 40])
    expect(parseActivityIds('   ')).toEqual([])
    expect(() => parseActivityIds('0')).toThrow(/invalide/)
    expect(() => parseActivityIds('-5')).toThrow(/invalide/)
    expect(() => parseActivityIds('abc')).toThrow(/invalide/)
  })

  it('performs 0 HTTP calls when no IDs are provided', async () => {
    let calls = 0
    const res = await ackActivities('https://ia.bailleur.fr/otto', [], {
      env: { OTTO_TOKEN: 'tok' },
      deps: {
        fetch: async () => {
          calls += 1
          return new Response(null, { status: 200 })
        },
        sleep: async () => {}
      }
    })
    expect(calls).toBe(0)
    expect(res).toEqual({
      url: 'https://ia.bailleur.fr/otto',
      status: 'envoye',
      requested: 0,
      updated: 0
    })
    expect(formatAckReport(res)).toContain('AUCUN ID')
  })

  it('sends PATCH /activites in batches of 5000 and supports --status echoue --reason via args or stdin', async () => {
    const sentPayloads: Array<{ ids: number[]; status: string; reason?: string }> = []

    async function mockFetch(input: string, init?: RequestInit): Promise<Response> {
      expect(input).toBe('https://ia.bailleur.fr/otto/activites')
      expect(init?.method).toBe('PATCH')
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer tok-ack')
      const rawBody = typeof init?.body === 'string' ? init.body : ''
      const body = JSON.parse(rawBody) as {
        ids: number[]
        status: string
        reason?: string
      }
      sentPayloads.push(body)
      return Response.json({ data: { updated: body.ids.length } })
    }

    // Batch splitting (> 5000 IDs)
    const manyIds = Array.from({ length: 5002 }, (_, i) => i + 1)
    const batchRes = await ackActivities('https://ia.bailleur.fr/otto', manyIds, {
      env: { OTTO_TOKEN: 'tok-ack' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(batchRes.updated).toBe(5002)
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[0]!.ids).toHaveLength(5000)
    expect(sentPayloads[1]!.ids).toHaveLength(2)

    // CLI with stdin + --status echoue --reason + --json
    sentPayloads.length = 0
    let stdout = ''
    let stderr = ''
    const code = await runCli(
      [
        'ack',
        'https://ia.bailleur.fr/otto',
        '--status',
        'echoue',
        '--reason',
        'Réclamation clôturée',
        '--json'
      ],
      {
        env: { OTTO_TOKEN: 'tok-ack', OTTO_NO_UPDATE_CHECK: '1' },
        stdin: async () => '1842\n1843, 1842\n',
        stdout: (t) => {
          stdout += t
        },
        stderr: (t) => {
          stderr += t
        },
        ackDeps: { fetch: mockFetch, sleep: async () => {} }
      }
    )
    expect(code).toBe(0)
    expect(stderr).toBe('')
    expect(JSON.parse(stdout)).toEqual({
      url: 'https://ia.bailleur.fr/otto',
      status: 'echoue',
      requested: 2,
      updated: 2
    })
    expect(sentPayloads).toEqual([
      { ids: [1842, 1843], status: 'echoue', reason: 'Réclamation clôturée' }
    ])

    // --reason with default status (envoye) -> exit code 2
    const badCode = await runCli(
      ['ack', 'https://ia.bailleur.fr/otto', '1842', '--reason', 'Interdit'],
      {
        env: { OTTO_TOKEN: 'tok-ack', OTTO_NO_UPDATE_CHECK: '1' },
        stdout: () => {},
        stderr: () => {},
        ackDeps: { fetch: mockFetch, sleep: async () => {} }
      }
    )
    expect(badCode).toBe(2)
  })
})
