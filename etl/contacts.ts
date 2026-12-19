// Validation et normalisation strictes des contacts (courriels et téléphones E.164).
// Partagé par `audit.ts` et `build.ts` pour garantir zéro fausse coordonnée.

import parsePhoneNumberFromString, { type CountryCode } from 'libphonenumber-js/min'

const FRENCH_PHONE_REGIONS = ['FR', 'RE', 'GP', 'MQ', 'GF', 'YT'] as const
export type FrenchPhoneRegion = (typeof FRENCH_PHONE_REGIONS)[number]

const DEPARTMENT_PHONE_REGIONS: Readonly<Record<string, FrenchPhoneRegion>> = {
  '971': 'GP',
  '972': 'MQ',
  '973': 'GF',
  '974': 'RE',
  '976': 'YT'
}

export const phoneRegionForDepartment = (department: string): FrenchPhoneRegion =>
  DEPARTMENT_PHONE_REGIONS[department] ?? 'FR'

const REGION_ORDERS: Readonly<Record<FrenchPhoneRegion, readonly CountryCode[]>> = {
  FR: ['FR', 'RE', 'GP', 'MQ', 'GF', 'YT'],
  RE: ['RE', 'FR', 'GP', 'MQ', 'GF', 'YT'],
  GP: ['GP', 'FR', 'RE', 'MQ', 'GF', 'YT'],
  MQ: ['MQ', 'FR', 'RE', 'GP', 'GF', 'YT'],
  GF: ['GF', 'FR', 'RE', 'GP', 'MQ', 'YT'],
  YT: ['YT', 'FR', 'RE', 'GP', 'MQ', 'GF']
}

// Table de bits ASCII pour les caractères autorisés en partie locale d’un email canonique (minuscules).
const EMAIL_LOCAL_OK = new Uint8Array(128)
for (const ch of "abcdefghijklmnopqrstuvwxyz0123456789.!#$%&'*+/=?^_`{|}~-") {
  EMAIL_LOCAL_OK[ch.charCodeAt(0)] = 1
}

const isLowerAlnum = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 48 && c <= 57)

/** Valide strictement un courriel canonique Core Data HLM en une passe charCodeAt (zéro allocation). */
export const isValidCanonicalEmail = (value: string): boolean => {
  const len = value.length
  if (len < 6 || len > 254) return false

  let at = -1
  let prevDot = false
  for (let i = 0; i < len; i++) {
    const c = value.charCodeAt(i)
    if (c === 64) {
      if (at !== -1 || i === 0 || i > 64 || prevDot) return false
      at = i
      break
    }
    if (c >= 128 || EMAIL_LOCAL_OK[c] === 0) return false
    if (c === 46) {
      if (i === 0 || prevDot) return false
      prevDot = true
    } else {
      prevDot = false
    }
  }
  if (at === -1) return false

  const domainStart = at + 1
  const domainLen = len - domainStart
  if (domainLen < 4 || domainLen > 253) return false

  let labelStart = domainStart
  let dots = 0
  let lastDot = -1
  for (let i = domainStart; i < len; i++) {
    const c = value.charCodeAt(i)
    if (c === 46) {
      const labelLen = i - labelStart
      if (labelLen < 1 || labelLen > 63) return false
      if (!isLowerAlnum(value.charCodeAt(labelStart)) || !isLowerAlnum(value.charCodeAt(i - 1))) {
        return false
      }
      dots++
      lastDot = i
      labelStart = i + 1
    } else if (!isLowerAlnum(c) && c !== 45) {
      return false
    }
  }
  if (dots === 0) return false

  const tldStart = lastDot + 1
  const tldLen = len - tldStart
  if (tldLen < 2 || tldLen > 63) return false
  for (let i = tldStart; i < len; i++) {
    const c = value.charCodeAt(i)
    if (c < 97 || c > 122) return false
  }
  return true
}

/** Normalise un courriel brut en minuscules ; retourne `null` s’il est invalide. */
export const normalizeEmail = (raw: string): string | null => {
  const cleaned = raw.trim().toLowerCase()
  return isValidCanonicalEmail(cleaned) ? cleaned : null
}

const isE164Syntax = (value: string): boolean => {
  const len = value.length
  if (len < 8 || len > 16 || value.charCodeAt(0) !== 43) return false
  const first = value.charCodeAt(1)
  if (first < 49 || first > 57) return false
  for (let i = 2; i < len; i++) {
    const c = value.charCodeAt(i)
    if (c < 48 || c > 57) return false
  }
  return true
}

const phoneValidCache = new Map<string, boolean>()

/** Valide strictement un téléphone canonique Core Data HLM (E.164 valide selon libphonenumber-js/min). */
export const isValidCanonicalPhone = (value: string): boolean => {
  if (!isE164Syntax(value)) return false
  const cached = phoneValidCache.get(value)
  if (cached !== undefined) return cached
  if (phoneValidCache.size >= 50_000) phoneValidCache.clear()
  const parsed = parsePhoneNumberFromString(value)
  const valid = Boolean(parsed?.isValid() && parsed.number === value)
  phoneValidCache.set(value, valid)
  return valid
}

const detectDromRegion = (national10: string): FrenchPhoneRegion | null => {
  const p4 = national10.slice(0, 4)
  if (p4 === '0262' || p4 === '0263' || p4 === '0692' || p4 === '0693') return 'RE'
  if (p4 === '0590' || p4 === '0690' || p4 === '0691') return 'GP'
  if (p4 === '0596' || p4 === '0696' || p4 === '0697') return 'MQ'
  if (p4 === '0594' || p4 === '0694') return 'GF'
  if (p4 === '0269' || (p4 === '0639' && !national10.startsWith('063998'))) return 'YT'
  return null
}

/**
 * Normalise un téléphone brut vers E.164 :
 * - nettoie séparateurs (` `, `.`, `-`, `(`, `)`, `/`), `00` → `+`, `+33 (0)6...` → `+336...`
 * - restaure le `0` initial perdu par Excel sur 9 chiffres (`^[1-9]\d{8}$`)
 * - résout international (`+`/`00`) ou FR + DROM (`['FR', 'RE', 'GP', 'MQ', 'GF', 'YT']`)
 * - retourne `null` si invalide (zéro fausse coordonnée).
 */
export const normalizePhone = (
  raw: string,
  defaultRegion: FrenchPhoneRegion = 'FR'
): string | null => {
  let cleaned = raw.trim()
  if (!cleaned) return null
  if (isE164Syntax(cleaned)) {
    return isValidCanonicalPhone(cleaned) ? cleaned : null
  }
  if (cleaned.startsWith('00')) cleaned = `+${cleaned.slice(2)}`
  if (cleaned.includes('(0)')) cleaned = cleaned.replace(/^(\+\d{1,3})\s*\(0\)/u, '$1')
  cleaned = cleaned.replace(/[\s.\-()/]/gu, '')
  if (!cleaned || cleaned === '+') return null

  const hasPlus = cleaned.charCodeAt(0) === 43
  const digitsStart = hasPlus ? 1 : 0
  const digitLen = cleaned.length - digitsStart
  if (digitLen < 4 || digitLen > 15) return null
  for (let i = digitsStart; i < cleaned.length; i++) {
    const c = cleaned.charCodeAt(i)
    if (c < 48 || c > 57) return null
  }

  if (hasPlus) {
    if (isE164Syntax(cleaned) && isValidCanonicalPhone(cleaned)) return cleaned
    const parsed = parsePhoneNumberFromString(cleaned)
    return parsed?.isValid() ? parsed.number : null
  }

  if (cleaned.length === 9 && cleaned.charCodeAt(0) >= 49) {
    cleaned = `0${cleaned}`
  }

  const prefixRegion = cleaned.length === 10 ? detectDromRegion(cleaned) : null
  if (prefixRegion) {
    const parsed = parsePhoneNumberFromString(cleaned, prefixRegion)
    if (parsed?.isValid()) return parsed.number
  }

  for (const region of REGION_ORDERS[defaultRegion]) {
    if (region === prefixRegion) continue
    const parsed = parsePhoneNumberFromString(cleaned, region)
    if (parsed?.isValid()) return parsed.number
  }

  return null
}
