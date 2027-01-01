import { afterEach, describe, expect, it } from 'bun:test'

import type { UnitRow, UnitSearchResult } from '@pierre/shared/units'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { UnitSearch } from './unit-search'

const CAMILLE: UnitRow = {
  id_lot: 'LOT-1',
  id_bail: 'B-1',
  noms_titulaires: 'DUPONT Camille\nDUPONT Paul',
  adresse_voie: '12 rue de l’Église',
  occupation: 'client'
}
const FORMER: UnitRow = { ...CAMILLE, id_bail: 'B-0', occupation: 'ex-client' }

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.replaceChildren()
})

function setup() {
  const queries: string[] = []
  const replies: Array<(result: UnitSearchResult | null) => void> = []
  const selected: Array<UnitRow | null> = []
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <UnitSearch
        id="u"
        name="dossier"
        label="Chercher"
        placeholder="Nom…"
        columns={['noms_titulaires', 'adresse_voie']}
        search={(query) => {
          queries.push(query)
          return new Promise((resolve) => replies.push(resolve))
        }}
        onSelect={(unit) => selected.push(unit)}
      />
    )
  )
  const input = host.querySelector('input')!
  async function type(value: string) {
    await act(async () => {
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      // Base UI n’ouvre la liste que pour une vraie frappe : `inputType` est obligatoire.
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      await Bun.sleep(0)
    })
  }
  async function reply(result: UnitSearchResult | null) {
    await act(async () => {
      replies.shift()!(result)
      await Bun.sleep(5)
    })
  }
  return { input, queries, selected, type, reply }
}

function items() {
  return [...document.querySelectorAll('[data-slot="combobox-item"]')]
}
function popupText() {
  return document.querySelector('[data-slot="combobox-content"]')?.textContent ?? ''
}

describe('UnitSearch', () => {
  it('waits for 3 characters, keeps one request in flight and always searches the last text', async () => {
    const t = setup()
    await t.type('du')
    expect(t.queries).toEqual([])
    await t.type('dup')
    await t.type('dupo')
    await t.type('dupont')
    expect(t.queries).toEqual(['dup'])
    await t.reply({ units: [], total: 128 })
    expect(t.queries).toEqual(['dup', 'dupont'])
    expect(popupText()).toContain('128 résultats')
    await t.reply({ units: [CAMILLE, FORMER], total: 2 })
    expect(items().map((item) => item.textContent)).toEqual([
      'DUPONT Camille, DUPONT Paul12 rue de l’Église',
      'DUPONT Camille, DUPONT PaulEx-client12 rue de l’Église'
    ])
    expect(t.queries).toHaveLength(2)
  })

  it('selects without searching again, then drops the choice when the text changes', async () => {
    const t = setup()
    await t.type('dupont')
    await t.reply({ units: [CAMILLE], total: 1 })
    await act(async () => {
      ;(items()[0] as HTMLElement).click()
      await Bun.sleep(5)
    })
    expect(t.selected).toEqual([CAMILLE])
    expect(t.input.value).toBe('DUPONT Camille, DUPONT Paul')
    expect(t.queries).toEqual(['dupont'])
    await t.type('DUPONT Cam')
    expect(t.selected).toEqual([CAMILLE, null])
    expect(t.queries).toEqual(['dupont', 'DUPONT Cam'])
  })

  it('reports empty and failed searches, and keeps free text on blur', async () => {
    const t = setup()
    await t.type('zzz')
    await t.reply({ units: [], total: 0 })
    expect(popupText()).toContain('Aucun résultat.')
    await t.type('yyy')
    await t.reply(null)
    expect(popupText()).toContain('La recherche a échoué')
    await act(async () => {
      t.input.blur()
      document.body.click()
      await Bun.sleep(20)
    })
    expect(t.input.value).toBe('yyy')
    expect(t.input.name).toBe('dossier')
  })

  it('clears the text with its cross, shown only when there is something to clear', async () => {
    const t = setup()
    function cross() {
      return document.querySelector<HTMLElement>('[aria-label="Effacer la recherche"]')
    }
    expect(cross()).toBeNull()
    await t.type('dupont')
    await act(async () => cross()!.click())
    expect(t.input.value).toBe('')
    expect(document.activeElement).toBe(t.input)
    expect(cross()).toBeNull()
  })

  it('ignores a late answer once the text is too short', async () => {
    const t = setup()
    await t.type('dupont')
    await t.type('du')
    await t.reply({ units: [CAMILLE], total: 1 })
    expect(items()).toHaveLength(0)
  })

  it('stops asking once a text without digits finds nothing, until it is shortened', async () => {
    const t = setup()
    await t.type('comment con')
    await t.reply({ units: [], total: 0 })
    await t.type('comment contester')
    await t.type('comment contester un loyer')
    expect(t.queries).toEqual(['comment con'])
    expect(popupText()).toContain('Aucun résultat.')
    await t.type('comm')
    expect(t.queries).toEqual(['comment con', 'comm'])
  })

  it('keeps asking when digits may complete a phone number', async () => {
    const t = setup()
    await t.type('0033')
    await t.reply({ units: [], total: 0 })
    await t.type('00336')
    expect(t.queries).toEqual(['0033', '00336'])
  })
})
