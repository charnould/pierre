import { join } from 'node:path'

import { serveStatic } from '@hono/bun'
import type { Context } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'

import { account } from './routes/account'
import { activities } from './routes/activities'
import { admin } from './routes/admin'
import { automations } from './routes/automations'
import { bulk } from './routes/bulk'
import { chat } from './routes/chat'
import { communications } from './routes/communications'
import { datastore } from './routes/datastore'
import { documents } from './routes/documents'
import { insurance } from './routes/insurance'
import { intakes } from './routes/intakes'
import { knowledge } from './routes/knowledge'
import { ledger } from './routes/ledger'
import { classifyCarl, classifyMario } from './routes/models'
import { otto } from './routes/otto'
import { publicRoutes } from './routes/public'
import { publicIntake } from './routes/public-intake'
import { relocation } from './routes/relocation'
import { repayment } from './routes/repayment'
import { setup } from './routes/setup'
import { getSpeech, postSpeech, speechBodyLimit } from './routes/speech'
import { postTelemetry } from './routes/telemetry'
import { tickets } from './routes/tickets'
import { timeline } from './routes/timeline'
import { webhooks } from './routes/webhooks'
import { workflows } from './routes/workflows'
import { postSignInEmail, postSignOut } from './utils/auth'
import { authenticate } from './utils/authenticate-user'
import { proxyLlmRequest } from './utils/llm-proxy'
import { SERVER_ROOT } from './utils/paths'
import { name, readSetupBytes } from './utils/setup-store'
import { emptyPage } from './views/empty'

function wantsDocument(c: Context) {
  return (
    c.req.header('sec-fetch-dest') === 'document' ||
    (c.req.header('accept') ?? '').includes('text/html')
  )
}

function jsonError(c: Context, status: 404 | 500, code: 'not_found' | 'internal_error') {
  return c.json(
    {
      error: {
        code,
        message: status === 404 ? 'Not found' : 'Internal Server Error'
      }
    },
    status
  )
}

export function handleError(err: Error, c: Context) {
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  if (c.req.path.startsWith('/assets/') || wantsDocument(c)) {
    return c.text('Internal Server Error', 500)
  }
  return jsonError(c, 500, 'internal_error')
}

const smallJsonLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) =>
    c.json(
      {
        error: { code: 'body_too_large', message: 'Request body is too large' }
      },
      413
    )
})

const GZIP_MIN_BYTES = 4096

async function compressLargeJson(c: Context, next: () => Promise<void>) {
  await next()
  if (c.req.method === 'HEAD') return
  const accept = c.req.header('accept-encoding')
  if (!accept || !accept.includes('gzip')) return
  const res = c.res
  if (res.status < 200 || res.status >= 300 || res.status === 204) return
  if (res.headers.has('content-encoding')) return
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) return
  const declaredLength = Number(res.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > 0 && declaredLength < GZIP_MIN_BYTES) {
    return
  }
  const raw = new Uint8Array(await res.arrayBuffer())
  if (raw.byteLength < GZIP_MIN_BYTES) {
    c.res = new Response(raw, { status: res.status, headers: res.headers })
    return
  }
  const compressed = Bun.gzipSync(raw)
  const headers = new Headers(res.headers)
  headers.set('content-encoding', 'gzip')
  headers.set('content-length', String(compressed.byteLength))
  const existingVary = headers.get('vary')
  if (!existingVary) {
    headers.set('vary', 'Accept-Encoding')
  } else if (
    !existingVary
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .includes('accept-encoding')
  ) {
    headers.set('vary', `${existingVary}, Accept-Encoding`)
  }
  c.res = new Response(compressed, { status: res.status, headers })
}

export function createApp() {
  const app = new Hono()

  app.use('*', compressLargeJson)

  const defaultSecureHeaders = secureHeaders({
    crossOriginResourcePolicy: false,
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    contentSecurityPolicy: {
      frameAncestors: ["'self'"]
    }
  })
  const embedSecureHeaders = secureHeaders({
    crossOriginResourcePolicy: false,
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    contentSecurityPolicy: {
      frameAncestors: ["'self'", 'http://localhost:*', '*']
    }
  })
  const intakeSecureHeaders = secureHeaders({
    crossOriginResourcePolicy: false,
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"]
    }
  })
  app.use((c, next) => {
    if (
      c.req.path === '/branding/icons/icon.svg' ||
      c.req.path === '/setup/chatbots/icons/icon.svg'
    ) {
      return next()
    }
    if (c.req.path.startsWith('/repondre/')) return intakeSecureHeaders(c, next)
    if (c.req.path === '/embed' || c.req.path.startsWith('/embed/')) {
      return embedSecureHeaders(c, next)
    }
    return defaultSecureHeaders(c, next)
  })

  app.use('/assets/*', cors())
  app.use('/assets/dist/*', async (c, next) => {
    await next()
    if (c.res.status === 200) {
      c.res.headers.set('cache-control', 'public, max-age=31536000, immutable')
    }
  })
  app.use('/assets/*', serveStatic({ root: SERVER_ROOT }))
  app.get('/branding/icons/:file', async (c) => {
    const file = c.req.param('file')
    const id =
      file === 'icon.svg'
        ? 'chatbots/icons/icon.svg'
        : file === 'apple-touch-icon.png'
          ? 'chatbots/icons/apple-touch-icon.png'
          : file === 'icon-192.png'
            ? 'chatbots/icons/icon-192.png'
            : file === 'icon-512.png'
              ? 'chatbots/icons/icon-512.png'
              : null
    if (!id) return c.notFound()
    const custom = readSetupBytes(id)
    const fallback = Bun.file(join(SERVER_ROOT, 'assets/icons', file))
    const bytes = custom ?? ((await fallback.exists()) ? await fallback.bytes() : null)
    if (!bytes) return c.notFound()
    const isSvg = file.endsWith('.svg')
    const headers: Record<string, string> = {
      'content-type': isSvg ? 'image/svg+xml' : 'image/png',
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff'
    }
    if (isSvg) {
      headers['content-security-policy'] = "default-src 'none'; sandbox"
    }
    return new Response(new Uint8Array(bytes), { headers })
  })
  app.get('/favicon.ico', async (c) => {
    const icon = Bun.file(join(SERVER_ROOT, 'assets/icons/favicon.ico'))
    if (!(await icon.exists())) return c.notFound()
    return new Response(await icon.bytes(), {
      headers: {
        'content-type': 'image/x-icon',
        'cache-control': 'public, max-age=300',
        'x-content-type-options': 'nosniff'
      }
    })
  })
  app.get('/branding/manifest.webmanifest', (c) =>
    c.json({
      short_name: name(),
      name: name(),
      id: '/',
      start_url: '/',
      display: 'standalone',
      icons: [
        {
          src: 'icons/icon.svg',
          sizes: 'any',
          type: 'image/svg+xml',
          purpose: 'any'
        },
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        {
          src: 'icons/apple-touch-icon.png',
          sizes: '180x180',
          type: 'image/png'
        }
      ]
    })
  )

  app.post('/auth/sign-in/email', smallJsonLimit, postSignInEmail)
  app.post('/auth/sign-out', postSignOut)

  app.route('/', publicRoutes)
  app.route('/repondre', publicIntake)
  app.route('/', account)
  app.route('/activities', activities)
  app.route('/automations', automations)
  app.route('/intakes', intakes)
  app.route('/bulk', bulk)
  app.route('/tickets', tickets)
  app.route('/timeline', timeline)
  app.route('/ledger', ledger)
  app.route('/insurance', insurance)
  app.route('/relocation', relocation)
  app.route('/repayment', repayment)
  app.route('/datastore', datastore)
  app.route('/documents', documents)
  app.route('/setup', setup)
  app.route('/admin', admin)
  app.route('/knowledge', knowledge)
  app.route('/otto', otto)
  app.route('/communications', communications)
  app.route('/webhooks', webhooks)
  app.route('/chat', chat)
  app.route('/workflows', workflows)
  app.post('/telemetry', smallJsonLimit, postTelemetry)
  const modelCors = cors({
    origin: '*',
    allowMethods: ['POST', 'OPTIONS'],
    allowHeaders: ['Content-Type']
  })
  for (const [path, handler] of [
    ['/carl', classifyCarl],
    ['/mario', classifyMario]
  ] as const) {
    app.use(path, modelCors)
    app.post(path, smallJsonLimit, handler)
  }
  app.get('/speech', getSpeech)
  app.post('/speech/transcribe', authenticate, speechBodyLimit, postSpeech)
  app.all('/internal/llm/*', (c) => {
    const subpath = c.req.path.replace(/^\/internal\/llm\/?/, '')
    return proxyLlmRequest(c.req.raw, subpath)
  })
  app.get('/up', (c) => c.text('ok'))

  app.notFound((c) => {
    if (c.req.path.startsWith('/assets/')) return c.text('Not Found', 404)
    if (wantsDocument(c)) return c.html(emptyPage(), 404)
    return jsonError(c, 404, 'not_found')
  })
  app.onError(handleError)

  return app
}
