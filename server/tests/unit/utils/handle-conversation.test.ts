import { Database } from 'bun:sqlite'
import { describe, expect, it, setSystemTime } from 'bun:test'

import { AiContextSchema, type ChatbotConfig } from '../../../utils/_schema'
import {
  findConversationOwner,
  initMentionConversation,
  listConversations,
  saveReply
} from '../../../utils/handle-conversation'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('handle_conversation', {
  scope: 'each',
  beforeCleanup: () => {
    setSystemTime()
  }
})
const config: ChatbotConfig = {
  id: 'default',
  display: 'PIERRE',
  capabilities: ['knowledge:reference', 'knowledge:public'],
  trace: 'none',
  attachments: false,
  greetings: ['Bonjour'],
  examples: ['Question'],
  disclaimer: 'Vérifier.'
}

describe('save_reply and owner_key', () => {
  it('stores each turn on one conversation row with canonical owner_key', async () => {
    setSystemTime(new Date('2012-12-12T12:05:00.000Z'))
    const user = await AiContextSchema.parseAsync({
      conv_id: 'c1',
      config,
      role: 'user',
      content: 'Bonjour',
      user_email: 'Alice@Example.org',
      custom_data: { raw: [] }
    })
    const assistant = await AiContextSchema.parseAsync({
      conv_id: 'c1',
      config,
      role: 'assistant',
      content: 'Je suis Pierre !',
      user_email: 'alice@example.org',
      custom_data: { raw: ['julie', '456.56'] }
    })

    await saveReply(user)
    setSystemTime(new Date('2012-12-12T12:05:01.000Z'))
    await saveReply(assistant)
    await saveReply(assistant)

    using db = new Database(paths.database)
    const row = db
      .query<
        {
          id: string
          config_id: string
          user_email: string | null
          owner_key: string | null
          messages: string
        },
        []
      >('SELECT id, config_id, user_email, owner_key, messages FROM conversations')
      .get()
    expect(row).toMatchObject({
      id: 'c1',
      config_id: 'default',
      user_email: 'alice@example.org',
      owner_key: 'staff:alice@example.org'
    })
    expect(findConversationOwner('c1')).toBe('staff:alice@example.org')
    const messages = JSON.parse(row!.messages) as Array<{
      role: string
      content: string
    }>
    expect(messages.map(({ role, content }) => ({ role, content }))).toEqual([
      { role: 'user', content: 'Bonjour' },
      { role: 'assistant', content: 'Je suis Pierre !' },
      { role: 'assistant', content: 'Je suis Pierre !' }
    ])
  })

  it('keeps owner_key and user_email immutable on ON CONFLICT updates', async () => {
    setSystemTime(new Date('2026-04-01T10:00:00.000Z'))
    const anon = await AiContextSchema.parseAsync({
      conv_id: 'c-anon',
      config,
      role: 'user',
      content: 'Question publique',
      user_email: null,
      custom_data: { raw: [] }
    })
    await saveReply(anon)

    setSystemTime(new Date('2026-04-01T10:01:00.000Z'))
    const hijack = await AiContextSchema.parseAsync({
      conv_id: 'c-anon',
      config,
      role: 'user',
      content: 'Tentative',
      user_email: 'mallory@example.org',
      custom_data: { raw: [] }
    })
    await saveReply(hijack, 'staff:mallory@example.org')

    using db = new Database(paths.database)
    const row = db
      .query<{ user_email: string | null; owner_key: string | null }, [string]>(
        'SELECT user_email, owner_key FROM conversations WHERE id = ?'
      )
      .get('c-anon')
    expect(row).toEqual({ user_email: null, owner_key: null })
    expect(findConversationOwner('c-anon')).toBeNull()
  })

  it('records staff owner_key on mention conversations and filters audience by owner_key', async () => {
    setSystemTime(new Date('2026-04-01T10:00:00.000Z'))
    await saveReply(
      await AiContextSchema.parseAsync({
        conv_id: 'c-public',
        config,
        role: 'user',
        content: 'Bonjour public',
        user_email: null,
        custom_data: { raw: [] }
      })
    )
    setSystemTime(new Date('2026-04-01T10:01:00.000Z'))
    initMentionConversation({
      convId: 'c-mention',
      userEmail: 'claire@example.org',
      userMessage: 'Bonjour @agent'
    })
    setSystemTime(new Date('2026-04-01T10:02:00.000Z'))
    await saveReply(
      await AiContextSchema.parseAsync({
        conv_id: 'c-auto',
        config,
        role: 'user',
        content: 'Rapport hebdo',
        user_email: 'claire@example.org',
        custom_data: { raw: [] }
      }),
      'automation:auto-42'
    )

    expect(findConversationOwner('c-public')).toBeNull()
    expect(findConversationOwner('c-mention')).toBe('staff:claire@example.org')
    expect(findConversationOwner('c-auto')).toBe('automation:auto-42')

    const pub = listConversations({ audience: 'public' })
    expect(pub.conversations.map((c) => c.convId)).toEqual(['c-public'])

    const staff = listConversations({ audience: 'collaborator' })
    expect(staff.conversations.map((c) => c.convId)).toEqual(['c-mention'])

    const all = listConversations({})
    expect(all.conversations.map((c) => c.convId)).toEqual(['c-auto', 'c-mention', 'c-public'])
  })

  it('ignores contexts that only carry a config id', async () => {
    const context = {
      conv_id: 'c2',
      config: 'default',
      role: 'user',
      content: 'Bonjour',
      custom_data: { raw: [] }
    } as unknown as Parameters<typeof saveReply>[0]

    await saveReply(context)

    using db = new Database(paths.database)
    expect(
      db.query<{ count: number }, []>('SELECT COUNT(*) AS count FROM conversations').get()?.count
    ).toBe(0)
  })
})
