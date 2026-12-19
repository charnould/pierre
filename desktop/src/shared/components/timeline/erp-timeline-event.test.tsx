import { describe, expect, test } from 'bun:test'

import type { TimelineEvent } from '@pierre/shared/timeline'
import { renderToStaticMarkup } from 'react-dom/server'

import { ErpTimelineEvent } from './erp-timeline-event'
import { TimelineStream } from './timeline-envelope'

function renderErp(
  event: TimelineEvent,
  opts: {
    showDay?: boolean
    newDay?: boolean
    workOrderMeta?: { prestataire?: string; contexte?: string; corps_etat?: string[] }
  } = {}
) {
  return renderToStaticMarkup(
    <TimelineStream>
      <ErpTimelineEvent
        event={event}
        showDay={opts.showDay}
        newDay={opts.newDay}
        workOrderMeta={opts.workOrderMeta}
      />
    </TimelineStream>
  )
}

describe('ErpTimelineEvent', () => {
  test('renders lease milestones as 1-line rows without "Base de données" and humanizes motif_fin_bail', () => {
    const html = renderErp({
      date: '2026-11-27',
      type: 'bail.liberation_physique',
      acteur: 'erp',
      ref: 'BAIL-1',
      motif_fin_bail: 'conge_locataire'
    })
    expect(html).not.toContain('Base de données')
    expect(html).not.toContain('conge_locataire')
    expect(html).not.toContain('data-timeline-surface="paper"')
    expect(html).toContain('Libération physique')
    expect(html).toContain('Congé locataire')
    expect(html).toContain('Libéré')
  })

  test('renders bon_travaux.termine as a 1-line row enriched with MARIO corps_etat and prestataire', () => {
    const html = renderErp(
      {
        date: '2026-11-25',
        type: 'bon_travaux.termine',
        acteur: 'erp',
        ref: 'BDC-2026-0006',
        montant_facture_ht_en_euros: 498.44
      },
      {
        showDay: false,
        workOrderMeta: {
          prestataire: 'SARL Durand',
          contexte: 'relocation',
          corps_etat: ['plomberie', 'electricite']
        }
      }
    )
    expect(html).not.toContain('Base de données')
    expect(html).not.toContain('data-timeline-surface="paper"')
    expect(html).toContain('Bon de commande terminé')
    expect(html).toContain('Plomberie, Électricité')
    expect(html).toContain('SARL Durand')
    expect(html).toContain('498,44')
    expect(html.match(/BDC-2026-0006/g)).toHaveLength(1)
    expect(html).not.toContain('25 nov.')
  })

  test('renders bon_travaux.emis with MARIO pills (deduplicating lieu when espaces present) and hides raw prestations', () => {
    const html = renderErp({
      date: '2026-11-10',
      type: 'bon_travaux.emis',
      acteur: 'erp',
      ref: 'BDC-2026-0007',
      nom_prestataire: 'Peinture 21',
      montant_engage_ht_en_euros: 596.66,
      prestations: ['ART:4012 - Reprise plafond placo Qté:1 M2', 'Lessivage murs'],
      corps_etat: ['enveloppe', 'platrerie'],
      acte: ['mise_en_securite', 'intervention'],
      lieu: ['toit_facade', 'logement'],
      espaces: ['chambre'],
      signaux: ['sinistre', 'adaptation_pmr']
    })
    expect(html).not.toContain('Base de données')
    expect(html).not.toContain('ART:4012')
    expect(html).not.toContain('Lessivage murs')
    expect(html).toContain('data-timeline-surface="paper"')
    expect(html).toContain('Bon de commande émis')
    expect(html).toContain('Peinture 21')
    expect(html).toContain('Enveloppe')
    expect(html).toContain('Plâtrerie')
    expect(html).toContain('Mise en sécurité')
    expect(html).toContain('Chambre')
    expect(html).not.toContain('Toit / façade')
    expect(html).toContain('data-pill-tone="amber"')
    expect(html).toContain('data-pill-tone="crimson"')
    expect(html).toContain('Sinistre')
    expect(html).toContain('data-pill-tone="cobalt"')
    expect(html).toContain('Adaptation PMR')
    expect(html.match(/BDC-2026-0007/g)).toHaveLength(1)
  })

  test('falls back to a crisp 1-line row on bon_travaux.emis when MARIO qualifications are absent', () => {
    const html = renderErp({
      date: '2026-11-10',
      type: 'bon_travaux.emis',
      acteur: 'erp',
      ref: 'BDC-2026-0008',
      nom_prestataire: 'Atelier Sols',
      montant_engage_ht_en_euros: 320,
      prestations: ['Intitulé BPU brut ignoré']
    })
    expect(html).not.toContain('data-timeline-surface="paper"')
    expect(html).not.toContain('Intitulé BPU brut ignoré')
    expect(html).toContain('Bon de commande émis')
    expect(html).toContain('Atelier Sols')
  })
})
