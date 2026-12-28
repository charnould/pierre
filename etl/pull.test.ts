import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCli } from './cli'
import { pullBundle } from './pull'

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

describe('otto pull', () => {
  let workDir: string

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'otto-pull-test-'))
  })

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  it('builds an auto-incremental .sqlite mirror across paginated pages and upserts deltas on subsequent runs', async () => {
    const requestedUrls: string[] = []
    let runNumber = 1

    async function mockFetch(input: string, init?: RequestInit): Promise<Response> {
      requestedUrls.push(input)
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer secret-token')
      const url = new URL(input)

      if (url.pathname === '/otto') {
        return Response.json({
          data: {
            syncedAt: runNumber === 1 ? '2026-06-10T10:00:00Z' : '2026-06-11T10:00:00Z',
            erpDateRef: '2026-06-10',
            tables: [
              {
                name: 'baux',
                primaryKey: 'id_bail',
                rows: 2,
                updatedAt: '2026-06-10T09:00:00Z'
              },
              {
                name: 'activites',
                primaryKey: 'id_activite',
                rows: 1,
                updatedAt: '2026-06-10T09:30:00Z'
              }
            ]
          }
        })
      }

      if (url.pathname === '/otto/baux') {
        if (runNumber === 1) {
          const after = url.searchParams.get('after')
          if (!after) {
            return Response.json({
              data: [{ id_bail: 'BAIL-1', statut: 'actif' }],
              meta: {
                table: 'baux',
                primaryKey: 'id_bail',
                columns: ['id_bail', 'statut'],
                syncedAt: '2026-06-10T10:00:00Z',
                nextAfter: 'BAIL-1'
              }
            })
          }
          return Response.json({
            data: [{ id_bail: 'BAIL-2', statut: 'actif' }],
            meta: {
              table: 'baux',
              primaryKey: 'id_bail',
              columns: ['id_bail', 'statut'],
              syncedAt: '2026-06-10T10:00:00Z',
              nextAfter: null
            }
          })
        }
        // Run 2: auto-since + new column evolution
        expect(url.searchParams.get('since')).toBe('2026-06-10T10:00:00Z')
        return Response.json({
          data: [
            {
              id_bail: 'BAIL-1',
              statut: 'en_preavis',
              emails_hard_bounce: 'bad@ex.fr'
            }
          ],
          meta: {
            table: 'baux',
            primaryKey: 'id_bail',
            columns: ['id_bail', 'statut', 'emails_hard_bounce'],
            syncedAt: '2026-06-11T10:00:00Z',
            nextAfter: null
          }
        })
      }

      if (url.pathname === '/otto/activites') {
        if (runNumber === 1) {
          return Response.json({
            data: [{ id_activite: 1, auteur: '@alice', statut: 'a_envoyer' }],
            meta: {
              table: 'activites',
              primaryKey: 'id_activite',
              columns: ['id_activite', 'auteur', 'statut'],
              syncedAt: '2026-06-10T10:00:00Z',
              nextAfter: null
            }
          })
        }
        expect(url.searchParams.get('since')).toBe('2026-06-10T10:00:00Z')
        return Response.json({
          data: [
            { id_activite: 1, auteur: '@alice', statut: 'envoye' },
            { id_activite: 2, auteur: '@bob', statut: 'a_envoyer' }
          ],
          meta: {
            table: 'activites',
            primaryKey: 'id_activite',
            columns: ['id_activite', 'auteur', 'statut'],
            syncedAt: '2026-06-11T10:00:00Z',
            nextAfter: null
          }
        })
      }

      return new Response('Not found', { status: 404 })
    }

    const sqlitePath = join(workDir, 'pierre.sqlite')
    const res1 = await pullBundle('https://ia.bailleur.fr/otto', sqlitePath, {
      env: { OTTO_TOKEN: 'secret-token' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(res1.format).toBe('sqlite')
    expect(res1.tables.find((t) => t.name === 'baux')?.rows).toBe(2)

    runNumber = 2
    const res2 = await pullBundle('https://ia.bailleur.fr/otto', sqlitePath, {
      env: { OTTO_TOKEN: 'secret-token' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(res2.tables.find((t) => t.name === 'baux')?.sinceUsed).toBe('2026-06-10T10:00:00Z')

    using db = new Database(sqlitePath, { readonly: true })
    const baux = db
      .query<{ id_bail: string; statut: string; emails_hard_bounce: string | null }, []>(
        'SELECT id_bail, statut, emails_hard_bounce FROM baux ORDER BY id_bail'
      )
      .all()
    expect(baux).toEqual([
      {
        id_bail: 'BAIL-1',
        statut: 'en_preavis',
        emails_hard_bounce: 'bad@ex.fr'
      },
      { id_bail: 'BAIL-2', statut: 'actif', emails_hard_bounce: null }
    ])

    const activites = db
      .query<{ id_activite: number; statut: string }, []>(
        'SELECT id_activite, statut FROM activites ORDER BY id_activite'
      )
      .all()
    expect(activites).toEqual([
      { id_activite: 1, statut: 'envoye' },
      { id_activite: 2, statut: 'a_envoyer' }
    ])

    const meta = db
      .query<{ table_name: string; synced_at: string }, []>(
        'SELECT table_name, synced_at FROM _otto_meta ORDER BY table_name'
      )
      .all()
    expect(meta).toEqual([
      { table_name: 'activites', synced_at: '2026-06-11T10:00:00Z' },
      { table_name: 'baux', synced_at: '2026-06-11T10:00:00Z' }
    ])
  })

  it('exports pure RFC 4180 CSVs and SHA-256-deduplicated documents in directory mode, and supports CLI flags', async () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.4 sample')
    const pdfSha = sha256Hex(pdfBytes)
    let contentDownloads = 0

    async function mockFetch(input: string): Promise<Response> {
      const url = new URL(input)
      if (url.pathname === '/otto') {
        return Response.json({
          data: {
            syncedAt: '2026-06-10T10:00:00Z',
            erpDateRef: '2026-06-10',
            tables: [
              {
                name: 'activites',
                primaryKey: 'id_activite',
                rows: 1,
                updatedAt: null
              },
              {
                name: 'documents',
                primaryKey: 'id_document',
                rows: 1,
                updatedAt: null
              }
            ]
          }
        })
      }
      if (url.pathname === '/otto/activites') {
        return Response.json({
          data: [{ id_activite: 1, auteur: '@alice', contenu: '+33612345678' }],
          meta: {
            table: 'activites',
            primaryKey: 'id_activite',
            columns: ['id_activite', 'auteur', 'contenu'],
            syncedAt: '2026-06-10T10:00:00Z',
            nextAfter: null
          }
        })
      }
      if (url.pathname === '/otto/documents') {
        return Response.json({
          data: [
            {
              id_document: 'doc-1',
              nom_fichier: 'courrier.pdf',
              sha256: pdfSha
            }
          ],
          meta: {
            table: 'documents',
            primaryKey: 'id_document',
            columns: ['id_document', 'nom_fichier', 'sha256'],
            syncedAt: '2026-06-10T10:00:00Z',
            nextAfter: null
          }
        })
      }
      if (url.pathname === '/otto/documents/doc-1/content') {
        contentDownloads += 1
        return new Response(pdfBytes, {
          status: 200,
          headers: { 'Content-Type': 'application/pdf', ETag: `"${pdfSha}"` }
        })
      }
      return new Response('Not found', { status: 404 })
    }

    const outDir = join(workDir, 'export')
    let stdout = ''
    let stderr = ''
    const code1 = await runCli(['pull', 'https://ia.bailleur.fr/otto', outDir, '--json'], {
      env: { OTTO_TOKEN: 'tok', OTTO_NO_UPDATE_CHECK: '1' },
      stdout: (t) => {
        stdout += t
      },
      stderr: (t) => {
        stderr += t
      },
      pullDeps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(code1).toBe(0)
    expect(stderr).toBe('')
    const parsed1 = JSON.parse(stdout) as {
      documentsDownloaded: number
      documentsReused: number
    }
    expect(parsed1.documentsDownloaded).toBe(1)
    expect(parsed1.documentsReused).toBe(0)
    expect(contentDownloads).toBe(1)

    const csv = await Bun.file(join(outDir, 'activites.csv')).text()
    expect(csv).toContain('1,@alice,+33612345678')
    expect(
      new Uint8Array(await Bun.file(join(outDir, 'documents', 'doc-1_courrier.pdf')).arrayBuffer())
    ).toEqual(pdfBytes)

    // Second run deduplicates by local SHA-256 without re-downloading
    const res2 = await pullBundle('https://ia.bailleur.fr/otto', outDir, {
      env: { OTTO_TOKEN: 'tok' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(res2.documentsDownloaded).toBe(0)
    expect(res2.documentsReused).toBe(1)
    expect(contentDownloads).toBe(1)

    // --no-documents skips binary downloads into a fresh dir
    const noDocDir = join(workDir, 'export-nodoc')
    const res3 = await pullBundle('https://ia.bailleur.fr/otto', noDocDir, {
      noDocuments: true,
      env: { OTTO_TOKEN: 'tok' },
      deps: { fetch: mockFetch, sleep: async () => {} }
    })
    expect(res3.documentsDownloaded).toBe(0)
    expect(contentDownloads).toBe(1)
  })
})
