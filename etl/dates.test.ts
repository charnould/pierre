import { describe, expect, it } from 'bun:test'

import {
  addDays,
  addMonths,
  debutForOffset,
  diffDays,
  formatLocalTimestamp,
  isDateTimeAfter,
  isNonExistentLocalTime,
  isValidCivilDate,
  isValidIanaTimeZone,
  isValidLocalDateTime,
  nearestAnniversaryOffset,
  normalizeDateString,
  normalizeDateTimeToLocal
} from './dates'

describe('dates : validation civile ISO 8601 et horodatages locaux', () => {
  it('valide les dates civiles, années bissextiles (1900 vs 2000/2024) et bornes de mois', () => {
    expect(isValidCivilDate('2024-02-29')).toBe(true)
    expect(isValidCivilDate('2000-02-29')).toBe(true)
    expect(isValidCivilDate('2028-02-29')).toBe(true)
    expect(isValidCivilDate('1900-02-29')).toBe(false)
    expect(isValidCivilDate('2026-02-29')).toBe(false)

    expect(isValidCivilDate('2026-04-30')).toBe(true)
    expect(isValidCivilDate('2026-04-31')).toBe(false)
    expect(isValidCivilDate('2026-01-31')).toBe(true)
    expect(isValidCivilDate('2026-00-10')).toBe(false)
    expect(isValidCivilDate('2026-13-01')).toBe(false)
    expect(isValidCivilDate('2026-05-00')).toBe(false)
    expect(isValidCivilDate('2026-5-01')).toBe(false)
    expect(isValidCivilDate('2026/05/01')).toBe(false)
    expect(isValidCivilDate('')).toBe(false)
  })

  it('valide les horodatages locaux ISO sans fuseau et rejette suffixes Z / offset / heure 24', () => {
    expect(isValidLocalDateTime('2026-12-02')).toBe(true)
    expect(isValidLocalDateTime('2026-12-02T00:00:00')).toBe(true)
    expect(isValidLocalDateTime('2026-12-02T23:59:59')).toBe(true)

    expect(isValidLocalDateTime('2026-12-02T24:00:00')).toBe(false)
    expect(isValidLocalDateTime('2026-12-02T12:60:00')).toBe(false)
    expect(isValidLocalDateTime('2026-12-02T12:00:60')).toBe(false)
    expect(isValidLocalDateTime('2026-12-02 12:00:00')).toBe(false)
    expect(isValidLocalDateTime('2026-12-02T12:00:00Z')).toBe(false)
    expect(isValidLocalDateTime('2026-12-02T12:00:00+01:00')).toBe(false)
    expect(isValidLocalDateTime('2026-02-29T10:00:00')).toBe(false)
  })

  it('valide les fuseaux horaires IANA', () => {
    expect(isValidIanaTimeZone('Europe/Paris')).toBe(true)
    expect(isValidIanaTimeZone('Indian/Reunion')).toBe(true)
    expect(isValidIanaTimeZone('America/Guadeloupe')).toBe(true)
    expect(isValidIanaTimeZone('Pacific/Noumea')).toBe(true)
    expect(isValidIanaTimeZone('UTC')).toBe(true)

    expect(isValidIanaTimeZone('')).toBe(false)
    expect(isValidIanaTimeZone('Paris')).toBe(false)
    expect(isValidIanaTimeZone('GMT+2')).toBe(false)
    expect(isValidIanaTimeZone('Mars/Olympus')).toBe(false)
  })
})

describe('dates : gestion DST (trou heure d’été et heure doublée heure d’hiver)', () => {
  it('détecte exactement le trou d’heure d’été (2026-03-29 02:00..02:59 Europe/Paris) et aucun faux positif', () => {
    expect(isNonExistentLocalTime('2026-03-29T01:59:59', 'Europe/Paris')).toBe(false)
    expect(isNonExistentLocalTime('2026-03-29T02:00:00', 'Europe/Paris')).toBe(true)
    expect(isNonExistentLocalTime('2026-03-29T02:30:00', 'Europe/Paris')).toBe(true)
    expect(isNonExistentLocalTime('2026-03-29T02:59:59', 'Europe/Paris')).toBe(true)
    expect(isNonExistentLocalTime('2026-03-29T03:00:00', 'Europe/Paris')).toBe(false)

    // Hors jour de bascule & fuseaux sans DST (La Réunion)
    expect(isNonExistentLocalTime('2026-03-28T02:30:00', 'Europe/Paris')).toBe(false)
    expect(isNonExistentLocalTime('2026-03-29T02:30:00', 'Indian/Reunion')).toBe(false)
    expect(isNonExistentLocalTime('2026-03-29', 'Europe/Paris')).toBe(false)
  })

  it('tolère le recul apparent d’une heure lors du passage à l’heure d’hiver sans masquer les vraies inversions', () => {
    // 2026-10-25 : 02:50 CEST (00:50 UTC) précède 02:10 CET (01:10 UTC) -> PAS une inversion
    expect(isDateTimeAfter('2026-10-25T02:50:00', '2026-10-25T02:10:00', 'Europe/Paris')).toBe(
      false
    )
    // Mais 02:50 (même en CEST = 00:50 UTC) est bien postérieur à 01:50 CEST (23:50 UTC) -> inversion !
    expect(isDateTimeAfter('2026-10-25T02:50:00', '2026-10-25T01:50:00', 'Europe/Paris')).toBe(true)
    // Hors DST (> 2 h et même jour normal)
    expect(isDateTimeAfter('2026-11-10T10:00:00', '2026-11-10T09:59:59', 'Europe/Paris')).toBe(true)
    expect(isDateTimeAfter('2026-11-10T09:59:59', '2026-11-10T10:00:00', 'Europe/Paris')).toBe(
      false
    )
    expect(isDateTimeAfter('2026-12-03T06:00:00', '2026-12-02T06:00:00', 'Europe/Paris')).toBe(true)
    expect(isDateTimeAfter('2026-12-02T06:00:00', '2026-12-03T06:00:00', 'Europe/Paris')).toBe(
      false
    )
    // Date sans heure et fuseau null
    expect(isDateTimeAfter('2026-12-02T23:59:59', '2026-12-02', 'Europe/Paris')).toBe(false)
    expect(isDateTimeAfter('2026-12-03T00:00:00', '2026-12-02', 'Europe/Paris')).toBe(true)
    expect(isDateTimeAfter('2026-10-25T02:50:00', '2026-10-25T02:10:00', null)).toBe(true)
  })
})

describe('dates : arithmétique calendaire et anniversaires', () => {
  it('gère addDays, addMonths (clamp fin de mois), diffDays et anniversaires', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30')
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15')
    expect(diffDays('2026-12-02', '2026-11-02')).toBe(30)
    expect(diffDays('2026-11-02', '2026-12-02')).toBe(-30)

    expect(nearestAnniversaryOffset(debutForOffset('2026-12-02', 0), '2026-12-02')).toBe(0)
    expect(nearestAnniversaryOffset(debutForOffset('2026-12-02', -40), '2026-12-02')).toBe(-40)
    expect(nearestAnniversaryOffset(debutForOffset('2026-12-02', 40), '2026-12-02')).toBe(40)
    expect(nearestAnniversaryOffset('2026-12-01', '2026-12-02')).toBeNull()
  })
})

describe('dates : normalisation vers horodatage local IANA', () => {
  it('convertit Z, offsets (+02:00, -0400, +02), millisecondes, slash, FR et DST', () => {
    expect(formatLocalTimestamp(Date.UTC(2026, 5, 15, 12, 30, 0), 'Europe/Paris')).toBe(
      '2026-06-15T14:30:00'
    )
    expect(normalizeDateString('15/06/2026')).toBe('2026-06-15')
    expect(normalizeDateString('2026/06/15')).toBe('2026-06-15')
    expect(normalizeDateString('30/02/2026')).toBeNull()

    // UTC -> Europe/Paris été (+2) & hiver (+1) & Indian/Reunion (+4)
    expect(normalizeDateTimeToLocal('2026-06-15T12:30:00Z', 'Europe/Paris')).toBe(
      '2026-06-15T14:30:00'
    )
    expect(normalizeDateTimeToLocal('2026-01-15T12:30:00.987Z', 'Europe/Paris')).toBe(
      '2026-01-15T13:30:00'
    )
    expect(normalizeDateTimeToLocal('2026-06-15T12:30:00Z', 'Indian/Reunion')).toBe(
      '2026-06-15T16:30:00'
    )
    // Offsets explicites (+02:00, -0400, +02)
    expect(normalizeDateTimeToLocal('2026-06-15T14:30:00+02:00', 'Europe/Paris')).toBe(
      '2026-06-15T14:30:00'
    )
    expect(normalizeDateTimeToLocal('2026-06-15T08:30:00-0400', 'Europe/Paris')).toBe(
      '2026-06-15T14:30:00'
    )
    expect(normalizeDateTimeToLocal('2026-06-15T14:30:00+02', 'Indian/Reunion')).toBe(
      '2026-06-15T16:30:00'
    )
    // Locaux sans offset (espace, slash, millisecondes, FR, date seule)
    expect(normalizeDateTimeToLocal('2026-06-15 14:30:00.123', 'Europe/Paris')).toBe(
      '2026-06-15T14:30:00'
    )
    expect(normalizeDateTimeToLocal('2026/06/15 14:30', 'Europe/Paris')).toBe('2026-06-15T14:30:00')
    expect(normalizeDateTimeToLocal('15/06/2026 14:30:05', 'Europe/Paris')).toBe(
      '2026-06-15T14:30:05'
    )
    expect(normalizeDateTimeToLocal('15/06/2026', 'Europe/Paris')).toBe('2026-06-15')
    // Invalides
    expect(normalizeDateTimeToLocal('2026-02-30T10:00:00Z', 'Europe/Paris')).toBeNull()
    expect(normalizeDateTimeToLocal('2026-06-15T14:30:00+25:00', 'Europe/Paris')).toBeNull()
    expect(normalizeDateTimeToLocal('texte', 'Europe/Paris')).toBeNull()
  })
})
