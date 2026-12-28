import { describe, expect, it } from 'bun:test'

import { performHttpRequest, resolveHttpUrl } from './execute'

function noop() {}

describe('resolveHttpUrl', () => {
  it('joins baseUrl, path, and optional query string', () => {
    expect(resolveHttpUrl('https://pierre.test/', '/tickets', 'limit=50')).toBe(
      'https://pierre.test/tickets?limit=50'
    )
    expect(resolveHttpUrl('http://localhost:3000', 'admin/setup')).toBe(
      'http://localhost:3000/admin/setup'
    )
  })

  it('rejects non-HTTP protocols', () => {
    expect(() => resolveHttpUrl('file:///etc', '/passwd')).toThrow('Unsupported protocol')
  })
})

describe('performHttpRequest', () => {
  it('sends JSON bodies and returns raw response text with headers without Main JSON.parse', async () => {
    let seenUrl = ''
    let seenInit: RequestInit | undefined
    const result = await performHttpRequest(
      {
        baseUrl: 'https://pierre.test',
        path: '/activities',
        method: 'POST',
        headers: { 'Idempotency-Key': 'abc' },
        body: { ok: true }
      },
      {
        session: {},
        logError: noop,
        fetcher: async (url, init) => {
          seenUrl = url
          seenInit = init
          return new Response(JSON.stringify({ data: { id: '1' } }), {
            status: 201,
            headers: { 'content-type': 'application/json', etag: '"v1"' }
          })
        }
      }
    )

    expect(seenUrl).toBe('https://pierre.test/activities')
    expect(seenInit?.method).toBe('POST')
    expect(seenInit?.body).toBe('{"ok":true}')
    expect(result).toEqual({
      ok: true,
      status: 201,
      etag: '"v1"',
      contentType: 'application/json',
      text: '{"data":{"id":"1"}}'
    })
  })

  it('handles 304 Not Modified and ArrayBuffer responses', async () => {
    const notModified = await performHttpRequest(
      { baseUrl: 'https://pierre.test', path: '/activities/feed' },
      {
        session: {},
        logError: noop,
        fetcher: async () => new Response(null, { status: 304, headers: { etag: '"v2"' } })
      }
    )
    expect(notModified).toEqual({
      ok: false,
      status: 304,
      etag: '"v2"',
      contentType: ''
    })

    const bytes = new Uint8Array([1, 2, 3])
    const binary = await performHttpRequest(
      {
        baseUrl: 'https://pierre.test',
        path: '/avatars/a',
        responseType: 'arrayBuffer'
      },
      {
        session: {},
        logError: noop,
        fetcher: async () => new Response(bytes, { status: 200 })
      }
    )
    expect(binary?.ok).toBe(true)
    expect(new Uint8Array(binary?.data as ArrayBuffer)).toEqual(bytes)
  })

  it('forwards binaryBody with octet-stream content type and optional timeoutMs', async () => {
    let seenInit: (RequestInit & { timeoutMs?: number }) | undefined
    const pcm = new Uint8Array([1, 2, 3, 4])
    const result = await performHttpRequest(
      {
        baseUrl: 'https://pierre.test',
        path: '/morse',
        method: 'POST',
        binaryBody: pcm,
        timeoutMs: 90_000
      },
      {
        session: {},
        logError: noop,
        fetcher: async (_url, init) => {
          seenInit = init
          return new Response(JSON.stringify({ data: { text: 'Bonjour.' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        }
      }
    )

    expect(seenInit?.timeoutMs).toBe(90_000)
    expect(seenInit?.headers).toEqual({ 'Content-Type': 'application/octet-stream' })
    expect(seenInit?.body).toEqual(pcm)
    expect(result?.ok).toBe(true)
  })
})
