import { describe, expect, it } from 'bun:test'

import {
  constantTimeEqual,
  constantTimeStringEqual,
  deriveAesGcmKey,
  deriveHmacKey,
  formatMasterKeyFile,
  generateMasterKeyEntry,
  hmacSha512,
  nextKeyId,
  openAesGcm,
  parseMasterKeyFile,
  randomToken,
  sealAesGcm,
  sha512,
  sha512Hex
} from './crypto'

describe('shared/crypto', () => {
  it('generates 256-bit base64url tokens without padding', () => {
    const first = randomToken()
    const second = randomToken()
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(first).not.toBe(second)
  })

  it('computes SHA-512 and HMAC-SHA-512 digests', () => {
    expect(sha512('pierre').byteLength).toBe(64)
    expect(sha512Hex('pierre')).toMatch(/^[a-f0-9]{128}$/)
    const key = new Uint8Array(64).fill(7)
    const mac = hmacSha512(key, 'payload')
    expect(mac.byteLength).toBe(64)
    expect(constantTimeEqual(mac, hmacSha512(key, 'payload'))).toBe(true)
    expect(constantTimeEqual(mac, hmacSha512(key, 'other'))).toBe(false)
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false)
  })

  it('compares strings in constant time regardless of length', () => {
    expect(constantTimeStringEqual('secret-abc', 'secret-abc')).toBe(true)
    expect(constantTimeStringEqual('secret-abc', 'secret-abd')).toBe(false)
    expect(constantTimeStringEqual('short', 'much-longer-string')).toBe(false)
    expect(constantTimeStringEqual('', '')).toBe(true)
  })

  it('formats, parses and increments strict pierre.key keyrings', () => {
    const k1 = generateMasterKeyEntry('k1')
    const k2 = generateMasterKeyEntry(nextKeyId([k1]))
    expect(k2.kid).toBe('k2')

    const formatted = formatMasterKeyFile([k2, k1])
    expect(formatted.trim().split('\n')).toHaveLength(2)
    expect(formatted.trim().split('\n')[0]).toMatch(/^k2:[A-Za-z0-9_-]{86}$/)

    const parsed = parseMasterKeyFile(new TextEncoder().encode(formatted))
    expect(parsed.map((entry) => entry.kid)).toEqual(['k2', 'k1'])
    const [firstEntry, secondEntry] = parsed
    if (!firstEntry || !secondEntry) throw new Error('Expected 2 entries')
    expect(constantTimeEqual(firstEntry.raw, k2.raw)).toBe(true)
    expect(constantTimeEqual(secondEntry.raw, k1.raw)).toBe(true)
    expect(nextKeyId(parsed)).toBe('k3')
  })

  it('rejects malformed, empty, or duplicate pierre.key files', () => {
    expect(() => parseMasterKeyFile('')).toThrow()
    expect(() => parseMasterKeyFile('k0:' + 'A'.repeat(86))).toThrow()
    expect(() => parseMasterKeyFile('k1:too-short')).toThrow()
    expect(() => parseMasterKeyFile(`k1:${'A'.repeat(86)}\n\nk2:${'B'.repeat(86)}`)).toThrow()
    expect(() => parseMasterKeyFile(`k1:${'A'.repeat(86)}\nk1:${'B'.repeat(86)}\n`)).toThrow()
  })

  it('derives independent HKDF-SHA-512 keys and seals/opens AES-256-GCM + AAD across keyrings', async () => {
    const k1 = generateMasterKeyEntry('k1')
    const k2 = generateMasterKeyEntry('k2')
    const aes1 = await deriveAesGcmKey(k1.raw, k1.kid, 'providers')
    const aes2 = await deriveAesGcmKey(k2.raw, k2.kid, 'providers')
    const hmac1 = await deriveHmacKey(k1.raw, k1.kid, 'intake-session')
    const hmac2 = await deriveHmacKey(k1.raw, k1.kid, 'other-domain')
    expect(hmac1.byteLength).toBe(64)
    expect(constantTimeEqual(hmac1, hmac2)).toBe(false)

    const sealed = await sealAesGcm(aes1, 'k1', '{"llmApiKey":"sk-test"}', 'settings:providers:v2')
    expect(sealed.startsWith('v2.k1.')).toBe(true)

    const keyring = new Map([
      ['k2', aes2],
      ['k1', aes1]
    ])
    expect(await openAesGcm(keyring, sealed, 'settings:providers:v2')).toBe(
      '{"llmApiKey":"sk-test"}'
    )

    // Wrong AAD fails authentication
    await expect(openAesGcm(keyring, sealed, 'settings:other:v2')).rejects.toThrow()

    // Tampered ciphertext fails authentication
    const parts = sealed.split('.')
    const ctB64 = parts[3]
    if (!ctB64) throw new Error('Expected ciphertext segment')
    const tamperedCt = Uint8Array.fromBase64(ctB64)
    tamperedCt[0] = (tamperedCt[0] ?? 0) ^ 0xff
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${tamperedCt.toBase64()}`
    await expect(openAesGcm(keyring, tampered, 'settings:providers:v2')).rejects.toThrow()

    // Missing kid reports exact kid name
    const k2Only = new Map([['k2', aes2]])
    await expect(openAesGcm(k2Only, sealed, 'settings:providers:v2')).rejects.toThrow(
      'Clé maître « k1 » absente de pierre.key.'
    )

    // Legacy v1 format is rejected
    await expect(openAesGcm(keyring, 'v1.AAAA.BBBB', 'settings:providers:v2')).rejects.toThrow()
  })
})
