import { afterEach, describe, expect, it } from 'bun:test'

import { encodePcmFrame } from '../../../utils/morse'
import {
  MorseBusyError,
  setMorseWorkerForTests,
  transcribeMorse
} from '../../../utils/morse-session'

afterEach(() => setMorseWorkerForTests(null))

describe('morse session', () => {
  it('sends one framed utterance and returns the worker text', async () => {
    const frames: Uint8Array[] = []
    setMorseWorkerForTests(() => ({
      write: (frame) => frames.push(frame),
      readLine: async () => JSON.stringify({ ok: true, text: 'Bonjour.' }),
      kill: () => undefined
    }))
    await expect(transcribeMorse(Uint8Array.of(1, 2))).resolves.toBe('Bonjour.')
    expect(frames).toHaveLength(1)
    expect(Array.from(frames[0] ?? [])).toEqual(Array.from(encodePcmFrame(Uint8Array.of(1, 2))))
  })

  it('rejects when eight transcriptions are already waiting', async () => {
    const pending: Array<(line: string) => void> = []
    setMorseWorkerForTests(() => ({
      write: () => undefined,
      readLine: () =>
        new Promise((resolve) => {
          pending.push(resolve)
        }),
      kill: () => undefined
    }))
    const jobs = [transcribeMorse(Uint8Array.of(1, 0))]
    for (let index = 0; index < 8; index += 1) jobs.push(transcribeMorse(Uint8Array.of(1, 0)))
    await expect(transcribeMorse(Uint8Array.of(1, 0))).rejects.toBeInstanceOf(MorseBusyError)
    for (const job of jobs) {
      pending.shift()?.(JSON.stringify({ ok: true, text: 'ok' }))
      await expect(job).resolves.toBe('ok')
    }
  })
})
