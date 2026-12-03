import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import forgeConfig from '../forge.config.ts'

describe('forge config release invariants', () => {
  it('configures Squirrel for Windows auto-update', () => {
    const squirrel = forgeConfig.makers.find(
      (maker) => maker.name === '@electron-forge/maker-squirrel'
    )

    expect(squirrel?.platforms).toEqual(['win32'])
    expect(squirrel?.config?.name).toBe('pierre')
    expect(squirrel?.config?.setupExe).toBe('pierre-win32-setup.exe')
    expect(squirrel?.config?.noDelta).toBe(true)
  })

  it('keeps zip artifacts macOS-only', () => {
    const zip = forgeConfig.makers.find((maker) => maker.name === '@electron-forge/maker-zip')

    expect(zip?.platforms).toEqual(['darwin'])
    expect(zip?.platforms).not.toContain('win32')
  })

  it('prunes node_modules from the packaged app', () => {
    // Forge ships no node_modules, so anything left external in the main bundle
    // is a MODULE_NOT_FOUND at startup. Only electron survives, being supplied
    // by the runtime itself. The bundle test checks that external.
    const prunesNodeModules = forgeConfig.packagerConfig.ignore.some((pattern) =>
      pattern.test('/node_modules/electron/index.js')
    )
    expect(prunesNodeModules).toBe(true)
  })

  it('declares report assets and fonts via packager extraResource', () => {
    expect('extraResources' in forgeConfig.packagerConfig).toBe(false)
    expect(forgeConfig.packagerConfig.extraResource).toContain('dist/report')
    expect(forgeConfig.packagerConfig.extraResource).toContain('src/assets/fonts')
  })

  it('declares the desktop package directory for update.electronjs.org', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')
    ) as { repository?: { directory?: string } }

    expect(pkg.repository?.directory).toBe('desktop')
  })
})
