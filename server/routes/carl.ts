import type { Context } from 'hono'

import { modelFilesPresent } from '../utils/carl'
import { classify } from '../utils/carl-session'
import { clientAddress } from '../utils/client-address'
import { checkCarlRateLimit } from '../utils/public-rate-limit'

const MISSING = "Le modèle Carl n'est pas installé."

/**
 * POST /carl — classifies one tenant message. The text is not stored.
 */
export const classifyCarl = async (c: Context) => {
  const limit = checkCarlRateLimit(clientAddress(c.req.raw))
  if (!limit.ok) {
    c.header('retry-after', String(limit.retryAfter))
    return c.json(
      { error: { code: 'rate_limited', message: 'Trop de demandes. Veuillez patienter.' } },
      429
    )
  }
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: { code: 'invalid', message: 'Corps JSON attendu.' } }, 400)
  }
  const texte =
    body !== null && typeof body === 'object' && 'texte' in body && typeof body.texte === 'string'
      ? body.texte
      : ''
  if (!texte.trim()) {
    return c.json({ error: { code: 'invalid', message: 'Texte vide.' } }, 400)
  }
  if (!(await modelFilesPresent())) {
    return c.json({ error: { code: 'missing', message: MISSING } }, 503)
  }
  try {
    const started = performance.now()
    const output = await classify(texte)
    return c.json({
      data: {
        input: texte,
        milliseconds: Math.round(performance.now() - started),
        output
      }
    })
  } catch (cause) {
    console.error('Carl:', cause)
    return c.json({ error: { code: 'failed', message: 'Le classement a échoué.' } }, 500)
  }
}
