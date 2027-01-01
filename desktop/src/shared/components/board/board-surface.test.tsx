import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { BoardCanvas, BoardSelectionDock } from './board-surface'

describe('BoardCanvas & BoardSelectionDock', () => {
  test('le canvas expose une seule barre haute avec onglets, compteurs et actions, sans barre inférieure', () => {
    const markup = renderToStaticMarkup(
      <BoardCanvas
        tabs={[
          { id: 'non_traitees', label: 'Non traitées', count: 40 },
          { id: 'clos', label: 'Closes', count: 12 }
        ]}
        activeTab="non_traitees"
        onTabChange={() => {}}
        actions={<span>Actualiser</span>}
      >
        {() => <p>Table</p>}
      </BoardCanvas>
    )

    expect(markup).toContain('h-10')
    expect(markup).toContain('Non traitées')
    expect(markup).toContain('40')
    expect(markup).toContain('Closes')
    expect(markup).toContain('Actualiser')
    expect(markup).toContain('Table')
    expect(markup).not.toContain('h-8 shrink-0 items-center justify-between')
  })

  test('le dock flottant de sélection affiche le compte et les raccourcis métier', () => {
    const markup = renderToStaticMarkup(
      <BoardSelectionDock
        count={4}
        noun="réclamation"
        phaseLabel="Panier"
        disabled={false}
        onClear={() => {}}
        onSelectAction={() => {}}
      />
    )

    expect(markup).toContain('data-board-selection-dock')
    expect(markup).toContain('4 réclamations sélectionnées')
    expect(markup).toContain('Panier')
    expect(markup).toContain('Tags')
    expect(markup).toContain('Demander pour chaque dossier')
  })
})
