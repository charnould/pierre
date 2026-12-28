import { describe, expect, it } from 'bun:test'

import {
  ACTIVITY_DETAILS_SCHEMAS,
  ACTIVITY_MODULES,
  ACTIVITY_TYPES,
  activityTimestamp,
  actorToken,
  isHumanActor,
  isValidActor,
  mentionOf
} from '../../../../shared/activities'

describe('shared/activities helpers', () => {
  it('valide strictement les schémas details des 10 types', () => {
    expect(ACTIVITY_DETAILS_SCHEMAS.note.parse(null)).toBeNull()
    expect(() => ACTIVITY_DETAILS_SCHEMAS.note.parse({ text: 'Bonjour' })).toThrow()
    expect(
      ACTIVITY_DETAILS_SCHEMAS.tache.parse({
        assignes: ['@alice'],
        resultat: 'Fait'
      })
    ).toEqual({ assignes: ['@alice'], resultat: 'Fait' })
    expect(
      ACTIVITY_DETAILS_SCHEMAS.message_sortant.parse({
        destinataire: 'locataire',
        action: 'Relance'
      })
    ).toEqual({ destinataire: 'locataire', action: 'Relance' })
    expect(
      ACTIVITY_DETAILS_SCHEMAS.changement.parse({
        avant: ['décès'],
        apres: ['+65 ans']
      })
    ).toEqual({ avant: ['décès'], apres: ['+65 ans'] })
    expect(() =>
      ACTIVITY_DETAILS_SCHEMAS.changement.parse({
        before: null,
        after: 'amiable'
      })
    ).toThrow()
  })

  it('normalise et valide les jetons acteurs sans préfixe', () => {
    expect(actorToken('Alice.Dupont@Exemple.fr')).toBe('@alice.dupont')
    expect(isHumanActor('@alice')).toBe(true)
    expect(isHumanActor('@agent')).toBe(false)
    expect(isValidActor('@alice')).toBe(true)
    expect(isValidActor('@agent')).toBe(true)
    expect(isValidActor('locataire')).toBe(true)
    expect(isValidActor('erp')).toBe(true)
    expect(isValidActor('user:alice@exemple.fr')).toBe(false)
  })

  it('mentionOf retrouve l’acteur exact', () => {
    const mentions = [
      { actor: '@alice', role: 'mention' as const },
      { actor: '@bob', role: 'assignation' as const }
    ]
    expect(mentionOf(mentions, '@alice')).toEqual(mentions[0]!)
    expect(mentionOf(mentions, 'alice@exemple.fr')).toBeNull()
  })

  it('activityTimestamp strippe les millisecondes et conserve UTC', () => {
    expect(activityTimestamp(new Date('2026-08-15T09:17:00.123Z'))).toBe('2026-08-15T09:17:00Z')
  })

  it('expose les 11 types et les 9 modules canoniques en français', () => {
    expect(ACTIVITY_TYPES).toEqual([
      'note',
      'tache',
      'message_sortant',
      'message_entrant',
      'changement',
      'dossier_impayes',
      'campagne',
      'automatisation',
      'collecte',
      'brouillon_ia',
      'attestation_assurance'
    ])
    expect(ACTIVITY_MODULES).toEqual([
      'impayes',
      'reclamations',
      'bail',
      'relocation',
      'assurances',
      'campagnes',
      'automatisations',
      'collectes',
      'a_qualifier'
    ])
  })
})
