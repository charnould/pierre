import type { AuthContext } from '../../utils/authenticate-user'
import { readJsonBody } from '../../utils/http-body'
import { parseRepaymentMessage, RepaymentMessageError } from '../../utils/repayment-messages'

export const verifyRepaymentMessage = async (c: AuthContext) => {
  const raw = await readJsonBody(c)
  if (!raw.ok) return raw.response
  const text =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)['text']
      : undefined
  if (typeof text !== 'string') {
    return c.json({ error: { code: 'invalid_body', message: 'texte requis.' } }, 400)
  }
  try {
    return c.json({ data: parseRepaymentMessage(text) })
  } catch (error) {
    const message = error instanceof RepaymentMessageError ? error.message : 'message invalide.'
    return c.json({ error: { code: 'invalid', message } }, 400)
  }
}
