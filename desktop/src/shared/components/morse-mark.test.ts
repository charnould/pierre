import { describe, expect, test } from 'bun:test'

import { morseWave } from './morse-mark'

describe('morseWave', () => {
  test('opens the bars as the voice gets louder', () => {
    expect(morseWave(0)).toBe('0')
    expect(morseWave(0.12)).toBe('1')
    expect(morseWave(0.34)).toBe('2')
    expect(morseWave(0.56)).toBe('3')
    expect(morseWave(0.78)).toBe('4')
  })
})
