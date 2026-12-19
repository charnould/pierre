import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { latestModelTag, MODEL_SPECS, modelInstalled } from './models.ts'

describe('model releases', () => {
  it('keeps the highest semver tag per model and ignores other products', () => {
    expect(
      latestModelTag('carl', ['carl-1.2.0', 'carl-1.10.0', 'server-1.0.0', 'CARL-9.9.9'])
    ).toBe('carl-1.10.0')
    expect(
      latestModelTag('mario', ['carl-9.0.0', 'mario-1.0.0', 'MARIO-9.9.9', 'mario-1.2.0'])
    ).toBe('mario-1.2.0')
    expect(
      latestModelTag('speech', ['carl-9.0.0', 'speech-1.0.0', 'SPEECH-9.9.9', 'speech-1.2.0'])
    ).toBe('speech-1.2.0')
    expect(latestModelTag('mario', ['note'])).toBe('')
  })

  it('requires both version stamp and non-empty model files for carl, mario and speech', () => {
    for (const [name, tag] of [
      ['carl', 'carl-1.0.0'],
      ['mario', 'mario-1.0.0'],
      ['speech', 'speech-1.0.0']
    ] as const) {
      const dir = mkdtempSync(join(tmpdir(), `pierre-${name}-`))
      try {
        expect(modelInstalled(name, dir, tag)).toBe(false)
        writeFileSync(join(dir, 'version'), `${tag}\n`)
        expect(modelInstalled(name, dir, tag)).toBe(false)
        const files = MODEL_SPECS[name].files
        writeFileSync(join(dir, files[0]), '')
        expect(modelInstalled(name, dir, tag)).toBe(false)
        for (const file of files) writeFileSync(join(dir, file), file)
        expect(modelInstalled(name, dir, tag)).toBe(true)
        expect(modelInstalled(name, dir, `${name}-9.9.9`)).toBe(false)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })
})
