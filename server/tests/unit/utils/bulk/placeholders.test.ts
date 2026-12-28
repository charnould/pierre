import { describe, expect, it } from 'bun:test'

import type { BulkDelivery } from '../../../../../shared/bulk-operations'
import {
  applyPlaceholders,
  collectPlaceholders,
  deliveryPlaceholders,
  renderContent,
  stringifyPlaceholderValue,
  unresolvedPlaceholders
} from '../../../../utils/bulk/placeholders'

describe('placeholders', () => {
  it('collecte les clés dans une chaîne et un objet RCS', () => {
    expect(
      [...collectPlaceholders('Bonjour {{ nom_locataire }} ({{id_bail}})')].toSorted()
    ).toEqual(['id_bail', 'nom_locataire'])
    expect([
      ...collectPlaceholders({
        conversation: [{ text: 'Réf. {{id_bail}}' }, { amount: 12 }]
      })
    ]).toEqual(['id_bail'])
  })

  it('remplace uniquement les chaînes, récursivement', () => {
    expect(applyPlaceholders('{{nom}} — {{manquant}}', { nom: 'Ada' })).toBe('Ada — {{manquant}}')
    expect(
      applyPlaceholders({ conversation: [{ text: 'Hi {{nom}}' }], n: 3 }, { nom: 'Ada' })
    ).toEqual({ conversation: [{ text: 'Hi Ada' }], n: 3 })
  })

  it('signale les placeholders encore présents après rendu', () => {
    expect(unresolvedPlaceholders('ok {{reste}}')).toEqual(['reste'])
    expect(unresolvedPlaceholders({ text: 'ok' })).toEqual([])
  })

  it('stringify les valeurs de requête', () => {
    expect(stringifyPlaceholderValue(null)).toBe('')
    expect(stringifyPlaceholderValue(12.5)).toBe('12.5')
    expect(stringifyPlaceholderValue(true)).toBe('oui')
    expect(stringifyPlaceholderValue(false)).toBe('non')
    expect(stringifyPlaceholderValue('  x  ')).toBe('x')
    expect(stringifyPlaceholderValue('2026-08-28')).toBe('2026-08-28')
    expect(stringifyPlaceholderValue('2026-08-28T14:30:00Z')).toBe('2026-08-28T14:30:00Z')
    expect(stringifyPlaceholderValue('001234')).toBe('001234')
  })

  it('collecte les placeholders inline et applique les bindings exacts', () => {
    const delivery: BulkDelivery = {
      kind: 'fallback',
      steps: [
        {
          medium: 'email',
          action: 'Relancer',
          subject: 'Solde {{montant}}',
          body: 'Au {{date}}',
          placeholderBindings: {
            montant: 'solde_locataire',
            date: 'date_du_jour'
          }
        }
      ]
    }
    expect([...deliveryPlaceholders(delivery)]).toEqual(['montant', 'date'])
    const firstStep = delivery.steps[0]
    if (firstStep.medium !== 'email') throw new Error('Expected email delivery step')
    expect(
      renderContent(
        { subject: firstStep.subject, body: firstStep.body },
        firstStep.placeholderBindings,
        { solde_locataire: 12 },
        new Date(2026, 7, 28)
      )
    ).toEqual({ subject: 'Solde 12', body: 'Au 28/08/2026' })
    expect(() => renderContent('{{montant}}', {}, { solde_locataire: 12 }, new Date())).toThrow(
      /Bindings manquants/
    )
    expect(() =>
      renderContent(
        '{{montant}}',
        { montant: 'colonne_supprimee' },
        { solde_locataire: 12 },
        new Date()
      )
    ).toThrow(/Colonne inconnue/)
  })
})
