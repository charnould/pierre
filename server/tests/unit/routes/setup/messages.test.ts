import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import { verifyModuleMessage } from '../../../../routes/setup/messages'
import type { User } from '../../../../utils/_schema'
import { authorizeAdministrator } from '../../../../utils/authorize-role'

function app(administrator: boolean) {
  const routed = new Hono<{ Variables: { user: User } }>()
  routed.use('*', async (c, next) => {
    c.set('user', {
      email: 'alice@example.org',
      isAdministrator: administrator,
      moduleIds: ['repayment', 'relocation'],
      profileId: null
    })
    await next()
  })
  routed.post('/verify', authorizeAdministrator, verifyModuleMessage)
  return routed
}

const RCS = JSON.stringify({
  group: 'RCS',
  action: 'Relancer',
  label: 'Relance',
  body: 'Bonjour.',
  choices: []
})

const RELOC_EMAIL = `---
group: Candidats
action: Contacter un candidat
to: candidat
label: Visite
subject: Visite {{ id_lot }}
---
Bonjour {{ nom_destinataire }}.`

describe('module message routes', () => {
  test('verifies repayment (default) and relocation messages without writing and refuses non-admins', async () => {
    const ok = await app(true).request('/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: RCS })
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({
      data: { kind: 'rcs', label: 'Relance' }
    })

    const relocOk = await app(true).request('/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: RELOC_EMAIL, module: 'relocation' })
    })
    expect(relocOk.status).toBe(200)
    expect(await relocOk.json()).toMatchObject({
      data: { kind: 'email', to: 'candidat' }
    })

    const invalid = await app(true).request('/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '{ "channel": "rcs" }' })
    })
    expect(invalid.status).toBe(400)

    const refused = await app(false).request('/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: RCS })
    })
    expect(refused.status).toBe(403)
  })
})
