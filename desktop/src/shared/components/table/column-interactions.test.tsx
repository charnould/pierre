import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { ColumnHeaderPopover } from './column-header-popover'
import { ColumnResizeHandle } from './column-resize-handle'
import { DataColumnHeader } from './data-column-header'

describe('column interactions', () => {
  test('DataColumnHeader affiche le nom brut BDD et délègue au popover unique', () => {
    const markup = renderToStaticMarkup(
      <DataColumnHeader
        title="metiers"
        popover={
          <ColumnHeaderPopover
            open={false}
            onOpenChange={() => {}}
            columnLabel="metiers"
            badgeCount={2}
            enableFacets
            search=""
            onSearchChange={() => {}}
            showColorize={false}
            colorizeLabel="Coloriser les valeurs"
            colorizing={false}
            onColorize={() => {}}
            showValueList={false}
            displayedValues={[]}
            selectedSet={new Set()}
            onSelectAll={() => {}}
            onClear={() => {}}
            onToggleValue={() => {}}
            renderValueLabel={(v) => v}
          />
        }
      />
    )

    expect(markup).toContain('metiers')
    expect(markup).toContain('2 valeurs filtrées')
    expect(markup).not.toContain('Trier metiers')
  })

  test('la poignée de redimensionnement reste discrète au repos et interactive au survol', () => {
    const markup = renderToStaticMarkup(
      <ColumnResizeHandle
        header={{
          column: {
            getCanResize: () => true,
            getIsResizing: () => false
          },
          getResizeHandler: () => () => {}
        }}
      />
    )

    expect(markup).toContain('Redimensionner la colonne')
    expect(markup).toContain('hover:before:bg-primary/60')
    expect(markup).not.toContain('before:bg-border')
  })
})
