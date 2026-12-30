import type { Context } from 'hono'

import { type CarlRegister, isCarlRegister } from '../../shared/carl'
import { modelFilesPresent } from '../utils/carl'
import { classify } from '../utils/carl-session'
import { clientAddress } from '../utils/client-address'
import { readJsonBody } from '../utils/http-body'
import { checkModelRateLimit } from '../utils/public-rate-limit'
import { recordTelemetry } from '../utils/telemetry'

/** POST /carl — classifies one tenant claim or work order line. The text is not stored. */
export async function classifyCarl(c: Context) {
  const limit = checkModelRateLimit('carl', clientAddress(c.req.raw))
  if (!limit.ok) {
    c.header('retry-after', String(limit.retryAfter))
    return c.json(
      {
        error: {
          code: 'rate_limited',
          message: 'Trop de demandes. Veuillez patienter.'
        }
      },
      429
    )
  }

  const parsedBody = await readJsonBody(c, 'Corps JSON attendu.', 'invalid')
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const texte =
    body !== null && typeof body === 'object' && 'texte' in body && typeof body.texte === 'string'
      ? body.texte
      : ''
  if (!texte.trim()) {
    return c.json({ error: { code: 'invalid', message: 'Texte vide.' } }, 400)
  }

  let registre: CarlRegister = 'reclamation'
  if (body !== null && typeof body === 'object' && 'registre' in body) {
    const rawRegister = (body as { registre?: unknown }).registre
    if (rawRegister !== undefined) {
      if (!isCarlRegister(rawRegister)) {
        return c.json(
          {
            error: {
              code: 'invalid',
              message: 'Registre invalide (reclamation ou travaux attendu).'
            }
          },
          400
        )
      }
      registre = rawRegister
    }
  }

  if (!(await modelFilesPresent())) {
    return c.json(
      { error: { code: 'missing', message: "Le modèle Carl n'est pas installé." } },
      503
    )
  }

  try {
    const started = performance.now()
    const output = await classify(texte, registre)
    recordTelemetry('modele.carl')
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
