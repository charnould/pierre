import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import type { WorkflowRequest } from '@pierre/shared/chat'
import type { TimelineResponse } from '@pierre/shared/timeline'
import type { UnitRow } from '@pierre/shared/units'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { AboutView } from '@/features/about/about-view'
import { serverApi } from '@/shared/api'
import { TooltipProvider } from '@/shared/components/ui/tooltip'
import { invalidateInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'

const UNIT: UnitRow = {
  id_lot: 'LOT-1',
  id_bail: 'B-1',
  id_client: 'C-1',
  noms_titulaires: 'DUPONT Camille',
  telephones_titulaires: '+33612345678',
  adresse_voie: '12 rue de l’Église',
  nom_commune: 'Dijon',
  occupation: 'client'
}
const MARTIN: UnitRow = { id_lot: 'LOT-3', id_bail: 'B-3', noms_titulaires: 'MARTIN Paul' }
const OPEN = {
  echeances: [],
  communications: [],
  reclamations: [],
  commandes_travaux: [],
  taches: []
}
function timelineFor(target: { id_bail?: string; id_lot?: string }): TimelineResponse {
  const other = target.id_bail === 'B-2'
  return {
    a_la_date: '2027-01-01',
    cible: target.id_bail
      ? { type: 'bail', id: target.id_bail }
      : { type: 'lot', id: target.id_lot! },
    bail: {
      id_bail: target.id_bail ?? 'B-9',
      id_client: target.id_bail ? 'C-1' : 'C-9',
      id_lot_principal: other ? 'LOT-2' : 'LOT-1',
      statut: 'actif',
      finances: { solde_exigible_en_euros: 1680.5, evolution_mensuelle: [] }
    },
    lot: { id_lot: other ? 'LOT-2' : 'LOT-1', nom_commune: other ? 'Quetigny' : 'Dijon' },
    autres_baux: target.id_bail
      ? [
          {
            id_bail: other ? 'B-1' : 'B-2',
            id_lot_principal: other ? 'LOT-1' : 'LOT-2',
            statut: 'actif'
          }
        ]
      : [],
    en_cours: {
      ...OPEN,
      taches: [
        {
          module: 'impayes',
          ref: 'B-1',
          objet: 'Rappeler',
          assignes: [],
          cree_le: '2026-12-01',
          echeance_le: '2026-12-10',
          en_retard: true
        }
      ]
    },
    evenements: []
  }
}

let root: Root | undefined
let host: HTMLElement
let sent: WorkflowRequest[]
let released: string[]
let timelineCalls: string[]
let timelineFails = false
let closed = 0
const original = { getTimeline: serverApi.getTimeline, searchUnits: serverApi.searchUnits }
const originalWindowApi = window.api

beforeEach(async () => {
  sent = []
  released = []
  timelineCalls = []
  timelineFails = false
  closed = 0
  localStorage.clear()
  invalidateInspectorTimeline()
  serverApi.searchUnits = async ({ query }) => ({
    units: [query.startsWith('mart') ? MARTIN : UNIT],
    total: 1
  })
  serverApi.getTimeline = async (p) => {
    timelineCalls.push(p.id_bail ?? p.id_lot ?? '')
    return timelineFails ? null : timelineFor(p)
  }
  const listeners = new Map<string, (chunk: string) => void>()
  window.api = {
    ...originalWindowApi,
    onAiChunk: (id: string, cb: (chunk: string) => void) => {
      listeners.set(id, cb)
      return () => listeners.delete(id)
    },
    cancelStream: async () => {},
    releaseConversationVm: async (p: { conv_id: string }) => {
      released.push(p.conv_id)
      return true
    },
    generateAnswer: async (p: { requestId: string; body: WorkflowRequest }) => {
      sent.push(p.body)
      listeners.get(p.requestId)?.(
        `${JSON.stringify({ type: 'text_delta', contentIndex: 0, delta: `Réponse ${sent.length}` })}\n{"type":"stream_end"}\n`
      )
      return true
    }
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await settle(render)
})
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  Object.assign(serverApi, original)
  window.api = originalWindowApi
})

function render() {
  root!.render(
    <TooltipProvider>
      <AboutView url="https://pierre.test" unit={UNIT} onClose={() => (closed += 1)} />
    </TooltipProvider>
  )
}
async function settle(run: () => void = () => {}) {
  await act(async () => {
    run()
    await Bun.sleep(20)
  })
}
async function typeIn(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await settle(() => {
    field.focus()
    const proto = field instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  })
}
function button(text: string) {
  return [...document.querySelectorAll<HTMLElement>('button, [role="tab"]')].find((node) =>
    node.textContent?.includes(text)
  )!
}
async function choose(query: string) {
  await typeIn(host.querySelector('input')!, query)
  await settle(() => document.querySelector<HTMLElement>('[data-slot="combobox-item"]')!.click())
}

describe('AboutView', () => {
  it('opens the chosen dossier in three columns, without calling the AI', () => {
    expect(host.querySelector('h1')).toBeNull()
    expect(host.querySelector('input')!.value).toBe('DUPONT Camille')
    expect(host.textContent).toContain('DUPONT Camille')
    expect(host.textContent).toMatch(/1.680,50/)
    expect(host.textContent).toContain('Rappeler · 10/12/2026')
    expect(host.textContent).toContain('En retard')
    expect(host.querySelector('textarea')?.placeholder).toBe('Posez une question sur ce dossier')
    expect(host.textContent).toContain('Fais le point sur tous ses baux')
    expect(timelineCalls).toEqual(['B-1'])
    expect(sent).toEqual([])
  })

  it('keeps the thread while typing a new search, and sends history in the same conversation', async () => {
    await settle(() => button('Prépare mon rendez-vous').click())
    expect(host.textContent).toContain('Réponse 1')
    await typeIn(host.querySelector('input')!, 'mart')
    expect(host.textContent).toContain('Réponse 1')
    await typeIn(host.querySelector('textarea')!, 'Et la fuite ?')
    await settle(() =>
      host
        .querySelector('textarea')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    )
    expect(sent).toHaveLength(2)
    expect(sent[0]).toEqual({
      conversationId: sent[1]!.conversationId,
      skillId: 'about',
      payload: { id_bail: 'B-1' },
      message: 'Prépare mon rendez-vous',
      history: []
    })
    expect(sent[1]?.history).toEqual([
      { role: 'user', text: 'Prépare mon rendez-vous' },
      { role: 'assistant', text: 'Réponse 1' }
    ])
    expect(JSON.stringify(sent)).not.toContain('DUPONT')
    expect(document.querySelectorAll('[aria-label="Copier la réponse"]')).toHaveLength(2)
    expect(released).toEqual([])
  })

  it('closes with the cross only, and frees the session when it goes', async () => {
    await settle(() => button('Prépare mon rendez-vous').click())
    await typeIn(host.querySelector('input')!, '')
    expect(host.textContent).toContain('Réponse 1')
    expect(closed).toBe(0)
    await settle(() => host.querySelector<HTMLElement>('[aria-label="Fermer le dossier"]')!.click())
    expect(closed).toBe(1)
    await settle(() => root!.render(null))
    expect(released).toEqual([sent[0]!.conversationId])
  })

  it('opens another dossier from its own search, with an empty thread', async () => {
    await settle(() => button('Prépare mon rendez-vous').click())
    await choose('martin')
    expect(host.querySelector('input')!.value).toBe('MARTIN Paul')
    expect(host.textContent).not.toContain('Réponse 1')
    expect(released).toEqual([sent[0]!.conversationId])
    expect(timelineCalls).toEqual(['B-1', 'B-3'])
  })

  it('switching scope releases the session, empties the thread and hides another tenant', async () => {
    await settle(() => button('Prépare mon rendez-vous').click())
    await settle(() => button('Logement').click())
    expect(released).toEqual([sent[0]!.conversationId])
    expect(host.textContent).not.toContain('Réponse 1')
    expect(host.textContent).not.toContain('+33612345678')
    expect(host.textContent).toContain('12 rue de l’Église')
    await settle(() => button('Prépare mon rendez-vous').click())
    expect(sent[1]).toMatchObject({ payload: { id_lot: 'LOT-1' }, history: [] })
  })

  it('always reloads a chosen dossier and offers a retry on failure', async () => {
    await choose('dupont')
    expect(timelineCalls).toEqual(['B-1', 'B-1'])
    timelineFails = true
    await choose('dupont')
    expect(host.textContent).toContain('Ce dossier n’a pas pu être chargé.')
    timelineFails = false
    await settle(() => button('Réessayer').click())
    expect(host.textContent).toMatch(/1.680,50/)
  })
})
