import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { activityTimestamp } from '../../../../shared/activities'
import {
  clean_phone_digits,
  insert_contact_if_absent,
  insert_contacts_from_rows,
  normalize_email,
  normalize_telephone,
  parse_contact_row,
  phone_raw_from_cell,
  RCS_RECHECK_MONTHS,
  refresh_stale_sms_contacts
} from '../../../utils/contacts'

const open_contacts_db = (): Database => {
  const db = new Database(':memory:')
  db.run(`
    CREATE TABLE contacts (
      value TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      checked_at TEXT NOT NULL
    )
  `)
  return db
}

describe('clean_phone_digits', () => {
  it.each([
    ['strips spaces', '06 11 56 39 59', '0611563959'],
    ['strips dots, dashes and parentheses', '+33 6 11-56.39.59', '+33611563959'],
    ['converts 00 prefix to +', '0033611563959', '+33611563959'],
    ['preserves unexpected characters', '06abc11563959', '06abc11563959']
  ])('%s', (_label, input, expected) => {
    expect(clean_phone_digits(input)).toBe(expected)
  })
})

describe('phone_raw_from_cell', () => {
  it.each<[string, unknown, string | null]>([
    ['null', null, null],
    ['empty string', '', null],
    ['blank string', '   ', null],
    ['Excel 9-digit landline', 142000000, '0142000000'],
    ['Excel 9-digit 06 mobile', 611563959, '0611563959'],
    ['Excel 9-digit 07 mobile', 711563959, '0711563959'],
    ['other numbers as digit strings', 12345, '12345'],
    ['trimmed string phone', ' 06 11 56 39 59 ', '06 11 56 39 59']
  ])('handles %s', (_label, input, expected) => {
    expect(phone_raw_from_cell(input)).toBe(expected)
  })
})

describe('normalize_telephone', () => {
  it.each([
    [
      'FR mobile with spaces to E.164 rcs_compatible',
      '06 11 56 39 59',
      { value: '+33611563959', status: 'rcs_compatible' as const }
    ],
    [
      'already-E.164 mobile',
      '+33611563959',
      { value: '+33611563959', status: 'rcs_compatible' as const }
    ],
    [
      'Excel number to E.164',
      611563959,
      { value: '+33611563959', status: 'rcs_compatible' as const }
    ],
    [
      'FR landline as invalid',
      '01 42 00 00 00',
      { value: '+33142000000', status: 'invalid' as const }
    ],
    ['malformed value as invalid', '06abc', { value: '06abc', status: 'invalid' as const }],
    [
      'overseas mobile with country calling code',
      '+262692123456',
      { value: '+262692123456', status: 'rcs_compatible' as const }
    ]
  ])('normalizes %s', (_label, input, expected) => {
    expect(normalize_telephone(input)).toEqual(expected)
  })

  it('keeps malformed values invalid across repeated normalization', () => {
    expect(normalize_telephone(normalize_telephone('06abc11563959').value)).toEqual({
      value: '06abc11563959',
      status: 'invalid'
    })
  })
})

describe('normalize_email', () => {
  it.each([
    [
      'lowercases and trims valid email to ok',
      '  Henri.Becquerel@Gmail.COM ',
      { value: 'henri.becquerel@gmail.com', status: 'ok' as const }
    ],
    [
      'marks malformed email as invalid but keeps normalized value',
      'pas-un-email',
      { value: 'pas-un-email', status: 'invalid' as const }
    ]
  ])('%s', (_label, input, expected) => {
    expect(normalize_email(input)).toEqual(expected)
  })
})

describe('parse_contact_row', () => {
  it.each([
    ['phone statuses', { value: '+33611563959', status: 'sms_compatible' as const }],
    ['email statuses', { value: 'a@b.co', status: 'soft_bounce' as const }]
  ])('accepts %s', (_label, row) => {
    expect(parse_contact_row(row)).toEqual(row)
  })

  it.each([
    ['phone status on email value', { value: 'a@b.co', status: 'sms_compatible' }],
    ['email status on phone value', { value: '+33611563959', status: 'soft_bounce' }]
  ])('rejects %s', (_label, row) => {
    expect(() => parse_contact_row(row)).toThrow()
  })
})

describe('contacts registry insert-only', () => {
  const read = (db: Database, value: string): { status: string; checked_at: string } | null =>
    db
      .query<{ status: string; checked_at: string }, [string]>(
        'SELECT status, checked_at FROM contacts WHERE value = ?'
      )
      .get(value) ?? null

  it('inserts mobile as rcs_compatible with checked_at', () => {
    const db = open_contacts_db()
    insert_contacts_from_rows(db, [
      { telephone_locataire: '06 11 56 39 59', email_locataire: 'henri@gmail.com' }
    ])
    const phone = read(db, '+33611563959')
    const email = read(db, 'henri@gmail.com')
    expect(phone?.status).toBe('rcs_compatible')
    expect(phone?.checked_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(email?.status).toBe('ok')
  })

  it('does not overwrite existing status on conflict', () => {
    const db = open_contacts_db()
    insert_contact_if_absent(db, '+33611563959', 'sms_compatible', '2020-01-01T00:00:00')
    insert_contacts_from_rows(db, [{ telephone_locataire: '+33611563959' }])
    expect(read(db, '+33611563959')).toEqual({
      status: 'sms_compatible',
      checked_at: '2020-01-01T00:00:00'
    })
  })

  it('preserves API sms_compatible downgrade across re-ingest', () => {
    const db = open_contacts_db()
    insert_contacts_from_rows(db, [{ telephone_locataire: '06 11 56 39 59' }])
    expect(read(db, '+33611563959')?.status).toBe('rcs_compatible')
    db.run(`UPDATE contacts SET status = ?, checked_at = ? WHERE value = ?`, [
      'sms_compatible',
      '2024-01-01T00:00:00',
      '+33611563959'
    ])
    insert_contacts_from_rows(db, [{ telephone_locataire: '+33611563959' }])
    expect(read(db, '+33611563959')).toEqual({
      status: 'sms_compatible',
      checked_at: '2024-01-01T00:00:00'
    })
  })

  it('adds a new email when the tenant changes address', () => {
    const db = open_contacts_db()
    insert_contacts_from_rows(db, [{ email_locataire: 'old@example.com' }])
    insert_contacts_from_rows(db, [{ email_locataire: 'new@example.com' }])
    expect(read(db, 'old@example.com')?.status).toBe('ok')
    expect(read(db, 'new@example.com')?.status).toBe('ok')
  })

  it('ignores staff-like columns not in contact sets', () => {
    const db = open_contacts_db()
    insert_contacts_from_rows(db, [
      { gestionnaire: 'collab@bailleur.fr', telephone_autre: '0611563959' }
    ])
    const count = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM contacts').get()?.n
    expect(count).toBe(0)
  })

  it('stores invalid contacts in the registry', () => {
    const db = open_contacts_db()
    insert_contacts_from_rows(db, [{ telephone_candidat: '06xx', email_candidat: 'bad' }])
    expect(read(db, 'bad')?.status).toBe('invalid')
    expect(read(db, '06xx')?.status).toBe('invalid')
  })
})

describe('refresh_stale_sms_contacts', () => {
  const now = new Date('2026-08-22T12:00:00.000Z')
  const stale = activityTimestamp(
    new Date(Date.UTC(2026, 8 - 1 - RCS_RECHECK_MONTHS, 22, 12, 0, 0))
  )
  const fresh = activityTimestamp(new Date('2026-07-22T12:00:00.000Z'))
  const expected_checked_at = activityTimestamp(now)

  const read = (db: Database, value: string) =>
    db
      .query<{ status: string; checked_at: string }, [string]>(
        'SELECT status, checked_at FROM contacts WHERE value = ?'
      )
      .get(value)

  it('resets sms_compatible phones older than 6 months to rcs_compatible', () => {
    const db = open_contacts_db()
    insert_contact_if_absent(db, '+33611111111', 'sms_compatible', stale)
    expect(refresh_stale_sms_contacts(db, now)).toBe(1)
    expect(read(db, '+33611111111')).toEqual({
      status: 'rcs_compatible',
      checked_at: expected_checked_at
    })
  })

  it('leaves recent sms_compatible phones untouched', () => {
    const db = open_contacts_db()
    insert_contact_if_absent(db, '+33622222222', 'sms_compatible', fresh)
    expect(refresh_stale_sms_contacts(db, now)).toBe(0)
    expect(read(db, '+33622222222')).toEqual({
      status: 'sms_compatible',
      checked_at: fresh
    })
  })

  it('does not touch emails, invalid phones, or already rcs_compatible rows', () => {
    const db = open_contacts_db()
    insert_contact_if_absent(db, 'old@example.com', 'hard_bounce', stale)
    insert_contact_if_absent(db, '+33142000000', 'invalid', stale)
    insert_contact_if_absent(db, '+33633333333', 'rcs_compatible', stale)
    expect(refresh_stale_sms_contacts(db, now)).toBe(0)
    expect(read(db, 'old@example.com')?.status).toBe('hard_bounce')
    expect(read(db, '+33142000000')?.status).toBe('invalid')
    expect(read(db, '+33633333333')).toEqual({
      status: 'rcs_compatible',
      checked_at: stale
    })
  })

  it('resets a phone exactly at the 6-month cutoff', () => {
    const db = open_contacts_db()
    const cutoff = activityTimestamp(new Date('2026-02-22T12:00:00.000Z'))
    insert_contact_if_absent(db, '+33644444444', 'sms_compatible', cutoff)
    expect(refresh_stale_sms_contacts(db, now)).toBe(1)
    expect(read(db, '+33644444444')?.status).toBe('rcs_compatible')
  })
})
