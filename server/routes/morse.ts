import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { morseReady, morseVersion } from '../utils/morse'
import { MorseBusyError, transcribeMorse } from '../utils/morse-session'
import { recordTelemetry } from '../utils/telemetry'

/** 300 ms of 16 kHz mono signed 16-bit PCM. */
const SHORTEST = 9_600

export const morseBodyLimit = bodyLimit({
  maxSize: 4 * 1024 * 1024,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'body_too_large',
          message: 'L’enregistrement est trop long.'
        }
      },
      413
    )
})

function morseAudioProblem(byteLength: number): string | null {
  if (byteLength === 0 || byteLength % 2 !== 0) return 'Audio invalide.'
  if (byteLength < SHORTEST) return 'Enregistrement trop court.'
  return null
}

export function getMorse(c: Context) {
  if (!morseReady()) {
    return c.json(
      {
        error: {
          code: 'missing',
          message: 'MORSE n’est pas installé.'
        }
      },
      503
    )
  }
  return c.json({ data: { version: morseVersion() } })
}

export async function postMorse(c: Context) {
  if (!morseReady()) {
    return c.json(
      {
        error: {
          code: 'missing',
          message: 'MORSE n’est pas installé.'
        }
      },
      503
    )
  }
  const pcm = new Uint8Array(await c.req.arrayBuffer())
  const problem = morseAudioProblem(pcm.byteLength)
  if (problem) return c.json({ error: { code: 'invalid', message: problem } }, 400)

  try {
    const text = await transcribeMorse(pcm)
    recordTelemetry('modele.morse')
    return c.json({ data: { text } })
  } catch (error) {
    if (error instanceof MorseBusyError) {
      return c.json({ error: { code: 'busy', message: error.message } }, 503)
    }
    console.error('MORSE:', error)
    return c.json({ error: { code: 'failed', message: 'La transcription MORSE a échoué.' } }, 500)
  }
}
