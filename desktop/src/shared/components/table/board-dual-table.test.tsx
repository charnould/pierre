import { describe, expect, test } from 'bun:test'

import { type ColumnPinningState, type SortingState, useTable } from '@tanstack/react-table'
import { useState } from 'react'

import { BOARD_DATA_COLUMN_MIN_WIDTH, BoardDualTable } from './board-dual-table'
import { BoardTableDataRow } from './board-table-data-row'
import { ColumnHeaderPopover } from './column-header-popover'
import { DataColumnHeader } from './data-column-header'
import { pierreTableFeatures } from './table-features'

function BoardHarness({
  onActivate,
  onCommitColumnSize,
  scrollRef
}: {
  onActivate: (name: string) => void
  onCommitColumnSize?: (columnId: string, size: number) => void
  scrollRef: { current: HTMLDivElement }
}) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>({
    start: ['id_reclamation'],
    end: []
  })
  const [openCol, setOpenCol] = useState<string | null>(null)
  const table = useTable({
    features: pierreTableFeatures,
    data: [{ id: '1', id_reclamation: 'REC-1', metiers: 'Plomberie' }],
    columns: [
      {
        accessorKey: 'id_reclamation',
        enablePinning: true,
        header: ({ column, table: tbl }) => (
          <DataColumnHeader
            title="id_reclamation"
            popover={
              <ColumnHeaderPopover
                open={openCol === 'id_reclamation'}
                onOpenChange={(next) => setOpenCol(next ? 'id_reclamation' : null)}
                column={column}
                table={tbl}
                columnLabel="id_reclamation"
                badgeCount={0}
                enableFacets={false}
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
        ),
        size: 140
      },
      {
        accessorKey: 'metiers',
        enablePinning: true,
        header: () => <DataColumnHeader title="metiers" />,
        size: 140
      }
    ],
    defaultColumn: { minSize: BOARD_DATA_COLUMN_MIN_WIDTH },
    getRowId: (row) => row.id,
    onSortingChange: setSorting,
    onColumnPinningChange: setColumnPinning,
    state: { sorting, columnPinning }
  })
  const headerGroups = table.getHeaderGroups()

  return (
    <BoardDualTable
      headerGroups={headerGroups}
      leafHeaders={headerGroups[0]?.headers ?? []}
      rows={table.getRowModel().rows}
      scrollRef={scrollRef}
      emptyMessage="Vide"
      onCommitColumnSize={onCommitColumnSize}
      renderRow={(row, meta) => (
        <BoardTableDataRow
          key={row.id}
          row={row}
          index={meta.index}
          measureRef={meta.measureRef}
          selected={row.original.id_reclamation === 'REC-1'}
          onActivate={(entry) => onActivate(entry.id_reclamation)}
        />
      )}
    />
  )
}

describe('BoardDualTable', () => {
  test('affiche les noms BDD, épingle à gauche et ouvre le popover de colonne au clic', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const activated: string[] = []
    const prevClientHeight = Object.getOwnPropertyDescriptor(
      window.HTMLDivElement.prototype,
      'clientHeight'
    )
    const prevClientWidth = Object.getOwnPropertyDescriptor(
      window.HTMLDivElement.prototype,
      'clientWidth'
    )
    Object.defineProperty(window.HTMLDivElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 600
    })
    Object.defineProperty(window.HTMLDivElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 800
    })
    const scroller = document.createElement('div')
    const container = document.createElement('div')
    document.body.append(scroller, container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(
          <BoardHarness
            scrollRef={{ current: scroller }}
            onActivate={(name) => activated.push(name)}
          />
        )
      })

      const tables = [...container.querySelectorAll('table')]
      expect(tables).toHaveLength(2)
      for (const table of tables) {
        expect(table.classList.contains('min-w-full')).toBe(true)
        expect(table.style.width).toBe('280px')
        expect(table.querySelector('col[data-col-filler=""]')).not.toBeNull()
      }
      const bodyScroller = container.querySelector<HTMLElement>('[data-board-body=""]')
      expect(bodyScroller?.className).toContain('overflow-auto')

      const heads = [...container.querySelectorAll<HTMLElement>('[data-slot="table-head"]')]
      expect(heads[0]?.dataset['variant']).toBe('board')
      expect(heads[0]?.dataset['pinned']).toBe('start')
      expect(heads[0]?.dataset['pinEdge']).toBe('true')
      expect(heads[0]?.classList.contains('font-mono')).toBe(true)
      expect(heads[0]?.textContent).toContain('id_reclamation')
      expect(heads[1]?.dataset['pinned']).toBeUndefined()
      expect(heads[1]?.textContent).toContain('metiers')

      const trigger = container.querySelector<HTMLButtonElement>('[aria-label="id_reclamation"]')
      expect(trigger).not.toBeNull()
      await act(async () => {
        trigger?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      })
      const popover = document.querySelector('[data-slot="popover-content"]')
      expect(popover?.textContent).toContain('Trier croissant')
      expect(popover?.textContent).toContain('Détacher la colonne')
      expect(activated).toEqual([])

      const cells = [...container.querySelectorAll<HTMLElement>('[data-slot="table-cell"]')]
      expect(cells[0]?.dataset['mono']).toBe('true')
      expect(cells[0]?.className).toContain('data-[mono=true]:font-mono')
      expect(cells[1]?.dataset['mono']).toBeUndefined()

      const row = container.querySelector<HTMLTableRowElement>(
        '[data-slot="table-row"][tabindex="0"]'
      )
      expect(row?.getAttribute('aria-selected')).toBe('true')
      await act(async () => {
        row?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      expect(activated).toEqual(['REC-1'])
    } finally {
      await act(async () => root.unmount())
      container.remove()
      scroller.remove()
      if (prevClientHeight) {
        Object.defineProperty(window.HTMLDivElement.prototype, 'clientHeight', prevClientHeight)
      } else {
        delete (window.HTMLDivElement.prototype as unknown as Record<string, unknown>)[
          'clientHeight'
        ]
      }
      if (prevClientWidth) {
        Object.defineProperty(window.HTMLDivElement.prototype, 'clientWidth', prevClientWidth)
      } else {
        delete (window.HTMLDivElement.prototype as unknown as Record<string, unknown>)[
          'clientWidth'
        ]
      }
    }
  })

  test('redimensionne en DOM direct et committe une seule fois au pointerup', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const committed: Array<[string, number]> = []
    const scroller = document.createElement('div')
    Object.defineProperty(scroller, 'clientHeight', {
      configurable: true,
      value: 600
    })
    Object.defineProperty(scroller, 'clientWidth', {
      configurable: true,
      value: 800
    })
    const container = document.createElement('div')
    document.body.append(scroller, container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <BoardHarness
          scrollRef={{ current: scroller }}
          onActivate={() => {}}
          onCommitColumnSize={(id, size) => committed.push([id, size])}
        />
      )
    })

    const handle = container.querySelector<HTMLElement>('[aria-label="Redimensionner la colonne"]')
    expect(handle).not.toBeNull()
    await act(async () => {
      handle?.dispatchEvent(
        new window.PointerEvent('pointerdown', {
          button: 0,
          clientX: 140,
          bubbles: true
        })
      )
      window.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 185, bubbles: true }))
      window.dispatchEvent(new window.PointerEvent('pointerup', { clientX: 185, bubbles: true }))
    })
    expect(committed).toEqual([['id_reclamation', 185]])

    await act(async () => root.unmount())
    container.remove()
    scroller.remove()
  })
})
