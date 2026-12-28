import type { AuthContext } from '../../utils/authenticate-user'
import { readDatastore } from '../../utils/datastore-db'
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
  'report/AGENTS.md',
  'tickets',
  'tickets/AGENTS.md',
  'repayment',
  'repayment/AGENTS.md',
  'repayment/messages',
  'relocation',
  'relocation/AGENTS.md',
  'relocation/messages',
  'insurance',
  'insurance/AGENTS.md',
  'insurance/messages',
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
  const { db } = readDatastore()
  const rows = db
    .query<{ key: string; value: Uint8Array }, []>('SELECT key, value FROM settings')
    .all()
  const result: Record<string, string | null> = {}
  for (const id of TEXT) result[id] = null
  for (const row of rows) {
    if (!isSetupText(row.key)) continue
    result[row.key] = new TextDecoder().decode(row.value)
  }
  return result
}

function binaries(): string[] {
  const { db } = readDatastore()
  return db
    .query<{ key: string }, []>('SELECT key FROM settings ORDER BY key')
    .all()
    .map((row) => row.key)
    .filter((id) => setupFileContentType(id) !== null)
}

export function getAdminSetup(c: AuthContext) {
  return c.json({
    texts: texts(),
    binaries: binaries(),
    ready: {
      email: emailReady(),
      'chatbots/default': anyChatbotReady(),
      tickets: ticketsReady() != null,
      repayment: repaymentReady() != null,
      insurance: true,
      relocation: true,
      'about/AGENTS.md': aboutReady() != null,
      'report/AGENTS.md': true
    }
  })
}

function affectsKnowledgeProfiles(id: string): boolean {
  return (
    id === 'about/AGENTS.md' ||
    id === 'report/AGENTS.md' ||
    id === 'tickets' ||
    id.startsWith('tickets/') ||
    id === 'repayment' ||
    (id.startsWith('repayment/') && id !== 'repayment/messages') ||
    id === 'relocation' ||
    id === 'relocation/AGENTS.md' ||
    id === 'insurance' ||
    id === 'insurance/AGENTS.md' ||
    id.startsWith('chatbots/')
  )
}

export async function putAdminSetup(c: AuthContext) {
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
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Enregistrement impossible.'
        }
      },
      500
    )
  }
  return c.json({ data: { id } })
}

export async function deleteAdminChatbot(c: AuthContext) {
  const id = c.req.param('id') ?? ''
  try {
    deleteInternalChatbot(id)
    await syncKnowledgeProfiles()
  } catch (error) {
    const message = error instanceof SetupError ? error.message : 'Suppression impossible.'
    return c.json({ error: { code: 'invalid', message } }, 400)
  }
  return c.json({ data: { id } })
}

export function getSetupFile(c: AuthContext) {
  const id = c.req.param('path') ?? ''
  const type = setupFileContentType(id)
  if (!type) return c.json({ error: { code: 'not_found', message: 'Pièce absente.' } }, 404)
  const content = readSetupBytes(id)
  if (!content) return c.json({ error: { code: 'not_found', message: 'Pièce absente.' } }, 404)
  const copy = new ArrayBuffer(content.byteLength)
  new Uint8Array(copy).set(content)
  const headers: Record<string, string> = {
    'content-type': type,
    'x-content-type-options': 'nosniff'
  }
  if (type === 'image/svg+xml') {
    headers['content-security-policy'] = "default-src 'none'; sandbox"
  }
  return new Response(new Blob([copy]), { headers })
}
