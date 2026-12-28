import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { latestModelTag } from './github-releases.ts'
import { installedModelTag, MODEL_SPECS, modelInstalled } from './models.ts'

describe('model releases', () => {
  it('keeps the highest semver tag per model and ignores other products', () => {
    expect(
      latestModelTag('carl', ['carl-1.2.0', 'carl-1.10.0', 'server-1.0.0', 'CARL-9.9.9'])
    ).toBe('carl-1.10.0')
    expect(
      latestModelTag('mario', ['carl-9.0.0', 'mario-1.0.0', 'MARIO-9.9.9', 'mario-1.2.0'])
    ).toBe('mario-1.2.0')
    expect(
      latestModelTag('morse', ['carl-9.0.0', 'morse-1.0.0', 'MORSE-9.9.9', 'morse-1.2.0'])
    ).toBe('morse-1.2.0')
    expect(latestModelTag('mario', ['note'])).toBe('')
  })

  it('requires both version stamp and non-empty model files for carl, mario and morse', () => {
    for (const [name, tag] of [
      ['carl', 'carl-1.0.0'],
      ['mario', 'mario-1.0.0'],
      ['morse', 'morse-1.0.0']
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
        expect(installedModelTag(name, dir)).toBe(tag)
        expect(modelInstalled(name, dir, `${name}-9.9.9`)).toBe(false)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })
})
