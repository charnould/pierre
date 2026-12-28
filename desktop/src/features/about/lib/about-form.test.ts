import { describe, expect, test } from 'bun:test'

import {
  ABOUT_SUBJECTS,
  ABOUT_SUBJECTS_CONFIG,
  aboutOutputHeaderMeta,
  aboutOutputHeaderTitle,
  buildSummaryPayload,
  isValidAboutSubject,
  normalizeAboutYears
} from './about-form'

describe('about-form', () => {
  test('covers every subject with entity labels and payload keys', () => {
    for (const subject of ABOUT_SUBJECTS) {
      expect(isValidAboutSubject(subject)).toBe(true)
      expect(ABOUT_SUBJECTS_CONFIG[subject].entityLabel.length).toBeGreaterThan(0)
      expect(ABOUT_SUBJECTS_CONFIG[subject].payloadKey.length).toBeGreaterThan(0)
    }
    expect(isValidAboutSubject('unknown')).toBe(false)
  })

  test('normalizes year slider bounds and formats header title/meta', () => {
    expect(normalizeAboutYears([2020, 2015])).toEqual([2015, 2020])
    expect(normalizeAboutYears([1999, 2035])).toEqual([2000, 2029])
    expect(aboutOutputHeaderTitle('locataire', '  LOC-1  ')).toBe('Synthèse locataire · LOC-1')
    expect(aboutOutputHeaderTitle('lot', '')).toBe('Synthèse lot')
    expect(aboutOutputHeaderMeta(2015, 2020)).toBe('2015 – 2020')
    expect(aboutOutputHeaderMeta(2015, 2015)).toBe('2015')
    expect(aboutOutputHeaderMeta(2020, 2015)).toBe(null)
  })

  test('builds summary wire payload per subject', () => {
    expect(
      buildSummaryPayload({
        about_subject: 'batiment',
        identifiant: ' PRG-001 ',
        year_from: 2018,
        year_to: 2020,
        context: 'Contexte test'
      })
    ).toEqual({
      batiment: 'PRG-001',
      year_from: 2018,
      year_to: 2020,
      context: 'Contexte test'
    })
  })
})
