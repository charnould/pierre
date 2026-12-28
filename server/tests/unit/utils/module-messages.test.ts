import { describe, expect, test } from 'bun:test'

import {
  ModuleMessageError,
  parseModuleMessage,
  parseModuleMessages
} from '../../../utils/module-messages'

const repaymentRcs = JSON.stringify({
  group: 'RCS',
  action: 'Relancer',
  label: 'Relance',
  body: 'Bonjour.',
  choices: [{ type: 'reply', label: 'Oui' }]
})

const locataire = `---
group: Courriel
action: Relancer
to: locataire
label: Relance
subject: Objet
---
Corps`

const caf = `---
group: CAF
action: Contacter la CAF
to: caf
label: Quittances
subject: Objet
email: caf@example.fr
---
Corps`

const relocationRcsDefault = JSON.stringify({
  group: 'Visite',
  action: 'Proposer une visite',
  label: 'Visite candidat',
  body: 'Bonjour {{ nom_destinataire }}, lot {{ id_lot }}.',
  choices: []
})

const relocationEmailTiers = `---
group: Prestataires
action: Relancer le prestataire travaux
to: tiers
label: Relance travaux
subject: Lot {{ id_lot }}
email: travaux@prestataire.fr
---
Merci de confirmer la disponibilité du {{ disponibilite_du_logement_le }}.`

const relocationEmailSortant = `---
group: Sortant
action: Planifier l’état des lieux de sortie
to: sortant
label: Confirmation EDLS
subject: Sortie {{ id_lot }}
---
Bonjour {{ nom_locataire_sortant }}.`

describe('module messages', () => {
  test('parses repayment RCS and markdown emails identically to v1 contract', () => {
    expect(parseModuleMessage(repaymentRcs, 'repayment').kind).toBe('rcs')
    expect(parseModuleMessage(locataire, 'repayment')).toMatchObject({
      kind: 'email',
      to: 'locataire',
      email: null
    })
    expect(parseModuleMessage(caf, 'repayment')).toMatchObject({
      kind: 'email',
      to: 'caf',
      email: 'caf@example.fr'
    })
  })

  test('parses relocation RCS (default candidat) and markdown emails (candidat/sortant/entrant/tiers)', () => {
    expect(parseModuleMessage(relocationRcsDefault, 'relocation')).toMatchObject({
      kind: 'rcs',
      to: 'candidat',
      label: 'Visite candidat'
    })
    expect(parseModuleMessage(relocationEmailTiers, 'relocation')).toMatchObject({
      kind: 'email',
      to: 'tiers',
      email: 'travaux@prestataire.fr'
    })
    expect(parseModuleMessage(relocationEmailSortant, 'relocation')).toMatchObject({
      kind: 'email',
      to: 'sortant',
      email: null
    })

    // Tiers without email -> rejected
    expect(() =>
      parseModuleMessage(
        relocationEmailTiers.replace('email: travaux@prestataire.fr\n', ''),
        'relocation'
      )
    ).toThrow(ModuleMessageError)

    // Non-tiers with email -> rejected
    expect(() =>
      parseModuleMessage(
        relocationEmailSortant.replace('to: sortant', 'to: sortant\nemail: x@y.fr'),
        'relocation'
      )
    ).toThrow(ModuleMessageError)
  })

  test('rejects unknown keys, duplicate labels, and empty collections', () => {
    expect(() =>
      parseModuleMessage(repaymentRcs.replace('"group"', '"channel": "rcs", "group"'))
    ).toThrow(ModuleMessageError)
    expect(() => parseModuleMessages(JSON.stringify([repaymentRcs, repaymentRcs]))).toThrow(
      'en double'
    )
    expect(() => parseModuleMessages('[]')).toThrow('requis')
  })
})
