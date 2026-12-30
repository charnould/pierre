import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { createGetAiBootController } from '../../../../routes/chat/config'
import type { ChatbotConfig, User } from '../../../../utils/_schema'
import { authenticate } from '../../../../utils/authenticate-user'
import { listAccessibleChatbots } from '../../../../utils/chatbot-config'

const publicOn: ChatbotConfig = {
  id: 'default',
  display: 'Public',
  community_knowledge: true,
  trace: 'none',
  attachments: true,
  examples: [],
  disclaimer: null
}

const interne: ChatbotConfig = {
  id: 'interne',
  display: 'Interne',
  access: 'all',
  community_knowledge: false,
  trace: 'none',
  attachments: false
}

const restricted: ChatbotConfig = {
  id: 'direction',
  display: 'Direction',
  access: 'admin',
  community_knowledge: false,
  trace: 'none',
  attachments: false
}

async function load(id: string): Promise<ChatbotConfig> {
  if (id === 'default') return publicOn
  if (id === 'interne') return interne
  if (id === 'direction') return restricted
  throw new Error('missing')
}

describe('GET /chat/config', () => {
  it('returns 401 for anonymous requests', async () => {
    const app = new Hono()
    app.get('/chat/config', authenticate, createGetAiBootController({ loadConfig: load }))
    const response = await app.request('/chat/config')
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({
      error: { code: 'unauthorized', message: 'Authentication required' }
    })
  })

  it('lists the public agent plus accessible internal chatbots and selects first internal by default', async () => {
    const app = new Hono<{ Variables: { user: User } }>()
    app.use('*', async (c, next) => {
      c.set('user', {
        email: 'boot-test@pierre-ia.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      })
      await next()
    })
    app.get(
      '/chat/config',
      createGetAiBootController({
        loadConfig: load,
        listAccessible: (user, loadConfig) =>
          listAccessibleChatbots(user, loadConfig, () => ['interne', 'direction'])
      })
    )

    const response = await app.request('/chat/config')
    expect(response.status).toBe(200)
    const { data: boot } = (await response.json()) as {
      data: {
        configId: string
        dataParam: string
        displayableConfigs: { id: string }[]
      }
    }
    expect(boot.dataParam).toBe('')
    expect(boot.configId).toBe('interne')
    expect(boot.displayableConfigs.map(({ id }) => id).toSorted()).toEqual(['default', 'interne'])
  })

  it('falls back to default when no internal chatbot is accessible', async () => {
    const app = new Hono<{ Variables: { user: User } }>()
    app.use('*', async (c, next) => {
      c.set('user', {
        email: 'boot-test@pierre-ia.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      })
      await next()
    })
    app.get(
      '/chat/config',
      createGetAiBootController({
        loadConfig: load,
        listAccessible: (user, loadConfig) =>
          listAccessibleChatbots(user, loadConfig, () => ['direction'])
      })
    )

    const response = await app.request('/chat/config')
    expect(response.status).toBe(200)
    const { data: boot } = (await response.json()) as {
      data: {
        configId: string
        displayableConfigs: { id: string }[]
      }
    }
    expect(boot.configId).toBe('default')
    expect(boot.displayableConfigs.map(({ id }) => id)).toEqual(['default'])
  })

  it('rejects authenticated users when no public or internal chatbot is accessible', async () => {
    const app = new Hono<{ Variables: { user: User } }>()
    app.use('*', async (c, next) => {
      c.set('user', {
        email: 'without-chatbot@pierre-ia.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      })
      await next()
    })
    app.get(
      '/chat/config',
      createGetAiBootController({
        loadConfig: async () => {
          throw new Error('missing')
        },
        listAccessible: (user, loadConfig) => listAccessibleChatbots(user, loadConfig, () => [])
      })
    )

    const response = await app.request('/chat/config')
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: {
        code: 'forbidden',
        message: 'Chatbot configuration access denied'
      }
    })
  })
})
