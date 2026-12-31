import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  encodePcmFrame,
  morseLibraryDir,
  morseLibraryName,
  pcm16ToFloat32,
  takePcmFrame
} from '../../../utils/morse'

describe('morse audio frames', () => {
  it('round-trips a PCM payload split across reads', () => {
    const pcm = Uint8Array.of(0, 0, 0xff, 0x7f, 0, 0x80)
    const frame = encodePcmFrame(pcm)
    expect(takePcmFrame(frame.subarray(0, 3))).toBeNull()
    expect(takePcmFrame(frame.subarray(0, 5))).toBeNull()
    const taken = takePcmFrame(frame)
    expect(taken?.rest).toHaveLength(0)
    expect(Array.from(taken?.pcm ?? [])).toEqual(Array.from(pcm))
    expect(Array.from(pcm16ToFloat32(pcm))).toEqual([0, 32767 / 32768, -1])
  })

  it('refuses a frame larger than the request limit', () => {
    const header = new Uint8Array(4)
    new DataView(header.buffer).setUint32(0, 4 * 1024 * 1024 + 1, true)
    expect(() => takePcmFrame(header)).toThrow('Trame audio trop grande.')
  })
})

describe('morse library', () => {
  it('reads the libraries extracted next to the server binary', () => {
    const root = mkdtempSync(join(tmpdir(), 'pierre-morse-'))
    try {
      const dir = join(root, 'transcribe')
      mkdirSync(dir)
      writeFileSync(join(dir, morseLibraryName()), '')
      expect(morseLibraryDir(join(root, 'pierre'))).toBe(dir)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('uses the installed package when the binary has no sibling libraries', () => {
    const dir = morseLibraryDir(join(tmpdir(), 'missing', 'pierre'))
    if (!dir) throw new Error('Bibliothèque de transcription absente.')
    expect(existsSync(join(dir, morseLibraryName()))).toBe(true)
  })
})
