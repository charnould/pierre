import { beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { join } from 'node:path'

import { Hono } from 'hono'

import { formatMasterKeyFile, generateMasterKeyEntry } from '../../../../../shared/crypto'
import { createApp } from '../../../../app'
import { allowedLlmUrl, getProviders, putProviders } from '../../../../routes/admin/providers'
import { getAdminSetup, getSetupFile } from '../../../../routes/setup/admin'
import type { User } from '../../../../utils/_schema'
import { authorizeAdministrator } from '../../../../utils/authorize-role'
import { openDatastore } from '../../../../utils/datastore-db'
import { initMasterKey, resetMasterKey } from '../../../../utils/master-key'
import { datastorePaths } from '../../../../utils/paths'
import {
  emptyProviders,
  loadProviders,
  PROVIDERS_SETUP_ID,
  readProviders,
  writeProviders
} from '../../../../utils/providers'
import {
  readSetupBytes,
  SetupError,
  setupFileContentType,
  writeSetup
} from '../../../../utils/setup-store'
import { withTestDatastore } from '../../../helpers/with-test-datastore'

withTestDatastore('providers_admin')
const adminUser: User = {
  email: 'admin@example.org',
  isAdministrator: true,
  moduleIds: [],
  chatbotIds: []
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', adminUser)
  await next()
})
app.get('/admin/providers', authorizeAdministrator, getProviders)
app.put('/admin/providers', authorizeAdministrator, putProviders)
app.get('/admin/setup', authorizeAdministrator, getAdminSetup)
app.get('/setup/:path{.+}', getSetupFile)

const guest = new Hono<{ Variables: { user: User } }>()
guest.use('*', async (c, next) => {
  c.set('user', { ...adminUser, isAdministrator: false })
  await next()
})
guest.put('/admin/providers', authorizeAdministrator, putProviders)
guest.get('/setup/:path{.+}', getSetupFile)

function put(body: unknown) {
  return app.request('/admin/providers', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
}

beforeEach(async () => {
  await writeProviders(emptyProviders())
})

function storedProviders(): string {
  const db = openDatastore({ readonly: true })
  try {
    const row = db
      .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
      .get(PROVIDERS_SETUP_ID)
    return row ? new TextDecoder().decode(row.value) : ''
  } finally {
    db.close()
  }
}

describe('prestataires', () => {
  it('n’affiche aucun secret et refuse un non-administrateur', async () => {
    const response = await app.request('/admin/providers')
    const body = await response.json()
    expect(JSON.stringify(body)).not.toContain('apiKey')
    expect(body.data.ai.configured).toBe(false)
    expect(body.data.email).toEqual({
      configured: false,
      domain: '',
      account: ''
    })
    expect(body.data.rcs).toEqual({ configured: false, from: '', secret: '' })
    expect(body.data.webhooks.rcs).toContain('/webhooks/rcs')
    const forbidden = await guest.request('/admin/providers', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    })
    expect(forbidden.status).toBe(403)
  })

  it('n’écrit pas une clé refusée et désactive les redirections lors du probe', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 401 })
    )
    const response = await put({
      group: 'ai',
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-refused',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'medium'
    })
    const init = fetchSpy.mock.calls[0]?.[1]
    fetchSpy.mockRestore()
    expect(init?.redirect).toBe('error')
    expect(response.status).toBe(400)
    expect(readProviders().llmApiKey).toBe('')
  })

  it('enregistre l’intelligence sans la renvoyer', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 })
    )
    const response = await put({
      group: 'ai',
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-ok',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'medium'
    })
    fetchSpy.mockRestore()
    expect(response.status).toBe(200)
    expect(JSON.stringify(await response.json())).not.toContain('sk-ok')
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.ai).toEqual({
      configured: true,
      hasKey: true,
      type: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-6.3-astra',
      effort: 'medium'
    })
    expect(storedProviders()).not.toContain('sk-ok')
    const modules = await (await app.request('/admin/setup')).json()
    expect(JSON.stringify(modules)).not.toContain('sk-ok')
    expect(JSON.stringify(modules)).not.toContain(PROVIDERS_SETUP_ID)
  })

  it('conserve le secret RCS et le renvoie à la lecture', async () => {
    const token = '00000000-0000-0000-0000-000000000001'
    const first = await put({
      group: 'rcs',
      rcsToken: token,
      rcsFrom: 'BAILLEUR'
    })
    const created = await first.json()
    expect(created.data.rcsSecret.length).toBeGreaterThanOrEqual(32)
    const again = await put({
      group: 'rcs',
      rcsToken: token,
      rcsFrom: 'BAILLEUR'
    })
    expect(await again.json()).toEqual({ data: {} })
    const kept = await put({ group: 'rcs', rcsToken: '', rcsFrom: 'AUTRE' })
    expect(await kept.json()).toEqual({ data: {} })
    expect(readProviders().rcsToken).toBe(token)
    expect(readProviders().rcsFrom).toBe('AUTRE')
    expect(readProviders().rcsSecret).toBe(created.data.rcsSecret)
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.rcs.secret).toBe(created.data.rcsSecret)
    const rotated = await put({ group: 'rcs', regenerateSecret: true })
    const next = await rotated.json()
    expect(next.data.rcsSecret).not.toBe(created.data.rcsSecret)
    const after = await (await app.request('/admin/providers')).json()
    expect(after.data.rcs.secret).toBe(next.data.rcsSecret)
    const chosen = 'ab'.repeat(32)
    const sent = await put({
      group: 'rcs',
      rcsToken: token,
      rcsFrom: 'BAILLEUR',
      rcsSecret: chosen
    })
    expect(await sent.json()).toEqual({ data: {} })
    const read = await (await app.request('/admin/providers')).json()
    expect(read.data.rcs.secret).toBe(chosen)
    const rejected = await put({
      group: 'rcs',
      rcsToken: token,
      rcsFrom: 'BAILLEUR',
      rcsSecret: 'court'
    })
    expect(rejected.status).toBe(400)
    expect(readProviders().rcsSecret).toBe(chosen)
  })

  it('garde la clé et change le modèle quand le champ est vide', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 })
    )
    await put({
      group: 'ai',
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-ok',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'medium'
    })
    fetchSpy.mockClear()
    const response = await put({
      group: 'ai',
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: '',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'xhigh'
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
    expect(response.status).toBe(200)
    expect(readProviders()).toMatchObject({
      llmApiKey: 'sk-ok',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'xhigh'
    })
  })

  it('chiffre toute la ligne en v2+AAD et refuse une autre clé maître', async () => {
    await writeProviders({
      ...emptyProviders(),
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-sealed',
      emailDomain: '  Example.ORG  ',
      mailevaClientId: 'client-1',
      mailevaUsername: 'sandbox.pierre',
      mailevaClientSecret: 'maileva-secret',
      mailevaPassword: 'maileva-password',
      mailevaTotpSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    })
    expect(readProviders().emailDomain).toBe('example.org')
    const stored = storedProviders()
    expect(stored.startsWith('v2.k1.')).toBe(true)
    expect(stored).not.toContain('sk-sealed')
    expect(stored).not.toContain('maileva-password')
    expect(stored).not.toContain('openai')
    const reloaded = await loadProviders()
    expect(reloaded).toMatchObject({
      llmType: 'openai',
      llmApiKey: 'sk-sealed',
      emailDomain: 'example.org',
      mailevaClientSecret: 'maileva-secret',
      mailevaPassword: 'maileva-password',
      mailevaTotpSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    })
    const keyPath = join(datastorePaths().root, 'pierre.key')
    const originalKey = await Bun.file(keyPath).text()
    try {
      // Different key material under the same kid fails GCM authentication
      await Bun.write(keyPath, formatMasterKeyFile([generateMasterKeyEntry('k1')]))
      resetMasterKey()
      await initMasterKey()
      await expect(loadProviders()).rejects.toThrow('Prestataires illisibles.')

      // Missing kid names the missing kid explicitly
      await Bun.write(keyPath, formatMasterKeyFile([generateMasterKeyEntry('k2')]))
      resetMasterKey()
      await initMasterKey()
      await expect(loadProviders()).rejects.toThrow('Clé maître « k1 » absente de pierre.key.')
    } finally {
      await Bun.write(keyPath, originalKey)
      resetMasterKey()
      await initMasterKey()
    }
    expect(readSetupBytes(PROVIDERS_SETUP_ID)).toBeNull()
    expect(setupFileContentType('toString')).toBeNull()
    expect((await guest.request('/setup/providers')).status).toBe(404)
    expect((await guest.request('/setup/toString')).status).toBe(404)
    expect((await app.request('/setup/providers')).status).toBe(404)
    await writeSetup(
      'global',
      new TextEncoder().encode('{"name":"PIERRE","timezone":"Europe/Paris"}')
    )
    expect((await guest.request('/setup/global')).status).toBe(404)
    await writeSetup('email/logo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))
    const logo = await guest.request('/setup/email/logo.png')
    expect(logo.status).toBe(200)
    expect(logo.headers.get('content-type')).toBe('image/png')
    await expect(writeSetup('providers', new TextEncoder().encode('{}'))).rejects.toBeInstanceOf(
      SetupError
    )
    const response = await put({
      group: 'ai',
      llmType: 'other',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-ok',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'medium'
    })
    expect(response.status).toBe(400)
  })

  it('enregistre openai-compatible et le sonde en Bearer', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 })
    )
    const response = await put({
      group: 'ai',
      llmType: 'openai-compatible',
      llmBaseUrl: 'https://api.mistral.ai/v1',
      llmApiKey: 'sk-ok',
      llmModel: 'mistral-small-latest',
      llmEffort: 'high'
    })
    const call = fetchSpy.mock.calls[0]
    fetchSpy.mockRestore()
    expect(response.status).toBe(200)
    expect(readProviders().llmType).toBe('openai-compatible')
    expect(call?.[0]).toBe('https://api.mistral.ai/v1/models')
    expect(call?.[1]?.headers).toMatchObject({
      authorization: 'Bearer sk-ok'
    })
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.ai.type).toBe('openai-compatible')
    expect(listed.data.ai.hasKey).toBe(true)
    expect(JSON.stringify(listed)).not.toContain('sk-ok')
  })

  it('autorise un serveur local openai-compatible en http sans clé et rejette http public / IMDS', async () => {
    expect(allowedLlmUrl('https://api.openai.com/v1')).toBe(true)
    expect(allowedLlmUrl('http://127.0.0.1:11434/v1')).toBe(true)
    expect(allowedLlmUrl('http://localhost:8080/v1')).toBe(true)
    expect(allowedLlmUrl('http://[::1]:8080/v1')).toBe(true)
    expect(allowedLlmUrl('http://10.0.1.20:8080/v1')).toBe(true)
    expect(allowedLlmUrl('http://172.16.4.2:8080/v1')).toBe(true)
    expect(allowedLlmUrl('http://192.168.1.50:11434/v1')).toBe(true)
    expect(allowedLlmUrl('http://api.openai.com/v1')).toBe(false)
    expect(allowedLlmUrl('http://169.254.169.254/latest')).toBe(false)
    expect(allowedLlmUrl('http://172.32.0.1:8080/v1')).toBe(false)
    expect(allowedLlmUrl('https://user:pass@api.openai.com/v1')).toBe(false)
    expect(allowedLlmUrl('file:///etc/passwd')).toBe(false)

    const publicHttp = await put({
      group: 'ai',
      llmType: 'openai-compatible',
      llmBaseUrl: 'http://api.mistral.ai/v1',
      llmApiKey: '',
      llmModel: 'mistral-small-latest',
      llmEffort: 'medium'
    })
    expect(publicHttp.status).toBe(400)

    const openaiNoKey = await put({
      group: 'ai',
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: '',
      llmModel: 'gpt-6.3-astra',
      llmEffort: 'medium'
    })
    expect(openaiNoKey.status).toBe(400)

    const fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 })
    )
    const localOk = await put({
      group: 'ai',
      llmType: 'openai-compatible',
      llmBaseUrl: 'http://127.0.0.1:11434/v1',
      llmApiKey: '',
      llmModel: 'qwen3:32b',
      llmEffort: 'medium'
    })
    const call = fetchSpy.mock.calls[0]
    fetchSpy.mockRestore()
    expect(localOk.status).toBe(200)
    expect(call?.[0]).toBe('http://127.0.0.1:11434/v1/models')
    expect(call?.[1]?.headers).toEqual({})
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.ai).toEqual({
      configured: true,
      hasKey: false,
      type: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3:32b',
      effort: 'medium'
    })
  })

  it('exige le groupe email complet et n’en renvoie pas le secret', async () => {
    const missing = await put({
      group: 'email',
      emailDomain: 'dribble.football'
    })
    expect(missing.status).toBe(400)
    const saved = await put({
      group: 'email',
      emailDomain: 'dribble.football',
      emailToken: '00000000-0000-0000-0000-000000000001',
      emailAccount: '00000000-0000-0000-0000-000000000002',
      emailSecret: 'signing-key'
    })
    expect(await saved.json()).toEqual({ data: {} })
    expect(readProviders().emailSecret).toBe('signing-key')
    const kept = await put({
      group: 'email',
      emailDomain: 'dribble.football',
      emailToken: '',
      emailAccount: '00000000-0000-0000-0000-000000000002',
      emailSecret: ''
    })
    expect(kept.status).toBe(200)
    expect(readProviders().emailToken).toBe('00000000-0000-0000-0000-000000000001')
    expect(readProviders().emailSecret).toBe('signing-key')
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.email).toEqual({
      configured: true,
      domain: 'dribble.football',
      account: '00000000-0000-0000-0000-000000000002'
    })
    expect(JSON.stringify(listed)).not.toContain('signing-key')
  })

  it('sert les icônes PIERRE par défaut puis laisse un organisme les remplacer', async () => {
    const server = createApp()
    const defaultSvg = await server.request('/branding/icons/icon.svg')
    expect(defaultSvg.status).toBe(200)
    expect(defaultSvg.headers.get('content-type')).toBe('image/svg+xml')
    expect(defaultSvg.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(defaultSvg.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await defaultSvg.text()).toContain('<svg')

    for (const path of [
      '/branding/icons/apple-touch-icon.png',
      '/branding/icons/icon-192.png',
      '/branding/icons/icon-512.png'
    ]) {
      const png = await server.request(path)
      expect(png.status).toBe(200)
      expect(png.headers.get('content-type')).toBe('image/png')
    }

    const favicon = await server.request('/favicon.ico')
    expect(favicon.status).toBe(200)
    expect(favicon.headers.get('content-type')).toBe('image/x-icon')

    const custom =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" fill="#123456"/></svg>'
    await writeSetup('chatbots/icons/icon.svg', new TextEncoder().encode(custom))
    const overridden = await server.request('/branding/icons/icon.svg')
    expect(overridden.status).toBe(200)
    expect(overridden.headers.get('content-type')).toBe('image/svg+xml')
    expect(overridden.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(overridden.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await overridden.text()).toContain('#123456')
  })
})
