import { describe, expect, it } from 'bun:test'

import { assertHttpUrl } from './assert-http-url'

describe('assertHttpUrl', () => {
  it('accepts http and https URLs and strips trailing slash', () => {
    expect(assertHttpUrl('https://pierre.example.org')).toBe('https://pierre.example.org')
    expect(assertHttpUrl('https://pierre.example.org/')).toBe('https://pierre.example.org')
    expect(assertHttpUrl('  http://localhost:3000/  ')).toBe('http://localhost:3000')
  })

  it('rejects non-HTTP(S) schemes and malformed URLs', () => {
    expect(() => assertHttpUrl('file:///etc/passwd')).toThrow('Unsupported protocol: file:')
    expect(() => assertHttpUrl('javascript:alert(1)')).toThrow('Unsupported protocol: javascript:')
    expect(() => assertHttpUrl('data:text/plain,hi')).toThrow('Unsupported protocol: data:')
    expect(() => assertHttpUrl('ftp://example.org')).toThrow('Unsupported protocol: ftp:')
    expect(() => assertHttpUrl('not-a-url')).toThrow()
    expect(() => assertHttpUrl('')).toThrow()
  })
})
