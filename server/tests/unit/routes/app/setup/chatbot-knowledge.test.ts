import { describe, expect, it } from 'bun:test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { syncChatbotKnowledge } from '../../../../../routes/setup/admin'
import { listKnowledgeBuilds } from '../../../../../utils/knowledge/knowledge-builds'
import { writeSetup } from '../../../../../utils/setup-store'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

const id = 'cadre_astreinte'

const chatbot = (community_knowledge: boolean) =>
  new TextEncoder().encode(
    JSON.stringify({
      id,
      display: 'Cadre astreinte',
      community_knowledge,
      trace: 'none',
      attachments: false,
      greetings: ['Bonjour'],
      examples: ['Question'],
      disclaimer: 'Vérifier.'
    })
  )

const paths = withTestDatastore('chatbot-knowledge', {
  scope: 'each',
  init: 'migrate',
  afterInit: async (p) => {
    await mkdir(p.knowledge, { recursive: true })
  }
})

describe('chatbot knowledge sync', () => {
  it('builds sqlite when the agent becomes complete, then rewrites only the consigne', async () => {
    await writeSetup(`chatbots/${id}`, chatbot(false))
    await syncChatbotKnowledge(id, `chatbots/${id}`, null)
    expect(await Bun.file(join(paths.knowledge, id, 'db.sqlite')).exists()).toBe(false)

    await writeSetup(`chatbots/${id}/AGENTS.md`, new TextEncoder().encode('Consigne astreinte.'))
    await syncChatbotKnowledge(id, `chatbots/${id}/AGENTS.md`, null)
    expect(await Bun.file(join(paths.knowledge, id, 'db.sqlite')).exists()).toBe(true)
    expect(await Bun.file(join(paths.knowledge, id, 'AGENTS.md')).text()).toContain(
      'Consigne astreinte.'
    )
    const builds = listKnowledgeBuilds().length

    await writeSetup(`chatbots/${id}/AGENTS.md`, new TextEncoder().encode('Consigne mise à jour.'))
    await syncChatbotKnowledge(id, `chatbots/${id}/AGENTS.md`, false)
    expect(listKnowledgeBuilds()).toHaveLength(builds)
    expect(await Bun.file(join(paths.knowledge, id, 'AGENTS.md')).text()).toBe(
      'Consigne mise à jour.'
    )

    await Bun.write(join(paths.knowledge, id, 'AGENTS.md'), 'laisse')
    await syncChatbotKnowledge(id, `chatbots/${id}`, false)
    expect(await Bun.file(join(paths.knowledge, id, 'AGENTS.md')).text()).toBe('laisse')
  }, 60_000)
})
