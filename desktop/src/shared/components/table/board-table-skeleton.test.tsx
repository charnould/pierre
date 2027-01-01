import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { BoardTableSkeleton } from './board-table-skeleton'

describe('BoardTableSkeleton', () => {
  test('garde le même en-tête sticky et les primitives Table que BoardDualTable', () => {
    const markup = renderToStaticMarkup(
      <BoardTableSkeleton
        columnIds={['id_reclamation', 'nom_commune']}
        label="Chargement des réclamations"
      />
    )

    expect(markup).toContain('sticky top-0')
    expect(markup).toContain('data-variant="board"')
    expect(markup).toContain('data-slot="table-body"')
    expect(markup).toContain('Chargement des réclamations')
  })
})
