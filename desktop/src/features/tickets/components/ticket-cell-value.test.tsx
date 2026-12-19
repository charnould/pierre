import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import { TicketCellValue } from '@/features/tickets/components/ticket-cell-value'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

const COLUMN_VALUES: ColumnValuesConfig = {
  domaine: {
    technique: { bgColor: '#CAD8FE', textColor: '#1E3A8A' }
  },
  sous_domaine: {
    eau: { bgColor: '#B8EFEA', textColor: '#115E59' }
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
