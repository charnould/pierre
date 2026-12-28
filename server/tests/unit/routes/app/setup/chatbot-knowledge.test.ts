import { describe, expect, it } from 'bun:test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { Hono } from 'hono'

import { putAdminSetup } from '../../../../../routes/setup/admin'
import { syncKnowledgeProfiles } from '../../../../../utils/knowledge/build-coordinator'
import { listKnowledgeBuilds } from '../../../../../utils/knowledge/knowledge-builds'
import { writeSetup } from '../../../../../utils/setup-store'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

const app = new Hono()
app.put('/setup/:path{.+}', putAdminSetup)

const CHATBOT_ID = 'cadre_astreinte'

function chatbot(communityKnowledge: boolean) {
  return new TextEncoder().encode(
    JSON.stringify({
      id: CHATBOT_ID,
      display: 'Cadre astreinte',
      community_knowledge: communityKnowledge,
      trace: 'none',
      attachments: false,
      greetings: ['Bonjour'],
      examples: ['Question'],
      disclaimer: 'Vérifier.'
    })
  )
}

const paths = withTestDatastore('chatbot-knowledge', {
  scope: 'each',
  init: 'migrate',
  afterInit: async (p) => {
    await mkdir(p.knowledge, { recursive: true })
  }
})

describe('setup profile knowledge sync', () => {
  it('builds sqlite when a chatbot becomes complete, rebuilds on flag change, and skips consigne-only edits', async () => {
    await writeSetup(`chatbots/${CHATBOT_ID}`, chatbot(false))
    await syncKnowledgeProfiles()
    expect(await Bun.file(join(paths.knowledge, CHATBOT_ID, 'db.sqlite')).exists()).toBe(false)

    await writeSetup(
      `chatbots/${CHATBOT_ID}/AGENTS.md`,
      new TextEncoder().encode('Consigne astreinte.')
    )
    await syncKnowledgeProfiles()
    expect(await Bun.file(join(paths.knowledge, CHATBOT_ID, 'db.sqlite')).exists()).toBe(true)
    expect(await Bun.file(join(paths.knowledge, CHATBOT_ID, 'AGENTS.md')).exists()).toBe(false)
    const builds = listKnowledgeBuilds().length

    await writeSetup(
      `chatbots/${CHATBOT_ID}/AGENTS.md`,
      new TextEncoder().encode('Consigne mise à jour.')
    )
    await syncKnowledgeProfiles()
    expect(listKnowledgeBuilds()).toHaveLength(builds)
    expect(await Bun.file(join(paths.knowledge, CHATBOT_ID, 'AGENTS.md')).exists()).toBe(false)

    await writeSetup(`chatbots/${CHATBOT_ID}`, chatbot(true))
    await syncKnowledgeProfiles()
    expect(listKnowledgeBuilds()).toHaveLength(builds + 1)
  }, 60_000)

  it('builds sqlite for the built-in report profile without admin setup and skips rebuild on repeat sync', async () => {
    await syncKnowledgeProfiles()
    expect(await Bun.file(join(paths.knowledge, 'report', 'db.sqlite')).exists()).toBe(true)
    const builds = listKnowledgeBuilds().length

    await syncKnowledgeProfiles()
    expect(listKnowledgeBuilds()).toHaveLength(builds)
  }, 60_000)

  it('does not trigger a knowledge build when saving unrelated setup entries', async () => {
    const response = await app.request('/setup/global', {
      method: 'PUT',
      body: JSON.stringify({ name: 'PIERRE', timezone: 'Europe/Paris' })
    })
    expect(response.status).toBe(200)
    expect(listKnowledgeBuilds()).toHaveLength(0)
  })
})
