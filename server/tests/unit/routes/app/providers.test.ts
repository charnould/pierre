import { beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { join } from 'node:path'

import { Hono } from 'hono'

import {
  formatMasterKeyFile,
  generateMasterKeyEntry,
  sealAesGcm
} from '../../../../../shared/crypto'
import { createApp } from '../../../../app'
import { allowedLlmUrl, getProviders, putProviders } from '../../../../routes/admin/providers'
import { getAdminSetup, getSetupFile } from '../../../../routes/setup/admin'
import type { User } from '../../../../utils/_schema'
import { authorizeAdministrator } from '../../../../utils/authorize-role'
import { openDatastore } from '../../../../utils/datastore-db'
import { ensureMasterKey, initMasterKey, resetMasterKey } from '../../../../utils/master-key'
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
  profileId: null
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
      provider: '',
      configured: false,
      domain: ''
    })
    expect(body.data.mobile).toEqual({ provider: '', configured: false })
    expect(body.data.mail).toEqual({ provider: '', configured: false })
    expect(body.data.webhooks.mobile).toContain('/webhooks/rcs')
    expect(body.data.webhooks.email).toContain('/webhooks/email')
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

  it('conserve le secret mobile et le renvoie à la lecture', async () => {
    const token = '00000000-0000-0000-0000-000000000001'
    const first = await put({
      group: 'mobile',
      provider: 'cm',
      token,
      from: 'BAILLEUR'
    })
    const created = await first.json()
    expect(created.data.secret.length).toBeGreaterThanOrEqual(32)
    const again = await put({
      group: 'mobile',
      provider: 'cm',
      token,
      from: 'BAILLEUR'
    })
    expect(await again.json()).toEqual({ data: {} })
    const kept = await put({ group: 'mobile', provider: 'cm', token: '', from: 'AUTRE' })
    expect(await kept.json()).toEqual({ data: {} })
    expect(readProviders().mobile).toEqual({
      provider: 'cm',
      token,
      from: 'AUTRE',
      secret: created.data.secret
    })
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.mobile.secret).toBe(created.data.secret)
    const rotated = await put({ group: 'mobile', provider: 'cm', regenerateSecret: true })
    const next = await rotated.json()
    expect(next.data.secret).not.toBe(created.data.secret)
    const after = await (await app.request('/admin/providers')).json()
    expect(after.data.mobile.secret).toBe(next.data.secret)
    const chosen = 'ab'.repeat(32)
    const sent = await put({
      group: 'mobile',
      provider: 'cm',
      token,
      from: 'BAILLEUR',
      secret: chosen
    })
    expect(await sent.json()).toEqual({ data: {} })
    const read = await (await app.request('/admin/providers')).json()
    expect(read.data.mobile.secret).toBe(chosen)
    const rejected = await put({
      group: 'mobile',
      provider: 'cm',
      token,
      from: 'BAILLEUR',
      secret: 'court'
    })
    expect(rejected.status).toBe(400)
    const mobile = readProviders().mobile
    expect(mobile.provider === 'cm' ? mobile.secret : '').toBe(chosen)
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

  it('chiffre toute la ligne en v3+AAD, migre v2→v3 une fois et refuse une autre clé maître', async () => {
    await writeProviders({
      ...emptyProviders(),
      llmType: 'openai',
      llmBaseUrl: 'https://api.openai.com/v1',
      llmApiKey: 'sk-sealed',
      email: {
        provider: 'cm',
        domain: '  Example.ORG  ',
        token: 't',
        account: 'a',
        secret: 's'
      },
      mail: {
        provider: 'maileva',
        clientId: 'client-1',
        username: 'sandbox.pierre',
        senderId: '',
        address: '',
        clientSecret: 'maileva-secret',
        password: 'maileva-password',
        totpSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
      }
    })
    const emailAfterWrite = readProviders().email
    expect(emailAfterWrite.provider === 'cm' ? emailAfterWrite.domain : '').toBe('example.org')
    const stored = storedProviders()
    expect(stored.startsWith('v2.k1.')).toBe(true)
    expect(stored).not.toContain('sk-sealed')
    expect(stored).not.toContain('maileva-password')
    expect(stored).not.toContain('openai')
    const reloaded = await loadProviders()
    expect(reloaded).toMatchObject({
      llmType: 'openai',
      llmApiKey: 'sk-sealed',
      email: { provider: 'cm', domain: 'example.org' },
      mail: {
        provider: 'maileva',
        clientSecret: 'maileva-secret',
        password: 'maileva-password',
        totpSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
      }
    })

    // Cutover unique v2 (plat) -> v3 (discriminé)
    const master = await ensureMasterKey()
    const active = master.providersKeys.get(master.activeKid)!
    const legacyV2 = await sealAesGcm(
      active,
      master.activeKid,
      JSON.stringify({
        llmType: 'openai',
        llmBaseUrl: 'https://api.openai.com/v1',
        llmApiKey: 'sk-v2',
        emailDomain: 'Legacy.ORG',
        emailToken: '00000000-0000-0000-0000-000000000001',
        emailAccount: '00000000-0000-0000-0000-000000000002',
        emailSecret: 'v2-email-secret',
        rcsFrom: 'GDH',
        rcsToken: '00000000-0000-0000-0000-000000000003',
        rcsSecret: 'ab'.repeat(32)
      }),
      'settings:providers:v2'
    )
    const writeDb = openDatastore()
    try {
      writeDb.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [PROVIDERS_SETUP_ID, new TextEncoder().encode(legacyV2)]
      )
    } finally {
      writeDb.close()
    }
    const migrated = await loadProviders()
    expect(migrated).toMatchObject({
      llmApiKey: 'sk-v2',
      email: {
        provider: 'cm',
        domain: 'legacy.org',
        secret: 'v2-email-secret'
      },
      mobile: {
        provider: 'cm',
        from: 'GDH',
        secret: 'ab'.repeat(32)
      },
      mail: { provider: '' }
    })
    // Re-sealed in v3 immediately (ciphertext changed)
    expect(storedProviders()).not.toBe(legacyV2)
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

  it('exige le groupe email complet (CM.com et MailPace) et n’en renvoie pas les secrets', async () => {
    const missing = await put({
      group: 'email',
      provider: 'cm',
      domain: 'dribble.football'
    })
    expect(missing.status).toBe(400)
    const saved = await put({
      group: 'email',
      provider: 'cm',
      domain: 'dribble.football',
      token: '00000000-0000-0000-0000-000000000001',
      account: '00000000-0000-0000-0000-000000000002',
      secret: 'signing-key'
    })
    expect(await saved.json()).toEqual({ data: {} })
    expect(readProviders().email).toEqual({
      provider: 'cm',
      domain: 'dribble.football',
      token: '00000000-0000-0000-0000-000000000001',
      account: '00000000-0000-0000-0000-000000000002',
      secret: 'signing-key'
    })
    const kept = await put({
      group: 'email',
      provider: 'cm',
      domain: 'dribble.football',
      token: '',
      account: '00000000-0000-0000-0000-000000000002',
      secret: ''
    })
    expect(kept.status).toBe(200)
    expect(readProviders().email).toEqual({
      provider: 'cm',
      domain: 'dribble.football',
      token: '00000000-0000-0000-0000-000000000001',
      account: '00000000-0000-0000-0000-000000000002',
      secret: 'signing-key'
    })
    const listed = await (await app.request('/admin/providers')).json()
    expect(listed.data.email).toEqual({
      provider: 'cm',
      configured: true,
      domain: 'dribble.football',
      account: '00000000-0000-0000-0000-000000000002'
    })
    expect(JSON.stringify(listed)).not.toContain('signing-key')

    // Bascule vers MailPace : exige les nouveaux secrets + clé Ed25519 valide
    const badMp = await put({
      group: 'email',
      provider: 'mailpace',
      domain: 'courrier.bailleur.fr',
      token: 'mp-token',
      webhookKey: 'not-a-valid-key'
    })
    expect(badMp.status).toBe(400)

    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)).toBase64()
    const savedMp = await put({
      group: 'email',
      provider: 'mailpace',
      domain: 'courrier.bailleur.fr',
      token: 'mp-token',
      webhookKey: rawPub
    })
    expect(savedMp.status).toBe(200)
    expect(readProviders().email).toEqual({
      provider: 'mailpace',
      domain: 'courrier.bailleur.fr',
      token: 'mp-token',
      webhookKey: rawPub
    })
    const listedMp = await (await app.request('/admin/providers')).json()
    expect(listedMp.data.email).toEqual({
      provider: 'mailpace',
      configured: true,
      domain: 'courrier.bailleur.fr'
    })
    expect(JSON.stringify(listedMp)).not.toContain('mp-token')
    expect(JSON.stringify(listedMp)).not.toContain(rawPub)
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
