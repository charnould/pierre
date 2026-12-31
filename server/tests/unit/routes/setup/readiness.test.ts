import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { getAdminSetup } from '../../../../routes/setup/admin'
import { getSetup } from '../../../../routes/setup/get'
import type { User } from '../../../../utils/_schema'
import { createOttoToken, revokeOttoToken } from '../../../../utils/otto-tokens'
import {
  defaultChatbotReady,
  deleteInternalChatbot,
  writeSetup
} from '../../../../utils/setup-store'
import { withTestDatastore } from '../../../helpers/with-test-datastore'

withTestDatastore('setup_chatbot_readiness', {
  scope: 'each',
  init: 'migrate'
})

function app() {
  const routed = new Hono<{ Variables: { user: User } }>()
  routed.use('*', async (c, next) => {
    c.set('user', {
      email: 'admin@example.org',
      isAdministrator: true,
      moduleIds: [],
      profileId: null
    })
    await next()
  })
  routed.get('/setup', getSetup)
  routed.get('/admin/setup', getAdminSetup)
  return routed
}

describe('setup chatbot readiness routes', () => {
  it('marks chatbot ready in /setup and /admin/setup with only an internal agent configured', async () => {
    const routed = app()

    const emptySetup = (await (await routed.request('/setup')).json()) as {
      data: { chatbot: boolean; timezone: string }
    }
    const emptyAdmin = (await (await routed.request('/admin/setup')).json()) as {
      texts: Record<string, string | null>
      ready: Record<string, boolean>
    }
    expect(emptySetup.data.chatbot).toBe(false)
    expect(emptySetup.data.timezone).toBe('Europe/Paris')
    expect(emptyAdmin.ready['chatbots/default']).toBe(false)
    expect(emptyAdmin.texts['chatbots/default']).toBeNull()
    expect(emptyAdmin.texts['chatbots/default/AGENTS.md']).toBeNull()

    await writeSetup(
      'chatbots/cadre-astreinte',
      new TextEncoder().encode(
        JSON.stringify({
          id: 'cadre-astreinte',
          display: "Cadre d'astreinte",
          capabilities: [
            'records',
            'knowledge:reference',
            'knowledge:public',
            'knowledge:internal'
          ],
          trace: 'collapsed',
          attachments: true,
          greetings: ["Que s'est-il passé ?"],
          examples: ['Quelle est la procédure ?'],
          disclaimer: 'Vérifiez.'
        })
      )
    )
    await writeSetup('chatbots/cadre-astreinte/AGENTS.md', new TextEncoder().encode('réfléchis'))

    expect(defaultChatbotReady()).toBeNull()

    const internalSetup = (await (await routed.request('/setup')).json()) as {
      data: { chatbot: boolean }
    }
    const internalAdmin = (await (await routed.request('/admin/setup')).json()) as {
      ready: Record<string, boolean>
    }
    expect(internalSetup.data.chatbot).toBe(true)
    expect(internalAdmin.ready['chatbots/default']).toBe(true)

    deleteInternalChatbot('cadre-astreinte')

    const afterDelete = (await (await routed.request('/setup')).json()) as {
      data: { chatbot: boolean; erpOutboundReady: boolean }
    }
    expect(afterDelete.data.chatbot).toBe(false)
    expect(afterDelete.data.erpOutboundReady).toBe(false)

    // erpOutboundReady reflects pull or all OTTO tokens only
    const pushOnly = createOttoToken('push-only', 'push')
    const afterPush = (await (await routed.request('/setup')).json()) as {
      data: { erpOutboundReady: boolean }
    }
    expect(afterPush.data.erpOutboundReady).toBe(false)

    const pullToken = createOttoToken('pull-erp', 'pull')
    const afterPull = (await (await routed.request('/setup')).json()) as {
      data: { erpOutboundReady: boolean }
    }
    expect(afterPull.data.erpOutboundReady).toBe(true)

    revokeOttoToken(pullToken.summary.id)
    revokeOttoToken(pushOnly.summary.id)
    const afterRevoke = (await (await routed.request('/setup')).json()) as {
      data: { erpOutboundReady: boolean }
    }
    expect(afterRevoke.data.erpOutboundReady).toBe(false)
  })
})
