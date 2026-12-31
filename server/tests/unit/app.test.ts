import { afterEach, describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'

import { createApp, handleError } from '../../app'
import { resetPublicRateLimits } from '../../utils/public-rate-limit'

describe('createApp', () => {
  const app = createApp()

  afterEach(() => {
    resetPublicRateLimits()
    delete Bun.env['CARL_PER_MINUTE']
    delete Bun.env['TELEMETRY_PER_MINUTE']
  })

  it('answers the health check without starting background work', async () => {
    const response = await app.request('/up')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })

  it('serves static assets with CORS and returns plain 404 for missing assets', async () => {
    const existing = await app.request('/assets/404.svg')
    expect(existing.status).toBe(200)
    expect(existing.headers.get('content-type')).toContain('image/svg+xml')
    expect(existing.headers.get('access-control-allow-origin')).toBe('*')

    const missing = await app.request('/assets/nonexistent.svg')
    expect(missing.status).toBe(404)
    expect(await missing.text()).toBe('Not Found')
  })

  it('mounts every protected canonical route behind authentication', async () => {
    for (const [method, path] of [
      ['GET', '/activities'],
      ['GET', '/automations'],
      ['GET', '/bulk'],
      ['GET', '/tickets'],
      ['GET', '/ledger'],
      ['GET', '/repayment?id_bail=BAIL-1'],
      ['GET', '/datastore'],
      ['GET', '/users'],
      ['GET', '/me'],
      ['GET', '/setup'],
      ['GET', '/admin/users'],
      ['GET', '/knowledge'],
      ['POST', '/communications/external'],
      ['GET', '/chat/config'],
      ['DELETE', `/chat/sessions/${Bun.randomUUIDv7()}`],
      ['POST', '/workflows'],
      ['POST', '/morse']
    ] as const) {
      const response = await app.request(path, { method })
      expect(response.status, `${method} ${path}`).toBe(401)
      expect(await response.json()).toMatchObject({
        error: { code: 'unauthorized' }
      })
    }
  })

  it('mounts public and capability routes without turning them into 404s', async () => {
    const prevCollector = Bun.env['PIERRE_TELEMETRY_COLLECTOR']
    Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = '1'
    try {
      for (const [method, path] of [
        ['GET', '/embed'],
        ['POST', '/chat/responses'],
        ['POST', '/webhooks/rcs'],
        ['POST', '/telemetry'],
        ['POST', '/carl'],
        ['GET', '/morse']
      ] as const) {
        const response = await app.request(path, { method })
        expect(response.status, `${method} ${path}`).not.toBe(404)
      }
      for (const [method, path] of [
        ['GET', '/speech'],
        ['POST', '/speech'],
        ['POST', '/speech/transcribe']
      ] as const) {
        const response = await app.request(path, { method })
        expect(response.status, `${method} ${path}`).toBe(404)
      }
    } finally {
      if (prevCollector === undefined) delete Bun.env['PIERRE_TELEMETRY_COLLECTOR']
      else Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = prevCollector
    }
  })

  it('enforces the shared small JSON body limit', async () => {
    const response = await app.request('/telemetry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        host: 'ia.bailleur.fr',
        events: [{ event: 'x'.repeat(64 * 1024), createdAt: '2026-12-20T10:00:00Z' }]
      })
    })
    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: { code: 'body_too_large', message: 'Request body is too large' }
    })
  })

  it('returns the public empty page for an unknown document', async () => {
    const response = await app.request('/wrong_path', {
      headers: { accept: 'text/html' }
    })
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
  })

  it('returns JSON 404 for unknown API routes and removed legacy paths', async () => {
    for (const path of [
      '/communications/unknown',
      '/desktop/activities',
      '/api/admin/knowledge',
      '/api/models/carl',
      '/ai',
      '/webhook/rcs',
      '/rcs',
      '/email/test',
      '/signature'
    ]) {
      const response = await app.request(path, { method: 'POST' })
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({
        error: { code: 'not_found', message: 'Not found' }
      })
    }
  })

  it('enforces the body limit on /webhooks/rcs even without Content-Length', async () => {
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(256_001).fill(0x61))
        controller.close()
      }
    })
    const response = await app.request('/webhooks/rcs', {
      method: 'POST',
      body: oversized
    })
    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: { code: 'payload_too_large', message: 'Webhook trop volumineux' }
    })
  })

  it('rate-limits forwarded external callers on /carl while exempting local microVM traffic', async () => {
    Bun.env['CARL_PER_MINUTE'] = '2'
    const first = await app.request('/carl', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.10'
      },
      body: JSON.stringify({})
    })
    const second = await app.request('/carl', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.10'
      },
      body: JSON.stringify({})
    })
    const third = await app.request('/carl', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.10'
      },
      body: JSON.stringify({})
    })
    expect(first.status).toBe(400)
    expect(second.status).toBe(400)
    expect(third.status).toBe(429)
    expect(third.headers.get('retry-after')).toBeTruthy()

    for (let i = 0; i < 4; i++) {
      const local = await app.request('/carl', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({})
      })
      expect(local.status).toBe(400)
    }
  })

  it('rate-limits /telemetry and rejects oversized field lengths', async () => {
    const prevCollector = Bun.env['PIERRE_TELEMETRY_COLLECTOR']
    Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = '1'
    Bun.env['TELEMETRY_PER_MINUTE'] = '1'
    try {
      const tooLong = await app.request('/telemetry', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.20'
        },
        body: JSON.stringify({
          host: 'a'.repeat(256),
          events: [{ event: 'ia.discussion', createdAt: '2026-12-20T10:00:00Z' }]
        })
      })
      expect(tooLong.status).toBe(400)

      const limited = await app.request('/telemetry', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.20'
        },
        body: JSON.stringify({
          host: 'ia.bailleur.fr',
          events: [{ event: 'ia.discussion', createdAt: '2026-12-20T10:00:00Z' }]
        })
      })
      expect(limited.status).toBe(429)
      expect(limited.headers.get('retry-after')).toBeTruthy()
    } finally {
      if (prevCollector === undefined) delete Bun.env['PIERRE_TELEMETRY_COLLECTOR']
      else Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = prevCollector
    }
  })

  it('reports an internal failure as 500 JSON', async () => {
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {})
    const probe = new Hono()
    probe.onError(handleError)
    probe.get('/activities/boom', () => {
      throw new Error('boom')
    })
    try {
      const response = await probe.request('/activities/boom')
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({
        error: { code: 'internal_error', message: 'Internal Server Error' }
      })
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }
  })
})
