import { describe, expect, test } from 'bun:test'

import {
  emptyRcsCompose,
  parseRcsChoice,
  parseRcsChoices,
  parseRcsContent,
  parseStoredRcsChoices,
  rcsComposePayload,
  rcsComposeReady,
  withSmsFallback
} from './rcs-message'

describe('parseRcsChoice', () => {
  test('accepte réponse, appel, lien https et rejette le reste', () => {
    expect(parseRcsChoice({ type: 'reply', label: 'Rappelez-moi' })).toEqual({
      type: 'reply',
      label: 'Rappelez-moi'
    })
    expect(parseRcsChoice({ type: 'dial', label: 'Appeler', phone: '+33123456789' })).toEqual({
      type: 'dial',
      label: 'Appeler',
      phone: '+33123456789'
    })
    expect(
      parseRcsChoice({
        type: 'url',
        label: 'Espace client',
        url: 'https://bailleur.fr'
      })
    ).toEqual({
      type: 'url',
      label: 'Espace client',
      url: 'https://bailleur.fr'
    })
    expect(
      parseRcsChoice({
        type: 'reply',
        label: 'Trop long pour un bouton RCS !!'
      })
    ).toBeNull()
    expect(parseRcsChoice({ id: 'rappeler', label: 'Être rappelé' })).toBeNull()
    expect(parseRcsChoice({ type: 'email', label: 'Écrire', email: 'a@b.fr' })).toBeNull()
    expect(parseRcsChoice({ type: 'location', label: 'Agence', query: '12 rue' })).toBeNull()
    expect(parseRcsChoice({ type: 'url', label: 'Lien', url: 'http://example.fr' })).toBeNull()
    expect(
      parseRcsChoice({
        type: 'url',
        label: 'Mail',
        url: 'mailto:recouvrement@bailleur.fr'
      })
    ).toBeNull()
    expect(parseRcsChoice({ type: 'url', label: 'Lien', url: 'https:foo' })).toBeNull()
  })
})

describe('parseRcsChoices', () => {
  test('undefined est une liste vide, null et doublons sont invalides', () => {
    expect(parseRcsChoices(undefined)).toEqual([])
    expect(parseRcsChoices(null)).toBeNull()
    expect(parseRcsChoices([{ type: 'reply', label: 'Oui' }])).toEqual([
      { type: 'reply', label: 'Oui' }
    ])
    expect(
      parseRcsChoices([
        { type: 'reply', label: 'Oui' },
        { type: 'reply', label: 'Oui' }
      ])
    ).toBeNull()
    expect(
      parseRcsChoices(
        Array.from({ length: 12 }, (_, index) => ({
          type: 'reply',
          label: `B${index}`
        }))
      )
    ).toBeNull()
  })
})

describe('parseStoredRcsChoices', () => {
  test('valide strictement les boutons typés sans shim legacy', () => {
    expect(parseStoredRcsChoices(undefined)).toEqual([])
    expect(parseStoredRcsChoices(null)).toBeNull()
    expect(parseStoredRcsChoices(['Être rappelé'])).toBeNull()
    expect(parseStoredRcsChoices([{ id: 'rappeler', label: 'Être rappelé' }])).toBeNull()
    expect(
      parseStoredRcsChoices([{ type: 'reply', label: 'Être rappelé', id: 'legacy' }])
    ).toBeNull()
    expect(
      parseStoredRcsChoices([{ type: 'reply', label: 'Transmettre le justificatif' }])
    ).toEqual([{ type: 'reply', label: 'Transmettre le justificatif' }])
    expect(
      parseStoredRcsChoices([{ type: 'url', label: 'Lien', url: 'http://example.fr' }])
    ).toEqual([{ type: 'url', label: 'Lien', url: 'http://example.fr' }])
  })
})

describe('parseRcsContent', () => {
  test('exige un body et garde le SMS optionnel', () => {
    expect(
      parseRcsContent({
        body: 'RCS',
        sms_fallback: 'SMS',
        choices: [
          { type: 'reply', label: 'Oui' },
          { type: 'reply', label: 'Oui' }
        ]
      })
    ).toBeNull()
    expect(parseRcsContent({ body: 'RCS' })).toEqual({
      body: 'RCS',
      choices: []
    })
    expect(parseRcsContent({ body: '', sms_fallback: 'SMS', choices: [] })).toBeNull()
    expect(
      parseRcsContent({
        body: 'RCS',
        choices: [{ id: 'rappeler', label: 'Être rappelé' }]
      })
    ).toBeNull()
    expect(
      parseRcsContent({
        action: 'Relancer',
        body: 'RCS',
        sms_fallback: 'SMS',
        choices: [
          { type: 'reply', label: 'Oui' },
          { type: 'dial', label: 'Appeler', phone: '+33123456789' },
          { type: 'url', label: 'Site', url: 'https://bailleur.fr' }
        ]
      })
    ).toEqual({
      action: 'Relancer',
      body: 'RCS',
      sms_fallback: 'SMS',
      choices: [
        { type: 'reply', label: 'Oui' },
        { type: 'dial', label: 'Appeler', phone: '+33123456789' },
        { type: 'url', label: 'Site', url: 'https://bailleur.fr' }
      ]
    })
  })

  test('withSmsFallback matérialise le SMS avec le body si besoin', () => {
    expect(withSmsFallback({ body: 'RCS', choices: [] })).toEqual({
      body: 'RCS',
      sms_fallback: 'RCS',
      choices: []
    })
    expect(withSmsFallback({ body: 'RCS', sms_fallback: 'SMS', choices: [] })).toEqual({
      body: 'RCS',
      sms_fallback: 'SMS',
      choices: []
    })
  })
})

describe('emptyRcsCompose', () => {
  test('préremplit le destinataire et laisse le reste vide', () => {
    expect(emptyRcsCompose('0611223344')).toEqual({
      destinataire: '0611223344',
      body: '',
      sms_fallback: '',
      choices: []
    })
  })
})

describe('rcsComposeReady', () => {
  test('demande un destinataire et un body, pas un SMS distinct', () => {
    expect(
      rcsComposeReady({
        destinataire: '',
        body: 'RCS',
        sms_fallback: '',
        choices: []
      })
    ).toBe(false)
    expect(
      rcsComposeReady({
        destinataire: '0611223344',
        body: 'RCS',
        sms_fallback: '',
        choices: []
      })
    ).toBe(true)
    expect(
      rcsComposePayload({
        destinataire: '0611223344',
        body: 'RCS',
        sms_fallback: '',
        choices: []
      })
    ).toEqual({
      destinataire: '0611223344',
      contenu: { body: 'RCS', sms_fallback: 'RCS', choices: [] }
    })
    expect(
      rcsComposeReady({
        destinataire: '0611223344',
        body: 'RCS',
        sms_fallback: 'SMS',
        choices: [{ type: 'reply', label: '' }]
      })
    ).toBe(false)
  })
})
