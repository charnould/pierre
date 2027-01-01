import { describe, expect, it } from 'bun:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { isAllowedExternalLaunchTarget, isAllowedExternalUrl } from './external-url'

describe('isAllowedExternalUrl', () => {
  it('allows https: URLs, as used by every current link call site', () => {
    expect(isAllowedExternalUrl('https://github.com/charnould/pierre')).toBe(true)
    expect(isAllowedExternalUrl('https://github.com/charnould/pierre/releases')).toBe(true)
    expect(isAllowedExternalUrl('https://charnould.github.io/pierre/utiliser/')).toBe(true)
  })

  it('allows mailto: URLs, as used by the contact buttons', () => {
    expect(isAllowedExternalUrl('mailto:someone@example.org')).toBe(true)
    expect(isAllowedExternalUrl('mailto:charnould@pierre-ia.org')).toBe(true)
  })

  it('rejects http: URLs', () => {
    expect(isAllowedExternalUrl('http://example.org')).toBe(false)
  })

  it('rejects file: URLs', () => {
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false)
  })

  it('rejects javascript: URLs', () => {
    expect(isAllowedExternalUrl('javascript:void(0)')).toBe(false)
  })

  it('rejects data: URLs', () => {
    expect(isAllowedExternalUrl('data:text/html,x')).toBe(false)
  })

  it('rejects a Windows UNC-style path', () => {
    expect(isAllowedExternalUrl('\\\\server\\share\\thing.exe')).toBe(false)
  })

  it('rejects empty and whitespace-only input', () => {
    expect(isAllowedExternalUrl('')).toBe(false)
    expect(isAllowedExternalUrl('   ')).toBe(false)
  })

  it('rejects non-string input', () => {
    expect(isAllowedExternalUrl(null)).toBe(false)
    expect(isAllowedExternalUrl(42)).toBe(false)
    expect(isAllowedExternalUrl(undefined)).toBe(false)
  })

  it('allows an https: URL with surrounding whitespace', () => {
    expect(isAllowedExternalUrl('  https://github.com/charnould/pierre  ')).toBe(true)
  })
})

describe('isAllowedExternalLaunchTarget', () => {
  it('allows safe URL schemes and non-executable paths', () => {
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'https://erp.example.org/42'
      })
    ).toBe(true)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'custom-erp://open?id=42'
      })
    ).toBe(true)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: '/Users/alice/doc.pdf'
      })
    ).toBe(true)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: 'C:\\Dossiers\\fiche.docx'
      })
    ).toBe(true)
  })

  it('rejects dangerous URL schemes', () => {
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'smb://server/share'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'ms-msdt:/id PCWDiagnostic'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'search-ms:query=test'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'url',
        href: 'vbscript:msgbox(1)'
      })
    ).toBe(false)
  })

  it('rejects executable file extensions for openPath targets', () => {
    for (const ext of ['.exe', '.bat', '.cmd', '.com', '.ps1', '.vbs', '.sh', '.app', '.command']) {
      expect(
        isAllowedExternalLaunchTarget({
          kind: 'path',
          path: join(tmpdir(), `payload${ext}`)
        })
      ).toBe(false)
      expect(
        isAllowedExternalLaunchTarget({
          kind: 'path',
          path: `C:\\Tools\\run${ext.toUpperCase()}`
        })
      ).toBe(false)
    }
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: '/Applications/Calculator.app/'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: '\\\\server\\share\\doc.pdf'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: '/usr/local/bin/script'
      })
    ).toBe(false)
    expect(
      isAllowedExternalLaunchTarget({
        kind: 'path',
        path: 'C:\\Tools\\shortcut.lnk'
      })
    ).toBe(false)
  })
})
