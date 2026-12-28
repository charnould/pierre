import { afterEach, describe, expect, it } from 'bun:test'

import type { DesktopApi, HttpRequestParams, HttpResponse } from '@/shared/types/window-api'

import { boardSearch, dataOrError, okJson, qs, raw } from './transport'

const originalApi = window.api
afterEach(() => {
  window.api = originalApi
})

describe('shared api transport', () => {
  it('deduplicates concurrent identical GET requests and clears entry on settle', async () => {
    let calls = 0
    let resolveFetch!: (res: HttpResponse) => void
    window.api = {
      httpRequest: (_params: HttpRequestParams) => {
        calls += 1
        return new Promise<HttpResponse>((resolve) => {
          resolveFetch = resolve
        })
      }
    } as unknown as DesktopApi

    const p1 = raw({ baseUrl: 'https://pierre.test', path: '/tickets' })
    const p2 = raw({ baseUrl: 'https://pierre.test', path: '/tickets' })
    expect(calls).toBe(1)

    resolveFetch({
      ok: true,
      status: 200,
      etag: '',
      contentType: 'application/json',
      text: '{"data":[1,2]}'
    })
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1?.data).toEqual({ data: [1, 2] })
    expect(r2?.data).toEqual({ data: [1, 2] })

    // Subsequent call after settlement fires a fresh request
    const p3 = raw({ baseUrl: 'https://pierre.test', path: '/tickets' })
    expect(calls).toBe(2)
    resolveFetch({
      ok: true,
      status: 200,
      etag: '',
      contentType: 'application/json',
      text: '{}'
    })
    await p3
  })

  it('surfaces structured server errors via dataOrError and returns null via okJson', async () => {
    window.api = {
      httpRequest: async () => ({
        ok: false,
        status: 400,
        etag: '',
        contentType: 'application/json',
        text: JSON.stringify({
          error: { code: 'invalid_body', message: 'Champ requis' }
        })
      })
    } as unknown as DesktopApi

    expect(await okJson({ baseUrl: 'https://pierre.test', path: '/x' })).toBeNull()
    expect(
      await dataOrError({ baseUrl: 'https://pierre.test', path: '/x', method: 'POST' }, 'Fallback')
    ).toEqual({
      error: { code: 'invalid_body', message: 'Champ requis' }
    })
  })

  it('builds query strings and board search params cleanly', () => {
    expect(qs({ a: '1', b: '', c: undefined, d: 2 })).toBe('a=1&d=2')
    expect(boardSearch({ limit: 50, sort: '-solde', filters: { statut: [' a ', ''] } }, true)).toBe(
      'limit=50&sort=-solde&statut=a'
    )
  })
})
