import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import { TicketCellValue } from '@/features/tickets/components/tickets-columns'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

const COLUMN_VALUES: ColumnValuesConfig = {
  domaine: {
    technique: { bgColor: '#CAD8FE', textColor: '#1E3A8A' }
  },
  metiers: {
    plomberie: { bgColor: '#B8EFEA', textColor: '#115E59' },
    enveloppe: { bgColor: '#FDE5A8', textColor: '#78350F' }
  },
  statut: {
    ouvert: { bgColor: '#BCEFD4', textColor: '#065F46' }
  }
}

describe('TicketCellValue', () => {
  test('affiche l’icône CARL sur une colonne CARL colorisée sans bordure', () => {
    const html = renderToStaticMarkup(
      <UiSettingsProvider>
        <TicketCellValue column="domaine" value="technique" columnValues={COLUMN_VALUES} />
      </UiSettingsProvider>
    )

    expect(html).toContain('data-cell-badge=""')
    expect(html).toContain('data-icon="inline-start"')
    expect(html).not.toContain('--cell-border')
  })

  test('affiche un badge par valeur atomique sur une colonne tableau CARL colorisée', () => {
    const html = renderToStaticMarkup(
      <UiSettingsProvider>
        <TicketCellValue
          column="metiers"
          value={['plomberie', 'enveloppe']}
          columnValues={COLUMN_VALUES}
        />
      </UiSettingsProvider>
    )

    expect(html.match(/data-cell-badge=""/g)).toHaveLength(2)
    expect(html).toContain('Plomberie')
    expect(html).toContain('Enveloppe')
    expect(html).toContain('data-icon="inline-start"')
  })

  test('affiche une liste formatée jointe ou un tiret sur une colonne tableau CARL non colorisée', () => {
    const joined = renderToStaticMarkup(
      <UiSettingsProvider>
        <TicketCellValue column="espaces" value={['salle_de_bain', 'toiture']} />
      </UiSettingsProvider>
    )
    expect(joined).toContain('Salle de bain, Toiture')
    expect(joined).not.toContain('data-cell-badge=""')

    const empty = renderToStaticMarkup(
      <UiSettingsProvider>
        <TicketCellValue column="espaces" value={[]} />
      </UiSettingsProvider>
    )
    expect(empty).toContain('—')
  })

  test('affiche une pastille texte seul sur une colonne non-CARL colorisée sans bordure', () => {
    const html = renderToStaticMarkup(
      <UiSettingsProvider>
        <TicketCellValue column="statut" value="ouvert" columnValues={COLUMN_VALUES} />
      </UiSettingsProvider>
    )

    expect(html).toContain('data-cell-badge=""')
    expect(html).not.toContain('data-icon="inline-start"')
    expect(html).not.toContain('<svg')
    expect(html).not.toContain('--cell-border')
  })
})
