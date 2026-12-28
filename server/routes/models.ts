import type { Context } from 'hono'

import { modelFilesPresent as carlFilesPresent } from '../utils/carl'
import { classify as classifyCarlText } from '../utils/carl-session'
import { clientAddress } from '../utils/client-address'
import { readJsonBody } from '../utils/http-body'
import { modelFilesPresent as marioFilesPresent } from '../utils/mario'
import { classify as classifyMarioText } from '../utils/mario-session'
import { checkModelRateLimit } from '../utils/public-rate-limit'
import { recordTelemetry } from '../utils/telemetry'

function createClassifyHandler(options: {
  model: 'carl' | 'mario'
  label: string
  filesPresent: () => Promise<boolean>
  classify: (text: string) => Promise<unknown>
}) {
  const missingMessage = `Le modèle ${options.label} n'est pas installé.`

  return async (c: Context) => {
    const limit = checkModelRateLimit(options.model, clientAddress(c.req.raw))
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
    if (!(await options.filesPresent())) {
      return c.json({ error: { code: 'missing', message: missingMessage } }, 503)
    }
    try {
      const started = performance.now()
      const output = await options.classify(texte)
      recordTelemetry(options.model === 'carl' ? 'modele.carl' : 'modele.mario')
      return c.json({
        data: {
          input: texte,
          milliseconds: Math.round(performance.now() - started),
          output
        }
      })
    } catch (cause) {
      console.error(`${options.label}:`, cause)
      return c.json({ error: { code: 'failed', message: 'Le classement a échoué.' } }, 500)
    }
  }
}

/** POST /carl — classifies one tenant message. The text is not stored. */
export const classifyCarl = createClassifyHandler({
  model: 'carl',
  label: 'Carl',
  filesPresent: carlFilesPresent,
  classify: classifyCarlText
})

/** POST /mario — classifies one HLM work order. The text is not stored. */
export const classifyMario = createClassifyHandler({
  model: 'mario',
  label: 'Mario',
  filesPresent: marioFilesPresent,
  classify: classifyMarioText
})
