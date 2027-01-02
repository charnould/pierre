import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import {
  type CreateIntakeBody,
  intakeKnowledgeOriginalName,
  type IntakeRecord
} from '../../../../shared/intakes'
import { createApp } from '../../../app'
import { openDatastore } from '../../../utils/datastore-db'
import { deleteAllUsers } from '../../../utils/handle-user'
import { resetIntakeRateLimits } from '../../../utils/intakes/rate-limit'
import { createIntakeSessionCookie } from '../../../utils/intakes/session'
import { findKnowledgeSourcesByFilename } from '../../../utils/knowledge/knowledge-sources'
import { setMorseWorkerForTests } from '../../../utils/morse-session'
import { INTAKE_CSS, INTAKE_JS } from '../../../views/assets'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'
import { makeTestPng } from '../utils/intakes/png-fixture'

const app = createApp()

function sampleBody(overrides: Partial<CreateIntakeBody> = {}): CreateIntakeBody {
  return {
    name: 'Signalement incident',
    description: 'Formulaire public',
    tableName: 'signalements_route',
    publishToKnowledge: true,
    mentions: ['bob@example.org'],
    config: {
      form: {
        title: 'Signalement incident',
        description: 'Décrivez votre demande.',
        fields: [
          { type: 'short_text', label: 'Objet', required: true },
          { type: 'long_text', label: 'Details', required: false }
        ]
      },
      access: { passwords: ['secret-2026'] },
      notifications: { frequency: 'none' }
    },
    ...overrides
  }
}

async function signInCookie(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  const setCookie = res.headers.get('set-cookie') ?? ''
  const cookie = setCookie.split(';')[0] ?? ''
  expect(cookie).toContain('=')
  return cookie
}

function jsonReq(method: string, cookie: string, body?: unknown) {
  return {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }
}

let aliceCookie = ''
let bobCookie = ''
let adminCookie = ''

withTestDatastore('intake_routes', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

beforeEach(async () => {
  resetIntakeRateLimits()
  setMorseWorkerForTests(null)
  await deleteAllUsers()
  using db = openDatastore()
  const intakeTables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'intake\\_%' ESCAPE '\\'"
    )
    .all()
  for (const row of intakeTables) {
    db.run(`DROP TABLE IF EXISTS "${row.name.replaceAll('"', '""')}"`)
  }
  db.run('DELETE FROM documents')
  db.run('DELETE FROM intakes')
  db.run("DELETE FROM knowledge_records WHERE kind = 'source'")
  for (const [email, isAdministrator] of [
    ['alice@example.org', false],
    ['bob@example.org', false],
    ['admin@example.org', true]
  ] as const) {
    await createTestUser({
      email,
      isAdministrator,
      moduleIds: ['intake'],
      profileId: null
    })
  }
  aliceCookie = await signInCookie('alice@example.org')
  bobCookie = await signInCookie('bob@example.org')
  adminCookie = await signInCookie('admin@example.org')
})

afterEach(() => {
  setMorseWorkerForTests(null)
})

describe('intakes authenticated and public routes', () => {
  it('serves /repondre/:token with strict CSP, handles 404/422/honeypot/idempotency/knowledge guards', async () => {
    // Unknown token -> 404 emptyPage with noindex and strict CSP
    const missing = await app.request('/repondre/does-not-exist')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(missing.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'")

    // Create + publish via authenticated API
    const createdRes = await app.request('/intakes', jsonReq('POST', aliceCookie, sampleBody()))
    expect(createdRes.status).toBe(201)
    const created = ((await createdRes.json()) as { data: IntakeRecord }).data

    const pubRes = await app.request(`/intakes/${created.id}/publish`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    })
    expect(pubRes.status).toBe(200)
    const published = ((await pubRes.json()) as { data: IntakeRecord }).data
    expect(published.token).toBeTruthy()

    // Public GET renders locked React shell without leaking fields, description, notice, or passwords
    const pageRes = await app.request(`/repondre/${published.token}`)
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(pageRes.headers.get('Content-Security-Policy')).toContain("script-src 'self'")
    const html = await pageRes.text()
    expect(html).toContain(`href="${INTAKE_CSS}"`)
    expect(html).toContain(`src="${INTAKE_JS}"`)
    expect(html).toContain('id="intake-data"')
    expect(html).toContain('"locked":true')
    expect(html).not.toContain('Décrivez votre demande.')
    expect(html).not.toContain('"fields"')
    expect(html).not.toContain('secret-2026')
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/json")[^>]*>/)

    // POST without cookie and without _password -> 401 session_expired
    const noAuthFd = new FormData()
    noAuthFd.set('_id', '0198f1a0-7b6c-7000-8000-000000000400')
    noAuthFd.set('objet', 'Ascenseur bloqué')
    const noAuthRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: noAuthFd
    })
    expect(noAuthRes.status).toBe(401)
    const noAuthJson = (await noAuthRes.json()) as { error: { code: string } }
    expect(noAuthJson.error.code).toBe('session_expired')

    // Honeypot returns 400 without storing a row
    const botFd = new FormData()
    botFd.set('_website', 'https://spam.example')
    const botRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: botFd
    })
    expect(botRes.status).toBe(400)

    // Missing required field + wrong password -> 422
    const badFd = new FormData()
    badFd.set('_id', '0198f1a0-7b6c-7000-8000-000000000401')
    badFd.set('_password', 'wrong')
    const badRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: badFd
    })
    expect(badRes.status).toBe(422)

    // Valid curl/re-auth submission with _password and no cookie -> 201 + fresh session cookie
    const okFd = new FormData()
    okFd.set('_id', '0198f1a0-7b6c-7000-8000-000000000402')
    okFd.set('_password', 'secret-2026')
    okFd.set('objet', 'Ascenseur bloqué')
    okFd.set('details', 'Bâtiment B')
    const okRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: okFd
    })
    expect(okRes.status).toBe(201)
    expect(okRes.headers.get('set-cookie')).toContain('pierre_intake_session=')
    const okJson = (await okRes.json()) as { data: { id: string } }
    expect(okJson.data.id).toBe('0198f1a0-7b6c-7000-8000-000000000402')

    // Duplicate retry on same _id -> 200 without duplicate insert
    const dupRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: okFd
    })
    expect(dupRes.status).toBe(200)
    const dupJson = (await dupRes.json()) as { data: { id: string } }
    expect(dupJson.data.id).toBe('0198f1a0-7b6c-7000-8000-000000000402')

    // Collaborator can export ZIP, cannot close
    const zipRes = await app.request(`/intakes/${published.id}/export.zip`, {
      headers: { Cookie: bobCookie }
    })
    expect(zipRes.status).toBe(200)
    expect(zipRes.headers.get('Content-Type')).toBe('application/zip')

    const forbiddenClose = await app.request(`/intakes/${published.id}/close`, {
      method: 'POST',
      headers: { Cookie: bobCookie }
    })
    expect(forbiddenClose.status).toBe(403)

    // Admin cannot rename title or delete an intake knowledge source from /admin/knowledge
    const ks = findKnowledgeSourcesByFilename(intakeKnowledgeOriginalName(published.tableName))[0]
    expect(ks?.id).toBeTruthy()

    const renameRes = await app.request(
      `/knowledge/sources/${ks!.id}`,
      jsonReq('PATCH', adminCookie, {
        title: 'nouveau_titre',
        updatedAt: ks!.updatedAt
      })
    )
    expect(renameRes.status).toBe(400)
    const renameBody = (await renameRes.json()) as {
      error: { code: string; message: string }
    }
    expect(renameBody.error.message).toContain('formulaire')

    const deleteKsRes = await app.request(`/knowledge/sources/${ks!.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    })
    expect(deleteKsRes.status).toBe(409)

    // Admin can close any intake; closing turns /repondre/:token into 404
    const closeRes = await app.request(`/intakes/${published.id}/close`, {
      method: 'POST',
      headers: { Cookie: adminCookie }
    })
    expect(closeRes.status).toBe(200)
    const afterClose = await app.request(`/repondre/${published.token}`)
    expect(afterClose.status).toBe(404)
  })

  it('rate-limits repeated wrong passwords on /repondre/:token', async () => {
    const created = (
      (await (
        await app.request('/intakes', jsonReq('POST', aliceCookie, sampleBody()))
      ).json()) as {
        data: IntakeRecord
      }
    ).data
    const published = (
      (await (
        await app.request(`/intakes/${created.id}/publish`, {
          method: 'POST',
          headers: { Cookie: aliceCookie }
        })
      ).json()) as { data: IntakeRecord }
    ).data

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const fd = new FormData()
      fd.set('_password', 'mauvais')
      fd.set('objet', 'Test')
      const res = await app.request(`/repondre/${published.token}`, {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        body: fd
      })
      expect(res.status).toBe(422)
    }

    const blockedFd = new FormData()
    blockedFd.set('_password', 'secret-2026')
    blockedFd.set('objet', 'Test')
    const blocked = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: blockedFd
    })
    expect(blocked.status).toBe(429)
  })

  it('rejects /repondre/:token/morse for invalid token and handles runtime readiness', async () => {
    const missing = await app.request('/repondre/unknown-token/morse', {
      method: 'POST',
      body: new Uint8Array(64)
    })
    expect(missing.status).toBe(404)

    const created = (
      (await (
        await app.request('/intakes', jsonReq('POST', aliceCookie, sampleBody()))
      ).json()) as {
        data: IntakeRecord
      }
    ).data
    const published = (
      (await (
        await app.request(`/intakes/${created.id}/publish`, {
          method: 'POST',
          headers: { Cookie: aliceCookie }
        })
      ).json()) as { data: IntakeRecord }
    ).data

    setMorseWorkerForTests(() => ({
      write: () => undefined,
      readLine: async () => JSON.stringify({ ok: true, text: 'Fuite dans la cuisine.' }),
      kill: () => undefined
    }))

    // Password-protected MORSE requires a valid session cookie
    const unauthMorse = await app.request(`/repondre/${published.token}/morse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(16_000)
    })
    expect(unauthMorse.status).toBe(401)

    const unlockRes = await app.request(`/repondre/${published.token}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'secret-2026' })
    })
    expect(unlockRes.status).toBe(200)
    const sessionCookie = (unlockRes.headers.get('set-cookie') ?? '').split(';')[0]!

    const morseRes = await app.request(`/repondre/${published.token}/morse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        Cookie: sessionCookie
      },
      body: new Uint8Array(16_000)
    })
    expect([200, 503]).toContain(morseRes.status)
    if (morseRes.status === 200) {
      expect(morseRes.headers.get('set-cookie')).toContain('pierre_intake_session=')
      expect(await morseRes.json()).toEqual({
        data: { text: 'Fuite dans la cuisine.' }
      })
    }
  })

  it('handles unlock flow, sliding cookie refresh, expiry, password/link invalidation, and logo endpoints', async () => {
    const rgbaPng = makeTestPng(6)

    const createdRes = await app.request(
      '/intakes',
      jsonReq(
        'POST',
        aliceCookie,
        sampleBody({
          tableName: 'gate_and_logo',
          publishToKnowledge: false,
          logo: rgbaPng.toBase64(),
          config: {
            form: {
              title: 'Collecte sécurisée',
              description: 'Description confidentielle.',
              notice: 'Notice confidentielle.',
              fields: [{ type: 'short_text', label: 'Objet', required: true }]
            },
            access: { passwords: ['secret-2026'], sessionMinutes: 10 },
            notifications: { frequency: 'none' }
          }
        })
      )
    )
    expect(createdRes.status).toBe(201)
    const created = ((await createdRes.json()) as { data: IntakeRecord }).data
    expect(created.logoVersion).toMatch(/^[0-9a-f]{12}$/)

    // Authenticated GET /intakes/:id/logo
    const authLogoRes = await app.request(`/intakes/${created.id}/logo`, {
      headers: { Cookie: bobCookie }
    })
    expect(authLogoRes.status).toBe(200)
    expect(authLogoRes.headers.get('content-type')).toBe('image/png')
    expect(authLogoRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(authLogoRes.headers.get('cache-control')).toBe('no-store')
    expect(Array.from(new Uint8Array(await authLogoRes.arrayBuffer()))).toEqual(Array.from(rgbaPng))

    const pubRes = await app.request(`/intakes/${created.id}/publish`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    })
    const published = ((await pubRes.json()) as { data: IntakeRecord }).data
    const token = published.token!

    // Public logo works even while locked; immutable when ?v matches, no-store otherwise, and inherits x-robots-tag
    const publicLogoImmutable = await app.request(
      `/repondre/${token}/logo?v=${published.logoVersion}`
    )
    expect(publicLogoImmutable.status).toBe(200)
    expect(publicLogoImmutable.headers.get('cache-control')).toContain('immutable')
    expect(publicLogoImmutable.headers.get('x-content-type-options')).toBe('nosniff')
    expect(publicLogoImmutable.headers.get('x-robots-tag')).toBe('noindex, nofollow')

    const publicLogoNoStore = await app.request(`/repondre/${token}/logo`)
    expect(publicLogoNoStore.status).toBe(200)
    expect(publicLogoNoStore.headers.get('cache-control')).toBe('no-store')

    // Oversized JSON payload on POST /intakes is rejected with 413 before JSON parsing
    const hugeBodyRes = await app.request(
      '/intakes',
      jsonReq('POST', aliceCookie, sampleBody({ logo: 'A'.repeat(1_200_000) }))
    )
    expect(hugeBodyRes.status).toBe(413)

    // Wrong password on /unlock -> 422 + rate-limited after 10 failures
    for (let i = 0; i < 10; i += 1) {
      const badUnlock = await app.request(`/repondre/${token}/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.55'
        },
        body: JSON.stringify({ password: 'nope' })
      })
      expect(badUnlock.status).toBe(422)
    }
    const limitedUnlock = await app.request(`/repondre/${token}/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.55'
      },
      body: JSON.stringify({ password: 'secret-2026' })
    })
    expect(limitedUnlock.status).toBe(429)

    // Valid unlock from fresh IP sets HttpOnly cookie and returns form
    const okUnlock = await app.request(`/repondre/${token}/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.56'
      },
      body: JSON.stringify({ password: 'secret-2026' })
    })
    expect(okUnlock.status).toBe(200)
    expect(okUnlock.headers.get('cache-control')).toBe('no-store')
    expect(okUnlock.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    const setCookieHeader = okUnlock.headers.get('set-cookie') ?? ''
    expect(setCookieHeader).toContain('pierre_intake_session=')
    expect(setCookieHeader).toContain('HttpOnly')
    expect(setCookieHeader).toContain('Max-Age=600')
    const cookiePair = setCookieHeader.split(';')[0]!
    const unlockBody = (await okUnlock.json()) as {
      data: { form: { description?: string }; initialSubmissionId: string }
    }
    expect(unlockBody.data.form.description).toBe('Description confidentielle.')
    expect(unlockBody.data.initialSubmissionId).toBeTruthy()

    // Subsequent GET with cookie is unlocked and refreshes cookie
    const unlockedPage = await app.request(`/repondre/${token}`, {
      headers: { Cookie: cookiePair }
    })
    expect(unlockedPage.status).toBe(200)
    expect(unlockedPage.headers.get('set-cookie')).toContain('pierre_intake_session=')
    const unlockedHtml = await unlockedPage.text()
    expect(unlockedHtml).toContain('"locked":false')
    expect(unlockedHtml).toContain('Description confidentielle.')
    expect(unlockedHtml).toContain(`/repondre/${token}/logo?v=${published.logoVersion}`)

    // Submission with valid cookie (no _password) succeeds and refreshes cookie
    const fd = new FormData()
    fd.set('_id', '0198f1a0-7b6c-7000-8000-000000000901')
    fd.set('objet', 'Chauffage')
    const cookieSubmit = await app.request(`/repondre/${token}`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
      body: fd
    })
    expect(cookieSubmit.status).toBe(201)
    expect(cookieSubmit.headers.get('set-cookie')).toContain('pierre_intake_session=')

    // Expired cookie -> 401 session_expired
    const expiredCookie = createIntakeSessionCookie(
      token,
      ['secret-2026'],
      10,
      Date.now() - 11 * 60_000
    ).split(';')[0]!
    const expiredSubmit = await app.request(`/repondre/${token}`, {
      method: 'POST',
      headers: { Cookie: expiredCookie },
      body: fd
    })
    expect(expiredSubmit.status).toBe(401)

    // Re-auth with valid _password + invalid form field returns 422 AND restores the session cookie
    const reauthInvalidFd = new FormData()
    reauthInvalidFd.set('_id', '0198f1a0-7b6c-7000-8000-000000000902')
    reauthInvalidFd.set('_password', 'secret-2026')
    reauthInvalidFd.set('objet', '')
    const reauthInvalidRes = await app.request(`/repondre/${token}`, {
      method: 'POST',
      body: reauthInvalidFd
    })
    expect(reauthInvalidRes.status).toBe(422)
    expect(reauthInvalidRes.headers.get('set-cookie')).toContain('pierre_intake_session=')

    // Password change immediately invalidates previous session cookie
    const patchPwRes = await app.request(
      `/intakes/${created.id}`,
      jsonReq('PATCH', aliceCookie, {
        config: {
          ...published.config,
          access: { passwords: ['secret-2027'], sessionMinutes: 10 }
        }
      })
    )
    expect(patchPwRes.status).toBe(200)
    const afterPwChange = await app.request(`/repondre/${token}`, {
      headers: { Cookie: cookiePair }
    })
    expect(await afterPwChange.text()).toContain('"locked":true')

    // Revoking link invalidates token + session cookie
    const newUnlock = await app.request(`/repondre/${token}/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.57'
      },
      body: JSON.stringify({ password: 'secret-2027' })
    })
    const cookieForOldToken = (newUnlock.headers.get('set-cookie') ?? '').split(';')[0]!
    const revokeRes = await app.request(`/intakes/${created.id}/revoke`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    })
    const revoked = ((await revokeRes.json()) as { data: IntakeRecord }).data
    const oldCookieOnNewToken = await app.request(`/repondre/${revoked.token}`, {
      headers: { Cookie: cookieForOldToken }
    })
    expect(await oldCookieOnNewToken.text()).toContain('"locked":true')
  })

  it('downloads attachments with non-Latin1 French filenames without failing Content-Disposition', async () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\nhello-unicode\n')
    const filename = 'Attestation d’assurance 150€ cœur.pdf'
    const created = (
      (await (
        await app.request(
          '/intakes',
          jsonReq(
            'POST',
            aliceCookie,
            sampleBody({
              tableName: 'pieces_unicode',
              publishToKnowledge: false,
              config: {
                form: {
                  title: 'Pièces',
                  fields: [
                    {
                      type: 'file',
                      label: 'Justificatif',
                      required: true,
                      accept: ['application/pdf'],
                      maxFiles: 1
                    }
                  ]
                },
                access: { passwords: [] },
                notifications: { frequency: 'none' }
              }
            })
          )
        )
      ).json()) as { data: IntakeRecord }
    ).data
    const published = (
      (await (
        await app.request(`/intakes/${created.id}/publish`, {
          method: 'POST',
          headers: { Cookie: aliceCookie }
        })
      ).json()) as { data: IntakeRecord }
    ).data

    const submissionId = '0198f1a0-7b6c-7000-8000-000000000777'
    const fd = new FormData()
    fd.set('_id', submissionId)
    fd.append('justificatif', new File([pdfBytes], filename, { type: 'application/pdf' }))
    const submitRes = await app.request(`/repondre/${published.token}`, {
      method: 'POST',
      body: fd
    })
    expect(submitRes.status).toBe(201)

    let docId: string
    {
      using db = openDatastore({ readonly: true })
      const doc = db
        .query<{ id_document: string }, [string]>(
          "SELECT id_document FROM documents WHERE module = 'collectes' AND id_dossier = ? LIMIT 1"
        )
        .get(published.id)
      expect(doc?.id_document).toBeTruthy()
      docId = doc!.id_document
    }

    const downloadRes = await app.request(`/documents/${encodeURIComponent(docId)}/content`, {
      headers: { Cookie: bobCookie }
    })
    expect(downloadRes.status).toBe(200)
    const disposition = downloadRes.headers.get('content-disposition') ?? ''
    expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(filename)}`)
    expect(Array.from(new Uint8Array(await downloadRes.arrayBuffer()))).toEqual(
      Array.from(pdfBytes)
    )

    // Collaborator isolation on /documents/:id/content: unrelated intake user gets 403
    await createTestUser({
      email: 'charlie@example.org',
      isAdministrator: false,
      moduleIds: ['intake'],
      profileId: null
    })
    const charlieCookie = await signInCookie('charlie@example.org')
    const deniedRes = await app.request(`/documents/${encodeURIComponent(docId)}/content`, {
      headers: { Cookie: charlieCookie }
    })
    expect(deniedRes.status).toBe(403)
  })
})
