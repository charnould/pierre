import { Database } from 'bun:sqlite'

import parsePhoneNumberFromString from 'libphonenumber-js/max'
import { z } from 'zod'

import { activityTimestamp } from '../../shared/activities'
import { openDatastore, readDatastore } from './datastore-db'

export const CONTACTS_TABLE = 'contacts'

/** Months after a `sms_compatible` check before the cron retries RCS (ingest assumption). */
export const RCS_RECHECK_MONTHS = 6

export type TelephoneStatus = 'invalid' | 'sms_compatible' | 'rcs_compatible'
export type EmailStatus = 'invalid' | 'ok' | 'soft_bounce' | 'hard_bounce'
export type ContactStatus = TelephoneStatus | EmailStatus

export type ContactRow = {
  value: string
  status: ContactStatus
}

const TelephoneRowSchema = z.object({
  value: z.string().min(1),
  status: z.enum(['invalid', 'sms_compatible', 'rcs_compatible'])
})

const EmailRowSchema = z.object({
  value: z.string().min(1),
  status: z.enum(['invalid', 'ok', 'soft_bounce', 'hard_bounce'])
})

const EmailSyntaxSchema = z.email()

export const phone_raw_from_cell = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    const digits = String(Math.trunc(Math.abs(value)))
    if (/^[1-9]\d{8}$/.test(digits)) return `0${digits}`
    return digits
  }
  if (typeof value !== 'string') return null
  const s = value.trim()
  return s === '' ? null : s
}

export const clean_phone_digits = (raw: string): string => {
  let s = raw.trim()
  if (s.startsWith('00')) s = `+${s.slice(2)}`
  return s.replace(/[\s.\-()/]/g, '')
}

/** Normalize + classify a phone for registry insert and outbound validation. */
export const normalize_telephone = (raw: unknown): { value: string; status: TelephoneStatus } => {
  const as_str = phone_raw_from_cell(raw)
  if (as_str === null) return { value: '', status: 'invalid' }

  const cleaned = clean_phone_digits(as_str)
  if (cleaned === '' || cleaned === '+') return { value: cleaned, status: 'invalid' }
  if (!/^\+?\d+$/.test(cleaned)) return { value: cleaned, status: 'invalid' }

  const phone = parsePhoneNumberFromString(cleaned, 'FR')
  if (!phone?.isValid()) return { value: cleaned, status: 'invalid' }

  const e164 = phone.format('E.164')
  const line_type = phone.getType()
  if (line_type === 'MOBILE' || line_type === 'FIXED_LINE_OR_MOBILE') {
    return { value: e164, status: 'rcs_compatible' }
  }
  return { value: e164, status: 'invalid' }
}

const FRENCH_PHONE_REGIONS = ['FR', 'RE', 'GP', 'MQ', 'GF', 'YT'] as const
const FRENCH_PHONE_REGION_SET = new Set<string>(FRENCH_PHONE_REGIONS)

export const normalize_french_national_phone = (raw: string): string | null => {
  const cleaned = clean_phone_digits(raw)
  if (cleaned === '' || cleaned === '+' || !/^\+?\d+$/.test(cleaned)) return null
  const candidates = cleaned.startsWith('+') ? (['FR'] as const) : FRENCH_PHONE_REGIONS
  for (const region of candidates) {
    const phone = parsePhoneNumberFromString(cleaned, region)
    if (!phone?.isValid()) continue
    if (!phone.country || !FRENCH_PHONE_REGION_SET.has(phone.country)) continue
    const national = phone.formatNational().replace(/\D/g, '')
    if (/^\d{10}$/.test(national)) return national
  }
  return null
}

/** Normalize + classify an email (lowercase trim; syntax via Zod). */
export const normalize_email = (raw: unknown): { value: string; status: EmailStatus } => {
  const value = (typeof raw === 'string' ? raw : '').trim().toLowerCase()
  if (value === '') return { value: '', status: 'invalid' }
  return {
    value,
    status: EmailSyntaxSchema.safeParse(value).success ? 'ok' : 'invalid'
  }
}

export const parse_contact_row = (row: { value: string; status: string }): ContactRow => {
  if (row.value.includes('@')) return EmailRowSchema.parse(row)
  return TelephoneRowSchema.parse(row)
}

/** `sms_compatible` skips RCS. Absent or `rcs_compatible` still tries RCS. */
export const mobile_channel = (e164: string, db?: Database): 'rcs' | 'sms' => {
  if (!e164) return 'rcs'
  const conn = db ?? readDatastore().db
  const row = conn
    .query<{ status: string }, [string]>('SELECT status FROM contacts WHERE address = ?')
    .get(e164)
  return row?.status === 'sms_compatible' ? 'sms' : 'rcs'
}

/** Remember that RCS failed for this phone. Re-ingest must not overwrite it. */
export const mark_sms_compatible = (db: Database, value: string, now: Date = new Date()): void => {
  if (!value || value.includes('@')) return
  const checked_at = activityTimestamp(now)
  db.run(
    `INSERT INTO contacts (address, status, checked_at) VALUES (?, 'sms_compatible', ?)
     ON CONFLICT(address) DO UPDATE SET status = 'sms_compatible', checked_at = excluded.checked_at`,
    [value, checked_at]
  )
}

export const insert_contact_if_absent = (
  db: Database,
  value: string,
  status: ContactStatus,
  checked_at: string = activityTimestamp()
): void => {
  if (value === '') return
  const row = parse_contact_row({ value, status })
  db.run(
    `INSERT INTO contacts (address, status, checked_at) VALUES (?, ?, ?) ON CONFLICT(address) DO NOTHING`,
    [row.value, row.status, checked_at]
  )
}

/**
 * INSERT-only bulk contact registration for Core Data HLM (`baux` / `candidatures`).
 * Existing addresses keep their observed status (`sms_compatible`, email bounces).
 */
export const insert_core_contacts = (
  db: Database,
  emails: Iterable<string>,
  phones: Iterable<string>
): void => {
  const checked_at = activityTimestamp()
  const insert = db.prepare(
    `INSERT INTO contacts (address, status, checked_at) VALUES (?, ?, ?) ON CONFLICT(address) DO NOTHING`
  )
  try {
    for (const rawEmail of emails) {
      const { value, status } = normalize_email(rawEmail)
      if (value) insert.run(value, status, checked_at)
    }
    for (const rawPhone of phones) {
      const { value, status } = normalize_telephone(rawPhone)
      if (value) insert.run(value, status, checked_at)
    }
  } finally {
    insert.finalize()
  }
}

const months_ago = (months: number, from: Date): Date => {
  const date = new Date(from.getTime())
  date.setUTCMonth(date.getUTCMonth() - months)
  return date
}

/** Reset stale `sms_compatible` phones to `rcs_compatible` (same assumption as ingest). */
export const refresh_stale_sms_contacts = (db?: Database, now: Date = new Date()): number => {
  const run = (database: Database) => {
    const checked_at = activityTimestamp(now)
    const cutoff = activityTimestamp(months_ago(RCS_RECHECK_MONTHS, now))
    return database.run(
      `UPDATE contacts
       SET status = 'rcs_compatible', checked_at = ?
       WHERE status = 'sms_compatible'
         AND checked_at <= ?
         AND address NOT LIKE '%@%'`,
      [checked_at, cutoff]
    ).changes
  }
  if (db) return run(db)
  const opened = openDatastore()
  try {
    return run(opened)
  } finally {
    opened.close()
  }
}
