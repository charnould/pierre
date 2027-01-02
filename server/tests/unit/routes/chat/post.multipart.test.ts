import { beforeEach, describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import {
  MAX_ATTACHMENT_FILE_BYTES,
  MAX_ATTACHMENT_FILES,
  MAX_ATTACHMENT_TOTAL_BYTES
} from '../../../../../shared/attachment-extensions'
import { createPostAiController } from '../../../../routes/chat/post'
import { MAX_MULTIPART_REQUEST_BYTES } from '../../../../utils/ai-attachments'
import { beginPublicChat, resetPublicChatLimit } from '../../../../utils/public-chat-limit'
import { conversationReservationCount, tryReserveConversation } from '../../../../utils/vm-registry'

const CONV_ID = '0198f1a0-7b6c-7000-8000-000000000001'

let capturedContext: unknown
let capturedFiles: File[] = []
let capturedWorkspaceRoot = ''
let capturedAttachments: unknown
let capturedHistory: unknown
let attachmentFailure: Error | undefined
let reservationObservedDuringStaging = 0
const attachmentLifecycle = { claim() {}, async rollback() {} }

const controller = createPostAiController({
  workspacesPath: (configName) => `/workspaces/${configName}`,
  loadConfig: async (configName) => ({
    id: configName,
    display: configName,
    capabilities:
      configName === 'default'
        ? ['knowledge:reference', 'knowledge:public']
        : ['records', 'knowledge:public', 'knowledge:internal'],
    trace: 'none',
    attachments: configName !== 'default'
  }),
  parseContext: async (value) => value as never,
  processAttachments: async (files, workspaceRoot, message, convId) => {
    capturedFiles = files
    capturedWorkspaceRoot = workspaceRoot
    reservationObservedDuringStaging = conversationReservationCount(convId!)
    if (attachmentFailure) throw attachmentFailure
    return {
      content: `${message}|${convId ?? 'none'}|processed`,
      images: [{ type: 'image', data: 'encoded', mimeType: 'image/png' as const }],
      uploadId: convId ?? null,
      ...attachmentLifecycle
    }
  },
  streamRequest: async (c, context, _session, history, attachments, lifecycle) => {
    capturedContext = context
    capturedHistory = history
    capturedAttachments = attachments
    lifecycle?.claim()
    return c.body(
      `${JSON.stringify({ type: 'text_delta', delta: 'Bonjour' })}\n${JSON.stringify({ type: 'stream_end' })}\n`,
      200,
      { 'Content-Type': 'application/x-ndjson; charset=utf-8' }
    )
  },
  streamError: (c) =>
    c.body(`${JSON.stringify({ type: 'error' })}\n`, 200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8'
    })
})

const app = new Hono()
app.use('*', async (c, next) => {
  c.set(
    'user' as never,
    {
      email: 'alice@example.org',
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    } as never
  )
  await next()
})
app.post('/chat', controller)

beforeEach(() => {
  resetPublicChatLimit()
  capturedContext = undefined
  capturedFiles = []
  capturedWorkspaceRoot = ''
  capturedAttachments = undefined
  capturedHistory = undefined
  attachmentFailure = undefined
  reservationObservedDuringStaging = 0
})

describe('POST /chat multipart and stream boundary', () => {
  it('rejects anonymous overload before parsing multipart', async () => {
    const previous = Bun.env['SMOLVM_MAX_ACTIVE']
    Bun.env['SMOLVM_MAX_ACTIVE'] = '1'
    const held = beginPublicChat('local')
    if (!held.ok) throw new Error('public chat slot not acquired')
    try {
      const anonymousApp = new Hono()
      anonymousApp.post('/chat', createPostAiController())
      const response = await anonymousApp.request('/chat', {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=broken' },
        body: 'not multipart'
      })
      expect(response.status).toBe(429)
      expect(response.headers.get('retry-after')).toBe('1')
    } finally {
      held.release()
      if (previous === undefined) delete Bun.env['SMOLVM_MAX_ACTIVE']
      else Bun.env['SMOLVM_MAX_ACTIVE'] = previous
    }
  })

  it('rejects a new conversation when resident VM capacity is full', async () => {
    const previous = Bun.env['SMOLVM_MAX_ACTIVE']
    Bun.env['SMOLVM_MAX_ACTIVE'] = '1'
    const release = tryReserveConversation('0198f1a0-7b6c-7000-8000-000000000099')
    if (!release) throw new Error('VM capacity not reserved')
    try {
      const anonymousApp = new Hono()
      anonymousApp.post(
        '/chat',
        createPostAiController({
          loadConfig: async (id) => ({ id, attachments: true }),
          processAttachments: async () => {
            throw new Error('should not process attachments')
          }
        })
      )
      const form = new FormData()
      form.set('configId', 'default')
      form.set('conversationId', CONV_ID)
      const response = await anonymousApp.request('/chat', {
        method: 'POST',
        body: form
      })
      expect(response.status).toBe(429)
      expect(await response.json()).toMatchObject({
        error: { code: 'capacity_reached' }
      })
    } finally {
      release()
      if (previous === undefined) delete Bun.env['SMOLVM_MAX_ACTIVE']
      else Bun.env['SMOLVM_MAX_ACTIVE'] = previous
    }
  })

  it('processes multipart fields/files and returns the canonical NDJSON stream', async () => {
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('message', 'Question')
    form.set('conversationId', CONV_ID)
    form.set('data', 'tenant-1|ticket-2')
    form.set('history', JSON.stringify([{ role: 'user', text: 'Avant' }]))
    form.append('files', new File(['image'], 'photo.png', { type: 'image/png' }))

    const response = await app.request('/chat', { method: 'POST', body: form })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/x-ndjson')
    expect(
      (await response.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    ).toEqual([{ type: 'text_delta', delta: 'Bonjour' }, { type: 'stream_end' }])
    expect(capturedFiles.map((file) => file.name)).toEqual(['photo.png'])
    expect(capturedWorkspaceRoot).toBe('/workspaces/interne')
    expect(capturedContext).toMatchObject({
      user_email: 'alice@example.org',
      content: `Question|${CONV_ID}|processed`,
      conv_id: CONV_ID,
      role: 'user'
    })
    expect(capturedAttachments).toEqual([{ type: 'image', data: 'encoded', mimeType: 'image/png' }])
    expect(capturedHistory).toEqual([{ role: 'user', text: 'Avant' }])
    expect(reservationObservedDuringStaging).toBe(1)
    expect(conversationReservationCount(CONV_ID)).toBe(0)
  })

  it.each([
    'pas du JSON',
    '[{"role":"system","text":"x"}]',
    JSON.stringify(Array.from({ length: 21 }, () => ({ role: 'user', text: 'x' })))
  ])('rejects an invalid history before any work: %.40s', async (history) => {
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('message', 'Question')
    form.set('conversationId', CONV_ID)
    form.set('history', history)
    const response = await app.request('/chat', { method: 'POST', body: form })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_body' } })
    expect([capturedContext, conversationReservationCount(CONV_ID)]).toEqual([undefined, 0])
  })

  it('rejects files when attachments are disabled before reservation or processing', async () => {
    let processed = false
    const disabledApp = new Hono()
    disabledApp.use('*', async (c, next) => {
      c.set(
        'user' as never,
        {
          email: 'alice@example.org',
          isAdministrator: false,
          moduleIds: [],
          profileId: null
        } as never
      )
      await next()
    })
    disabledApp.post(
      '/chat',
      createPostAiController({
        workspacesPath: (configName) => `/workspaces/${configName}`,
        loadConfig: async (configName) => ({
          id: configName,
          attachments: false
        }),
        parseContext: async (value) => value as never,
        processAttachments: async () => {
          processed = true
          throw new Error('should not process attachments')
        },
        streamRequest: async (c) => c.text('should-not-stream'),
        streamError: (c) => c.text('should-not-error')
      })
    )

    const form = new FormData()
    form.set('configId', 'locked')
    form.set('message', 'Question')
    form.set('conversationId', CONV_ID)
    form.append('files', new File(['secret'], 'note.txt', { type: 'text/plain' }))

    const response = await disabledApp.request('/chat', {
      method: 'POST',
      body: form
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: {
        code: 'attachments_disabled',
        message: 'Attachments are disabled for this chatbot'
      }
    })
    expect(processed).toBe(false)
    expect(conversationReservationCount(CONV_ID)).toBe(0)
  })

  it('normalizes absent custom data and emits a stream error when preprocessing fails', async () => {
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('message', 'Question')
    form.set('conversationId', '0198f1a0-7b6c-7000-8000-000000000002')
    attachmentFailure = new Error('unsupported attachment')

    const response = await app.request('/chat', { method: 'POST', body: form })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/x-ndjson')
    expect(await response.text()).toBe('{"type":"error"}\n')
    expect(capturedContext).toBeUndefined()
  })

  it('rolls back newly staged files when context validation fails before streaming', async () => {
    let rollbacks = 0
    const failingApp = new Hono()
    failingApp.use('*', async (c, next) => {
      c.set(
        'user' as never,
        {
          email: 'alice@example.org',
          isAdministrator: false,
          moduleIds: [],
          profileId: null
        } as never
      )
      await next()
    })
    failingApp.post(
      '/chat',
      createPostAiController({
        workspacesPath: () => '/workspaces/interne',
        loadConfig: async (id) => ({
          id,
          display: id,
          capabilities: ['knowledge:public'],
          trace: 'none',
          attachments: true
        }),
        processAttachments: async () => ({
          content: 'processed',
          images: [],
          uploadId: CONV_ID,
          claim() {},
          async rollback() {
            rollbacks++
          }
        }),
        parseContext: async () => {
          throw new Error('invalid context')
        },
        streamError: (c) => c.body('{"type":"error"}\n')
      })
    )
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('conversationId', CONV_ID)
    form.append('files', new File(['x'], 'note.txt', { type: 'text/plain' }))

    const response = await failingApp.request('/chat', {
      method: 'POST',
      body: form
    })

    expect(response.status).toBe(200)
    expect(rollbacks).toBe(1)
    expect(conversationReservationCount(CONV_ID)).toBe(0)
  })

  it('rejects an anonymous request for the protected form config before attachment processing', async () => {
    let processed = false
    const anonymousApp = new Hono()
    anonymousApp.post(
      '/chat',
      createPostAiController({
        workspacesPath: () => '/workspaces/protected',
        loadConfig: async (id) => ({ id, attachments: true }),
        processAttachments: async () => {
          processed = true
          return {
            content: '',
            images: [],
            uploadId: null,
            ...attachmentLifecycle
          }
        }
      })
    )
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('conversationId', CONV_ID)

    const response = await anonymousApp.request('/chat', {
      method: 'POST',
      body: form
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: {
        code: 'forbidden',
        message: 'Chatbot configuration access denied'
      }
    })
    expect(processed).toBe(false)
  })

  it('accepts an anonymous request for the public form config, and ignores its history', async () => {
    let processed = false
    const anonymousApp = new Hono()
    anonymousApp.post(
      '/chat',
      createPostAiController({
        workspacesPath: () => '/workspaces/public',
        loadConfig: async (id) => ({
          id,
          display: 'Public',
          capabilities: ['knowledge:reference', 'knowledge:public'],
          trace: 'none',
          attachments: false
        }),
        parseContext: async (value) => value as never,
        processAttachments: async (_files, _path, message) => {
          processed = true
          return {
            content: message,
            images: [],
            uploadId: CONV_ID,
            ...attachmentLifecycle
          }
        },
        streamRequest: async (c, _context, _session, history, _attachments, lifecycle) => {
          capturedHistory = history
          lifecycle?.claim()
          return c.json({ ok: true })
        }
      })
    )
    const form = new FormData()
    form.set('configId', 'default')
    form.set('message', 'Bonjour')
    form.set('history', JSON.stringify([{ role: 'user', text: 'Avant' }]))
    form.set('conversationId', CONV_ID)

    const response = await anonymousApp.request('/chat', {
      method: 'POST',
      body: form
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(processed).toBe(true)
    expect(capturedHistory).toEqual([])
  })

  it('rejects too many files with the structured multipart error', async () => {
    const form = new FormData()
    form.set('configId', 'interne')
    form.set('conversationId', CONV_ID)
    for (let i = 0; i <= MAX_ATTACHMENT_FILES; i++) {
      form.append('files', new File(['x'], `${i}.txt`, { type: 'text/plain' }))
    }

    const response = await app.request('/chat', { method: 'POST', body: form })

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: {
        code: 'too_many_files',
        message: `At most ${MAX_ATTACHMENT_FILES} files are allowed`
      }
    })
  })

  it('rejects an oversized declared request before parsing multipart', async () => {
    const response = await app.request('/chat', {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=x',
        'content-length': String(MAX_MULTIPART_REQUEST_BYTES + 1)
      },
      body: '--x--\r\n'
    })

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: {
        code: 'attachments_too_large',
        message: 'Multipart request is too large'
      }
    })
  })

  it('rejects reusing a conversation owned by another user', async () => {
    let streamed = false
    const isolatedApp = new Hono()
    isolatedApp.use('*', async (c, next) => {
      c.set(
        'user' as never,
        {
          email: 'bob@example.com',
          isAdministrator: false,
          moduleIds: [],
          profileId: null
        } as never
      )
      await next()
    })
    isolatedApp.post(
      '/chat',
      createPostAiController({
        loadConfig: async (configName) => ({
          id: configName,
          attachments: true
        }),
        findOwner: (convId) => (convId === CONV_ID ? 'staff:alice@example.com' : undefined),
        streamRequest: async (c) => {
          streamed = true
          return c.json({ ok: true })
        }
      })
    )

    const form = new FormData()
    form.set('configId', 'interne')
    form.set('conversationId', CONV_ID)
    form.set('message', 'Tentative')

    const response = await isolatedApp.request('/chat', {
      method: 'POST',
      body: form
    })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: { code: 'forbidden', message: 'Forbidden conversation' }
    })
    expect(streamed).toBe(false)
  })

  it('exports the exact multipart byte policy', () => {
    expect({
      request: MAX_MULTIPART_REQUEST_BYTES,
      perFile: MAX_ATTACHMENT_FILE_BYTES,
      aggregate: MAX_ATTACHMENT_TOTAL_BYTES
    }).toEqual({
      request: 22 * 1024 * 1024,
      perFile: 10 * 1024 * 1024,
      aggregate: 20 * 1024 * 1024
    })
  })
})
