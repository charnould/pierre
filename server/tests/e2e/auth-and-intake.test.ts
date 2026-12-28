import { expect, it } from 'bun:test'

import { createE2eView, e2eUrl, evaluate, navigate, waitForDom } from './launch-browser'

function extractSessionCookie(response: Response): string {
  const header = response.headers.get('set-cookie') ?? ''
  const cookie = header.split(';')[0]?.trim() ?? ''
  if (!cookie) throw new Error('Expected a session Set-Cookie header')
  return cookie
}

it('authenticates with Argon2id, publishes a public intake, submits it in Chrome, and revokes on sign-out', async () => {
  const unauthMe = await fetch(e2eUrl('/me'))
  expect(unauthMe.status).toBe(401)

  const signIn = await fetch(e2eUrl('/auth/sign-in/email'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@pierre-ia.org',
      password: 'e2e-password'
    })
  })
  expect(signIn.status).toBe(200)
  const cookie = extractSessionCookie(signIn)

  const meRes = await fetch(e2eUrl('/me'), { headers: { cookie } })
  expect(meRes.status).toBe(200)
  const meBody = (await meRes.json()) as { data: { email: string; isAdministrator: boolean } }
  expect(meBody.data.email).toBe('admin@pierre-ia.org')
  expect(meBody.data.isAdministrator).toBe(true)

  const createRes = await fetch(e2eUrl('/intakes'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      name: 'Enquête E2E',
      tableName: 'enquete_e2e',
      config: {
        form: {
          title: 'Collecte E2E',
          fields: [{ type: 'short_text', label: 'Nom du locataire', required: true }]
        }
      }
    })
  })
  expect(createRes.status).toBe(201)
  const created = (await createRes.json()) as { data: { id: string } }

  const publishRes = await fetch(e2eUrl(`/intakes/${created.data.id}/publish`), {
    method: 'POST',
    headers: { cookie }
  })
  expect(publishRes.status).toBe(200)
  const published = (await publishRes.json()) as { data: { token: string } }
  expect(published.data.token).toBeTruthy()

  await using view = createE2eView()
  await navigate(view, e2eUrl(`/repondre/${published.data.token}`))
  await waitForDom(view, 'document.querySelector(\'form input[name="nom_du_locataire"]\') !== null')
  expect(await evaluate<string>(view, 'document.body.innerText')).toContain('Collecte E2E')

  await evaluate<void>(
    view,
    `(() => {
      const input = document.querySelector('form input[name="nom_du_locataire"]')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Ada Martin')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      document.querySelector('form button[type="submit"]').click()
    })()`
  )

  await waitForDom(view, 'document.body.innerText.includes("Réponse enregistrée")')

  const listRes = await fetch(e2eUrl('/intakes'), { headers: { cookie } })
  expect(listRes.status).toBe(200)
  const listed = (await listRes.json()) as {
    data: Array<{ id: string; submissionCount: number }>
  }
  expect(listed.data.find((entry) => entry.id === created.data.id)?.submissionCount).toBe(1)

  const signOut = await fetch(e2eUrl('/auth/sign-out'), {
    method: 'POST',
    headers: { cookie }
  })
  expect(signOut.status).toBe(200)
  expect((await fetch(e2eUrl('/me'), { headers: { cookie } })).status).toBe(401)
})
