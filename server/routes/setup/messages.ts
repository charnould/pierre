import type { MessageModule } from '../../../shared/module-messages'
import type { AuthContext } from '../../utils/authenticate-user'
import { readJsonBody } from '../../utils/http-body'
import { ModuleMessageError, parseModuleMessage } from '../../utils/module-messages'

export const verifyModuleMessage = async (c: AuthContext) => {
  const raw = await readJsonBody(c)
  if (!raw.ok) return raw.response
  const record =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : null
  const text = record?.['text']
  if (typeof text !== 'string') {
    return c.json({ error: { code: 'invalid_body', message: 'texte requis.' } }, 400)
  }
  const rawModule = record?.['module']
  let module: MessageModule = 'repayment'
  if (rawModule !== undefined) {
    if (rawModule !== 'repayment' && rawModule !== 'relocation' && rawModule !== 'insurance') {
      return c.json({ error: { code: 'invalid_body', message: 'module invalide.' } }, 400)
    }
    module = rawModule
  }
  try {
    return c.json({ data: parseModuleMessage(text, module) })
  } catch (error) {
    const message = error instanceof ModuleMessageError ? error.message : 'message invalide.'
    return c.json({ error: { code: 'invalid', message } }, 400)
  }
}
