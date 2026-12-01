import type { AuthContext } from '../../utils/authenticate-user'
import { openDatastore } from '../../utils/datastore-db'
import { syncKnowledgeProfiles } from '../../utils/knowledge/build-coordinator'
import {
  aboutReady,
  anyChatbotReady,
  deleteInternalChatbot,
  emailReady,
  readSetupBytes,
  repaymentReady,
  SetupError,
  setupFileContentType,
  ticketsReady,
  writeSetup
} from '../../utils/setup-store'

const TEXT = new Set([
  'global',
  'email/html',
  'about/AGENTS.md',
  'tickets',
  'tickets/AGENTS.md',
  'repayment',
  'repayment/AGENTS.md',
  'repayment/messages',
  'chatbots/default',
  'chatbots/default/AGENTS.md'
])

const CHATBOT_SETUP = /^chatbots\/([a-z0-9][a-z0-9_-]{0,63})(?:\/AGENTS\.md)?$/

function isSetupText(id: string): boolean {
  if (TEXT.has(id)) return true
  const match = CHATBOT_SETUP.exec(id)
  return Boolean(match && match[1] !== 'icons')
}

function texts(): Record<string, string | null> {
  const db = openDatastore()
  try {
    const rows = db
      .query<{ id: string; content: Uint8Array }, []>('SELECT id, content FROM setup')
      .all()
    const result: Record<string, string | null> = {}
    for (const id of TEXT) result[id] = null
    for (const row of rows) {
      if (!isSetupText(row.id)) continue
      result[row.id] = new TextDecoder().decode(row.content)
    }
    return result
  } finally {
    db.close()
  }
}

function binaries(): string[] {
  const db = openDatastore()
  try {
    return db
      .query<{ id: string }, []>('SELECT id FROM setup ORDER BY id')
      .all()
      .map((row) => row.id)
      .filter((id) => setupFileContentType(id) !== null)
  } finally {
    db.close()
  }
}

export const getAdminSetup = (c: AuthContext) =>
  c.json({
    texts: texts(),
    binaries: binaries(),
    ready: {
      email: emailReady(),
      'chatbots/default': anyChatbotReady(),
      tickets: ticketsReady() != null,
      repayment: repaymentReady() != null,
      'about/AGENTS.md': aboutReady() != null
    }
  })

function affectsKnowledgeProfiles(id: string): boolean {
  return (
    id === 'about/AGENTS.md' ||
    id === 'tickets' ||
    id.startsWith('tickets/') ||
    id === 'repayment' ||
    (id.startsWith('repayment/') && id !== 'repayment/messages') ||
    id.startsWith('chatbots/')
  )
}

export const putAdminSetup = async (c: AuthContext) => {
  const id = c.req.param('path') ?? ''
  if (!id || id.includes('..')) {
    return c.json({ error: { code: 'invalid', message: 'Pièce inconnue.' } }, 400)
  }
  try {
    await writeSetup(id, new Uint8Array(await c.req.arrayBuffer()))
    if (affectsKnowledgeProfiles(id)) await syncKnowledgeProfiles()
  } catch (error) {
    if (error instanceof SetupError) {
      return c.json({ error: { code: 'invalid', message: error.message } }, 400)
    }
    console.error('[setup.put]', error)
    return c.json({ error: { code: 'internal_error', message: 'Enregistrement impossible.' } }, 500)
  }
  return c.json({ data: { id } })
}

export const deleteAdminChatbot = (c: AuthContext) => {
  const id = c.req.param('id') ?? ''
  try {
    deleteInternalChatbot(id)
  } catch (error) {
    const message = error instanceof SetupError ? error.message : 'Suppression impossible.'
    return c.json({ error: { code: 'invalid', message } }, 400)
  }
  return c.json({ data: { id } })
}

export const getSetupFile = (c: AuthContext) => {
  const id = c.req.param('path') ?? ''
  const type = setupFileContentType(id)
  if (!type) return c.json({ error: { code: 'not_found', message: 'Pièce absente.' } }, 404)
  const content = readSetupBytes(id)
  if (!content) return c.json({ error: { code: 'not_found', message: 'Pièce absente.' } }, 404)
  const copy = new ArrayBuffer(content.byteLength)
  new Uint8Array(copy).set(content)
  return new Response(new Blob([copy]), { headers: { 'content-type': type } })
}
