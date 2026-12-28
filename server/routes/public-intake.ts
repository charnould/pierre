import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { constantTimeStringEqual } from '../../shared/crypto'
import { INTAKE_DEFAULT_SESSION_MINUTES } from '../../shared/intakes'
import { clientAddress } from '../utils/client-address'
import { readJsonBody } from '../utils/http-body'
import { IntakesError } from '../utils/intakes/errors'
import {
  checkIntakePasswordLimit,
  checkIntakeSpeechLimit,
  checkIntakeSubmitLimit,
  recordIntakePasswordFailure
} from '../utils/intakes/rate-limit'
import { hasValidIntakeSessionCookie, setIntakeSessionCookie } from '../utils/intakes/session'
import {
  getActiveIntakeByToken,
  getActiveIntakeLogoByToken,
  type PublicIntake
} from '../utils/intakes/store'
import { recordIntakeSubmission } from '../utils/intakes/submissions'
import { validateIntakeSubmission } from '../utils/intakes/submit'
import { ensureMasterKey } from '../utils/master-key'
import { name } from '../utils/setup-store'
import { speechReady } from '../utils/speech-runtime'
import { emptyPage } from '../views/empty'
import { intakePage } from '../views/intake'
import { sendBinary } from './intakes'
import { speechBodyLimit, transcribeSpeechRequest } from './speech'

const SUBMIT_BODY_LIMIT = 26 * 1024 * 1024
const UNLOCK_BODY_LIMIT = 16 * 1024

async function setSlidingSessionCookie(
  c: Context,
  token: string,
  intake: PublicIntake
): Promise<void> {
  const { passwords, sessionMinutes } = intake.config.access
  if (passwords.length === 0) return
  await ensureMasterKey()
  setIntakeSessionCookie(c, token, passwords, sessionMinutes ?? INTAKE_DEFAULT_SESSION_MINUTES)
}

async function hasValidSessionCookie(
  c: Context,
  token: string,
  intake: PublicIntake
): Promise<boolean> {
  if (intake.config.access.passwords.length === 0) return false
  await ensureMasterKey()
  return hasValidIntakeSessionCookie(c, token, intake.config.access.passwords)
}

function sessionExpiredResponse(c: Context, message: string): Response {
  return c.json({ error: { code: 'session_expired', message } }, 401)
}

function rateLimitedResponse(c: Context, retryAfter: number, message: string): Response {
  c.header('retry-after', String(retryAfter))
  return c.json({ error: { code: 'rate_limited', message } }, 429)
}

function verifyPublicPassword(
  c: Context,
  address: string,
  token: string,
  intake: PublicIntake,
  candidate: string
): Response | null {
  const { passwords } = intake.config.access
  if (passwords.length === 0) return null

  const limit = checkIntakePasswordLimit(address, token)
  if (!limit.ok) {
    return rateLimitedResponse(
      c,
      limit.retryAfter,
      'Trop de mots de passe incorrects. Veuillez patienter avant de réessayer.'
    )
  }

  if (!passwords.some((expected) => constantTimeStringEqual(candidate, expected))) {
    recordIntakePasswordFailure(address, token)
    return c.json(
      {
        error: {
          code: 'validation_error',
          message: 'Mot de passe incorrect.',
          fields: { _password: 'Mot de passe incorrect.' }
        }
      },
      422
    )
  }

  return null
}

export const publicIntake = new Hono()

publicIntake.use('*', async (c, next) => {
  c.header('x-robots-tag', 'noindex, nofollow')
  c.header('cache-control', 'no-store')
  await next()
})

publicIntake.get('/:token', async (c) => {
  const token = c.req.param('token')
  const intake = getActiveIntakeByToken(token)
  if (!intake) {
    return c.html(emptyPage(), 404)
  }

  const protectedByPassword = intake.config.access.passwords.length > 0
  const locked = protectedByPassword && !(await hasValidSessionCookie(c, token, intake))
  if (!locked) {
    await setSlidingSessionCookie(c, token, intake)
  }

  return c.html(
    intakePage({
      organizationName: name(),
      intake,
      token,
      locked,
      speechEnabled: speechReady(),
      initialSubmissionId: Bun.randomUUIDv7()
    })
  )
})

publicIntake.get('/:token/logo', (c) => {
  const token = c.req.param('token')
  const logo = getActiveIntakeLogoByToken(token)
  if (!logo) {
    return c.body(null, 404)
  }
  const cacheControl =
    c.req.query('v') === logo.version ? 'public, max-age=31536000, immutable' : 'no-store'
  return sendBinary(c, logo.bytes, {
    'content-type': 'image/png',
    'cache-control': cacheControl,
    'x-content-type-options': 'nosniff'
  })
})

publicIntake.post(
  '/:token/unlock',
  bodyLimit({
    maxSize: UNLOCK_BODY_LIMIT,
    onError: (c) =>
      c.json(
        {
          error: {
            code: 'body_too_large',
            message: 'Requête trop volumineuse.'
          }
        },
        413
      )
  }),
  async (c) => {
    const token = c.req.param('token')
    const intake = getActiveIntakeByToken(token)
    if (!intake) {
      return c.json({ error: { code: 'not_found', message: 'Collecte introuvable.' } }, 404)
    }

    const parsedBody = await readJsonBody(c, 'JSON invalide.')
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as { password?: unknown } | null

    const password = typeof body?.password === 'string' ? body.password : ''
    const denied = verifyPublicPassword(c, clientAddress(c.req.raw), token, intake, password)
    if (denied) return denied

    await setSlidingSessionCookie(c, token, intake)
    const actionUrl = `/repondre/${encodeURIComponent(token)}`
    return c.json({
      data: {
        form: intake.config.form,
        speechUrl: speechReady() ? `${actionUrl}/speech` : null,
        initialSubmissionId: Bun.randomUUIDv7()
      }
    })
  }
)

publicIntake.post(
  '/:token',
  bodyLimit({
    maxSize: SUBMIT_BODY_LIMIT,
    onError: (c) =>
      c.json(
        {
          error: {
            code: 'body_too_large',
            message: 'La taille totale de votre envoi dépasse la limite autorisée (25 Mo).'
          }
        },
        413
      )
  }),
  async (c) => {
    const token = c.req.param('token')
    const intake = getActiveIntakeByToken(token)
    if (!intake) {
      return c.json({ error: { code: 'not_found', message: 'Collecte introuvable.' } }, 404)
    }

    const address = clientAddress(c.req.raw)
    const submitLimit = checkIntakeSubmitLimit(address)
    if (!submitLimit.ok) {
      return rateLimitedResponse(
        c,
        submitLimit.retryAfter,
        'Trop de tentatives. Veuillez patienter avant de réessayer.'
      )
    }

    let formData: FormData
    try {
      formData = await c.req.formData()
    } catch {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'Formulaire multipart invalide.'
          }
        },
        400
      )
    }

    const honeypot = formData.get('_website')
    if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
      return c.json({ error: { code: 'rejected', message: 'Soumission rejetée' } }, 400)
    }

    if (intake.config.access.passwords.length > 0) {
      if (!(await hasValidSessionCookie(c, token, intake))) {
        const rawPassword = formData.get('_password')
        const password = typeof rawPassword === 'string' ? rawPassword : ''
        if (password === '') {
          return sessionExpiredResponse(
            c,
            'Votre session a expiré. Saisissez le mot de passe pour envoyer.'
          )
        }
        const denied = verifyPublicPassword(c, address, token, intake, password)
        if (denied) return denied
      }
      await setSlidingSessionCookie(c, token, intake)
    }

    const validated = await validateIntakeSubmission(intake, formData)
    if (!validated.ok) {
      return c.json(
        {
          error: {
            code: 'validation_error',
            message: validated.message,
            fields: validated.fields
          }
        },
        422
      )
    }

    try {
      const recorded = recordIntakeSubmission(intake, {
        submissionId: validated.submissionId,
        columnValues: validated.columnValues,
        files: validated.files
      })
      return c.json({ data: { id: recorded.id } }, recorded.duplicate ? 200 : 201)
    } catch (error) {
      if (error instanceof IntakesError && error.code === 'not_found') {
        return c.json({ error: { code: 'not_found', message: 'Collecte introuvable.' } }, 404)
      }
      throw error
    }
  }
)

publicIntake.post('/:token/speech', speechBodyLimit, async (c) => {
  const token = c.req.param('token')
  const intake = getActiveIntakeByToken(token)
  if (!intake) {
    return c.json({ error: { code: 'not_found', message: 'Collecte introuvable.' } }, 404)
  }

  const protectedByPassword = intake.config.access.passwords.length > 0
  if (protectedByPassword && !(await hasValidSessionCookie(c, token, intake))) {
    return sessionExpiredResponse(
      c,
      'Votre session a expiré. Saisissez le mot de passe pour continuer.'
    )
  }

  const limit = checkIntakeSpeechLimit(clientAddress(c.req.raw))
  if (!limit.ok) {
    return rateLimitedResponse(
      c,
      limit.retryAfter,
      'Trop de dictées successives. Veuillez patienter.'
    )
  }

  if (protectedByPassword) {
    await setSlidingSessionCookie(c, token, intake)
  }

  return transcribeSpeechRequest(c)
})
