import { describe, expect, it } from 'bun:test'

import {
  isValidCanonicalEmail,
  isValidCanonicalPhone,
  normalizeEmail,
  normalizePhone,
  phoneRegionForDepartment
} from './contacts'

describe('contacts : courriels stricts et normalisation', () => {
  it('valide les courriels canoniques en minuscules et rejette majuscules, doubles points, TLD courts et longueurs hors bornes', () => {
    expect(isValidCanonicalEmail('jean.dupont@exemple.fr')).toBe(true)
    expect(isValidCanonicalEmail("a+b_c-d'e@sous-domaine.bailleur.gouv.fr")).toBe(true)

    expect(isValidCanonicalEmail('')).toBe(false)
    expect(isValidCanonicalEmail('Jean.Dupont@exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean@Exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('.jean@exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean.@exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean..dupont@exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean@exemple')).toBe(false)
    expect(isValidCanonicalEmail('jean@exemple.f')).toBe(false)
    expect(isValidCanonicalEmail('jean@-exemple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean@exemple-.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean@ex@mple.fr')).toBe(false)
    expect(isValidCanonicalEmail('jean dupont@exemple.fr')).toBe(false)

    // Limites RFC 5321 : 64 chars partie locale, 254 total
    expect(isValidCanonicalEmail(`${'a'.repeat(64)}@exemple.fr`)).toBe(true)
    expect(isValidCanonicalEmail(`${'a'.repeat(65)}@exemple.fr`)).toBe(false)
    expect(isValidCanonicalEmail(`a@${'b'.repeat(63)}.fr`)).toBe(true)
    expect(isValidCanonicalEmail(`a@${'b'.repeat(64)}.fr`)).toBe(false)
  })

  it('normalise les courriels bruts et retourne null sur invalides', () => {
    expect(normalizeEmail('  Jean.Dupont@EXEMPLE.FR \n')).toBe('jean.dupont@exemple.fr')
    expect(normalizeEmail('pas-un-email')).toBeNull()
    expect(normalizeEmail('')).toBeNull()
  })
})

describe('contacts : téléphones E.164 FR, DROM et internationaux', () => {
  it('valide strictement E.164 canonique', () => {
    expect(isValidCanonicalPhone('+33612345678')).toBe(true)
    expect(isValidCanonicalPhone('+33639980001')).toBe(true) // fiction ARCEP FR
    expect(isValidCanonicalPhone('+262692123456')).toBe(true) // Réunion
    expect(isValidCanonicalPhone('+590690123456')).toBe(true) // Guadeloupe
    expect(isValidCanonicalPhone('+41791234567')).toBe(true) // Suisse

    expect(isValidCanonicalPhone('0612345678')).toBe(false)
    expect(isValidCanonicalPhone('+33 6 12 34 56 78')).toBe(false)
    expect(isValidCanonicalPhone('+33000000000')).toBe(false)
    expect(isValidCanonicalPhone('+0123456789')).toBe(false)
    expect(isValidCanonicalPhone('')).toBe(false)
  })

  it('normalise les formats ERP sales (séparateurs, 00, +33(0), zéro perdu Excel, 5 DROM, fiction ARCEP) et rejette les faux numéros', () => {
    expect(normalizePhone('06 12.34-56/78')).toBe('+33612345678')
    expect(normalizePhone('+33 (0)6 12 34 56 78')).toBe('+33612345678')
    expect(normalizePhone('0033 1 42 68 53 00')).toBe('+33142685300')
    expect(normalizePhone('612345678')).toBe('+33612345678') // 0 initial perdu par Excel

    // 5 DROM détectés automatiquement même avec defaultRegion = 'FR'
    expect(normalizePhone('0690 12 34 56')).toBe('+590690123456') // GP
    expect(normalizePhone('0696 12 34 56')).toBe('+596696123456') // MQ
    expect(normalizePhone('0694 12 34 56')).toBe('+594694123456') // GF
    expect(normalizePhone('0262 12 34 56')).toBe('+262262123456') // RE
    expect(normalizePhone('0269 61 12 34')).toBe('+262269611234') // YT fixe
    expect(normalizePhone('0639 69 12 34')).toBe('+262639691234') // YT mobile

    // Les numéros de fiction ARCEP 063998xxxx restent en métropole FR (pas Mayotte)
    expect(normalizePhone('0639980042')).toBe('+33639980042')

    // International
    expect(normalizePhone('0041 79 123 45 67')).toBe('+41791234567')

    // Zéro fausse coordonnée
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone('   ')).toBeNull()
    expect(normalizePhone('0000000000')).toBeNull()
    expect(normalizePhone('123')).toBeNull()
    expect(normalizePhone('numero_faux')).toBeNull()
    expect(normalizePhone('+3399999999999999')).toBeNull()
  })

  it('mappe les départements vers leur région téléphone', () => {
    expect(phoneRegionForDepartment('971')).toBe('GP')
    expect(phoneRegionForDepartment('972')).toBe('MQ')
    expect(phoneRegionForDepartment('973')).toBe('GF')
    expect(phoneRegionForDepartment('974')).toBe('RE')
    expect(phoneRegionForDepartment('976')).toBe('YT')
    expect(phoneRegionForDepartment('21')).toBe('FR')
    expect(phoneRegionForDepartment('2A')).toBe('FR')
  })
})
