import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { AiStreamEvent } from '@pierre/shared/ai-stream-events'
import type { ChatBoot } from '@pierre/shared/chat'
import type { UnitRow, UnitSearchResult } from '@pierre/shared/units'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'
import { act, useLayoutEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { FloatingComposer } from '@/features/chat/floating-composer'
import { serverApi } from '@/shared/api'
import { MorseContext, type MorseState } from '@/shared/hooks/use-morse'
import { resetCustomization } from '@/shared/lib/instance-customization'

const CAMILLE: UnitRow = { id_lot: 'LOT-1', id_bail: 'B-1', noms_titulaires: 'DUPONT Camille' }
const MARC: UnitRow = { id_lot: 'LOT-2', id_bail: 'B-2', noms_titulaires: 'DUPONT Marc' }
const FOUND: UnitSearchResult = { units: [CAMILLE, MARC], total: 2 }
const NOTHING: UnitSearchResult = { units: [], total: 0 }
const QUESTION: AiStreamEvent = {
  type: 'extension_ui_request',
  method: 'input',
  requestId: 'request-1',
  toolCallId: 'tool-1',
  responseSecret: 'secret',
  questions: [{ question: 'Quel étage ?', choices: ['Premier', 'Second', 'Troisième'] }]
}

const originalSearch = serverApi.searchUnits
const originalApi = window.api
let root: Root
let field: HTMLTextAreaElement
let bar: HTMLElement
let queries: string[]
let replies: Array<(result: UnitSearchResult | null) => void>
let sent: string[]
let opened: UnitRow[]
let booted: Array<string | undefined>
let released: string[]
let isBootDown: boolean
let stream: { emit: (event: AiStreamEvent) => void; finish: (ok: boolean) => void }
let view: { isOpen: boolean; hasUnread: boolean; setIsOpen: (isOpen: boolean) => void }

function Screen(p: { isHome: boolean; canSearch: boolean; dictating?: HTMLTextAreaElement }) {
  const [isOpen, setIsOpen] = useState(false)
  const [hasUnread, setHasUnread] = useState(false)
  useLayoutEffect(() => {
    view = { isOpen, hasUnread, setIsOpen }
  }, [isOpen, hasUnread])
  const morse: MorseState = {
    enabled: true,
    phase: p.dictating ? 'recording' : 'idle',
    target: p.dictating ?? null,
    subscribeLevel: () => () => {},
    getLevel: () => 0,
    toggle: () => {},
    cancel: () => {}
  }
  return (
    <MorseContext value={morse}>
      <button type="button" data-outside="" />
      <button type="button" data-composer-trigger="" />
      <FloatingComposer
        url="https://pierre.test"
        agentName="Pierre"
        accessSignature="0"
        canSearch={p.canSearch}
        isHome={p.isHome}
        isOpen={isOpen}
        hasUnread={hasUnread}
        onOpenChange={setIsOpen}
        onUnreadChange={setHasUnread}
        onOpenDossier={(unit) => opened.push(unit)}
      />
    </MorseContext>
  )
}
async function render(props: Partial<Parameters<typeof Screen>[0]> = {}) {
  await act(async () => {
    root.render(<Screen isHome canSearch {...props} />)
    await Bun.sleep(0)
  })
  field = document.querySelector('textarea')!
  bar = document.querySelector('[data-floating-composer]')!
}

beforeEach(async () => {
  queries = []
  replies = []
  sent = []
  opened = []
  booted = []
  released = []
  isBootDown = false
  let onChunk: (chunk: string) => void
  window.api = {
    getChatBoot: async ({ config }: { config?: string }): Promise<ChatBoot | null> => {
      booted.push(config)
      if (isBootDown) throw new Error('boot down')
      return {
        convId: `conv-${booted.length}`,
        configId: config ?? 'default',
        greetings: [],
        disclaimer: null,
        examples: [],
        displayableConfigs: [
          { id: 'default', display: 'Général', isActive: true },
          { id: 'astreinte', display: 'Astreinte', isActive: false }
        ],
        trace: 'none',
        attachments: true
      }
    },
    onAiChunk: (_id: string, listener: (chunk: string) => void) => {
      onChunk = listener
      return () => {}
    },
    startStream: ({ message }: { message: string }) => {
      sent.push(message)
      return new Promise<boolean>((resolve) => {
        stream = {
          emit: (event) => onChunk(`${JSON.stringify(event)}\n`),
          finish: resolve
        }
      })
    },
    cancelStream: async () => stream.finish(false),
    releaseConversationVm: async (body: { conv_id: string }) => void released.push(body.conv_id)
  } as unknown as typeof window.api
  serverApi.searchUnits = ({ query }) => {
    queries.push(query)
    return new Promise((resolve) => replies.push(resolve))
  }
  loadCustomizationFixture()
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await render()
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  serverApi.searchUnits = originalSearch
  window.api = originalApi
  resetCustomization()
})

async function type(value: string) {
  await act(async () => {
    field.focus()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    await Bun.sleep(0)
  })
}
async function reply(result: UnitSearchResult | null) {
  await act(async () => {
    replies.shift()!(result)
    await Bun.sleep(5)
  })
}
/** Rend false si la barre a empêché l’effet normal de la touche. */
async function press(key: string, init: KeyboardEventInit = {}, target: Element = field) {
  let allowed = true
  await act(async () => {
    allowed = target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
    await Bun.sleep(5)
  })
  return allowed
}
async function click(target: string | Element | undefined) {
  await act(async () => {
    const element = typeof target === 'string' ? document.querySelector(target) : target
    element!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    ;(element as HTMLElement).click()
    await Bun.sleep(5)
  })
}
async function streamed(run: () => void) {
  await act(async () => {
    run()
    await Bun.sleep(30)
  })
}
/** Pose une question et reçoit la réponse : la barre est alors dépliée. */
async function ask(text = 'ok') {
  await type(text)
  await press('Enter')
  if (replies.length) await reply(NOTHING)
  await streamed(() => {
    stream.emit({ type: 'text_delta', contentIndex: 0, delta: 'Voici la réponse.' })
    stream.finish(true)
  })
}
function listed() {
  return [...document.querySelectorAll('[data-slot="combobox-item"]')].map(
    (item) => item.textContent
  )
}
function button(name: string) {
  return [...bar.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent) === name
  )
}
function isUnfolded() {
  return bar.hasAttribute('data-unfolded')
}

describe('FloatingComposer: where it shows', () => {
  test('is always on Home, and only on demand elsewhere', async () => {
    expect([bar.hidden, bar.hasAttribute('data-home')]).toEqual([false, true])
    await press('Escape')
    expect(bar.hidden).toBe(false)
    await render({ isHome: false })
    expect([bar.hidden, bar.inert, bar.hasAttribute('data-home')]).toEqual([true, true, false])
    await act(async () => view.setIsOpen(true))
    expect([bar.hidden, bar.inert]).toEqual([false, false])
    expect(document.activeElement).toBe(field)
  })

  test('closes on a click outside, folded, but not from its button nor its own menu', async () => {
    await render({ isHome: false })
    await act(async () => view.setIsOpen(true))
    await click('[data-composer-trigger]')
    await click(button('Profil de Pierre'))
    await click('[role="menuitemradio"]')
    expect(view.isOpen).toBe(true)
    await click('[data-outside]')
    expect(view.isOpen).toBe(false)
  })

  test('stays open on a click outside once unfolded', async () => {
    await render({ isHome: false })
    await act(async () => view.setIsOpen(true))
    await ask()
    await click('[data-outside]')
    expect([view.isOpen, isUnfolded()]).toEqual([true, true])
  })
})

describe('FloatingComposer: folded', () => {
  test('sends a text too short to be searched, and unfolds', async () => {
    await type('ok')
    expect(await press('Enter')).toBe(false)
    expect([sent, queries, field.value]).toEqual([['ok'], [], ''])
    expect([view.isOpen, isUnfolded()]).toEqual([true, true])
  })

  test('lists the dossiers and opens the highlighted one with Enter', async () => {
    await type('dupont')
    expect(field.getAttribute('aria-expanded')).toBe('false')
    await reply(FOUND)
    expect(field.getAttribute('aria-expanded')).toBe('true')
    expect(listed()).toEqual([
      'DUPONT CamilleB-1 · LOT-1Entrée',
      'DUPONT MarcB-2 · LOT-2Entrée',
      'Demander à Pierre : « dupont »Entrée'
    ])
    expect(await press('Enter')).toBe(false)
    expect([opened, sent]).toEqual([[CAMILLE], []])
    expect([view.isOpen, field.value]).toEqual([false, ''])
  })

  test('opens another dossier with the arrows, or with a click', async () => {
    await type('dupont')
    await reply(FOUND)
    await press('ArrowDown')
    await press('Enter')
    await type('dupont')
    await reply(FOUND)
    await click('[data-slot="combobox-item"]')
    expect(opened).toEqual([MARC, CAMILLE])
  })

  test('asks the assistant from the last row, or with the button', async () => {
    await type('dupont')
    await reply(FOUND)
    await press('ArrowDown')
    await press('ArrowDown')
    await press('Enter')
    expect([sent, opened]).toEqual([['dupont'], []])
    await streamed(() => stream.finish(true))
    await click(button('Replier'))
    await type('dupont')
    await reply(FOUND)
    await click(button('Envoyer'))
    expect([sent, opened]).toEqual([['dupont', 'dupont'], []])
  })

  test('Escape closes the rows, then clears the text; Enter opens the rows again', async () => {
    await type('dupont')
    await reply(FOUND)
    await press('Escape')
    expect([listed(), field.value]).toEqual([[], 'dupont'])
    await press('Enter')
    expect([sent, opened]).toEqual([[], []])
    expect(listed()).toHaveLength(3)
    await press('Escape')
    await press('Escape')
    expect(field.value).toBe('')
  })

  test('leaves Escape to the drawer over Home once it has nothing to close', async () => {
    let reached = 0
    function count() {
      reached += 1
    }
    window.addEventListener('keydown', count)
    await act(async () => view.setIsOpen(true))
    await press('Escape')
    expect([reached, view.isOpen]).toEqual([0, false])
    await press('Escape')
    window.removeEventListener('keydown', count)
    expect(reached).toBe(1)
  })

  test('Escape elsewhere closes the bar, keeps the text, and never reaches the screen', async () => {
    await render({ isHome: false })
    await act(async () => view.setIsOpen(true))
    await type('comment')
    await reply(NOTHING)
    let reached = 0
    function count() {
      reached += 1
    }
    window.addEventListener('keydown', count)
    await press('Escape')
    window.removeEventListener('keydown', count)
    expect([reached, view.isOpen, field.value]).toEqual([0, false, 'comment'])
  })

  test('does nothing on Enter beyond the limit, except say so', async () => {
    await type('dijon')
    await reply({ units: [], total: 42 })
    expect(bar.textContent).toContain('42 résultats. Continuez à saisir.')
    expect(await press('Enter')).toBe(false)
    expect([sent, opened]).toEqual([[], []])
    expect(bar.textContent).toContain('42 résultats')
  })

  test.each([NOTHING, null])('sends a question whose search gave %j', async (result) => {
    await type('comment')
    await reply(result)
    expect([listed(), bar.textContent?.includes('résultat')]).toEqual([[], false])
    await press('Enter')
    expect(sent).toEqual(['comment'])
  })

  test('waits for a pending answer, then sends once even if Enter is pressed twice', async () => {
    await type('comment')
    await press('Enter')
    await press('Enter')
    expect(sent).toEqual([])
    await reply(NOTHING)
    expect(sent).toEqual(['comment'])
  })

  test('waits for a pending answer, then shows the dossiers instead of sending the name', async () => {
    await type('dup')
    await reply(FOUND)
    await type('dupont marc')
    await press('Enter')
    expect([sent, opened]).toEqual([[], []])
    await reply({ units: [MARC], total: 1 })
    expect([sent, opened]).toEqual([[], []])
    await press('Enter')
    expect(opened).toEqual([MARC])
  })

  test('forgets a pending Enter when the text changes', async () => {
    await type('comment')
    await press('Enter')
    await type('commenter')
    await reply(NOTHING)
    expect(sent).toEqual([])
  })

  test('leaves new lines, cursor keys and compositions to the text', async () => {
    await type('comment\nfaire')
    await reply(NOTHING)
    expect(await press('Enter', { shiftKey: true })).toBe(true)
    for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End']) expect(await press(key)).toBe(true)
    await press('Enter', { isComposing: true })
    expect([field.value, sent]).toEqual(['comment\nfaire', []])
  })

  test('never searches without the module', async () => {
    await render({ canSearch: false })
    expect(field.placeholder).toBe('Comment puis-je vous aider ?')
    await type('dupont')
    await press('Enter')
    expect([queries, sent]).toEqual([[], ['dupont']])
  })

  test('only searches without an assistant', async () => {
    await act(async () => loadCustomizationFixture({ chatbot: false }))
    expect(field.placeholder).toBe('Un nom, une adresse…')
    expect([button('Envoyer'), button('Profil de Pierre')]).toEqual([undefined, undefined])
    await type('dupont')
    await reply(FOUND)
    expect(listed()).toHaveLength(2)
    await press('Enter')
    expect(opened).toEqual([CAMILLE])
  })
})

describe('FloatingComposer: conversation', () => {
  test('shows the thread, then folds and comes back to it', async () => {
    await ask('Qui est de garde ?')
    await streamed(() => {})
    expect(bar.textContent).toContain('Qui est de garde ?')
    expect(bar.textContent).toContain('Voici la réponse.')
    expect(field.placeholder).toBe('Répondre…')
    const thread = bar.querySelector('[data-slot="message-scroller"]')
    await press('Escape')
    expect([view.isOpen, isUnfolded(), bar.hidden]).toEqual([false, false, false])
    expect(button('Profil de Pierre')).toBeUndefined()
    await click(button('Reprendre la discussion'))
    expect(isUnfolded()).toBe(true)
    expect(bar.querySelector('[data-slot="message-scroller"]')).toBe(thread)
    expect(released).toEqual([])
  })

  test('gives its controls back to a dictation started over a folded thread', async () => {
    await ask()
    await press('Escape')
    expect([button('MORSE'), button('Joindre un fichier')]).toEqual([undefined, undefined])
    await render({ dictating: field })
    expect(button('Reprendre la discussion')).toBeUndefined()
    expect(button('Arrêter MORSE')).toBeDefined()
  })

  test('hides elsewhere when folded', async () => {
    await render({ isHome: false })
    await act(async () => view.setIsOpen(true))
    await ask()
    await click(button('Replier'))
    expect([view.isOpen, bar.hidden]).toEqual([false, true])
  })

  test('Enter answers even when a dossier matches, unless the arrows chose one', async () => {
    await ask()
    await type('dupont')
    await reply(FOUND)
    expect(listed()).toHaveLength(2)
    await press('Enter')
    expect([sent, opened]).toEqual([['ok', 'dupont'], []])
    await streamed(() => stream.finish(true))
    await type('dupont')
    await reply(FOUND)
    await press('ArrowDown')
    await press('Enter')
    expect([sent.length, opened]).toEqual([2, [CAMILLE]])
  })

  test('keeps the next text while an answer is running, and stops it', async () => {
    await type('ok')
    await press('Enter')
    await type('no')
    await press('Enter')
    expect([sent, field.value]).toEqual([['ok'], 'no'])
    await click(button('Arrêter'))
    expect(button('Envoyer')).toBeDefined()
    expect(view.hasUnread).toBe(false)
  })

  test('points out an answer received while closed', async () => {
    await type('ok')
    await press('Enter')
    await press('Escape')
    expect(button('Réponse en cours')).toBeDefined()
    expect(view.hasUnread).toBe(false)
    await streamed(() => stream.finish(true))
    expect(view.hasUnread).toBe(true)
    await click(button('Lire la réponse'))
    expect(isUnfolded()).toBe(true)
  })

  test('points out a questionnaire, and shows it once unfolded', async () => {
    await type('ok')
    await press('Enter')
    await press('Escape')
    await streamed(() => stream.emit(QUESTION))
    expect(view.hasUnread).toBe(true)
    expect(bar.textContent).not.toContain('Quel étage ?')
    await click(button('Lire la réponse'))
    expect(bar.textContent).toContain('Quel étage ?')
  })

  test('enlarges and reduces', async () => {
    await ask()
    await click(button('Agrandir'))
    expect(bar.hasAttribute('data-enlarged')).toBe(true)
    await click(button('Réduire'))
    expect(bar.hasAttribute('data-enlarged')).toBe(false)
  })

  test('starts over with a new discussion and keeps the text being typed', async () => {
    await ask()
    await type('no')
    await click(button('Nouvelle discussion'))
    expect([isUnfolded(), field.value]).toEqual([false, 'no'])
    expect([booted, released]).toEqual([[undefined, 'default'], ['conv-1']])
  })

  test('changes profile with a new discussion', async () => {
    await click(button('Profil de Pierre'))
    await click([...document.querySelectorAll('[role="menuitemradio"]')][1])
    expect([booted, released]).toEqual([[undefined, 'astreinte'], ['conv-1']])
    expect(button('Profil de Pierre')?.textContent).toBe('Astreinte')
    expect(document.querySelector('[role="menu"][data-open]')).toBeNull()
  })

  test('touches nothing when the new discussion cannot open', async () => {
    await ask()
    isBootDown = true
    await click(button('Nouvelle discussion'))
    expect([isUnfolded(), released]).toEqual([true, []])
    await type('no')
    await press('Enter')
    expect(sent).toEqual(['ok', 'no'])
  })

  test('asks for its session once, whatever the screen, and releases its VM at the end', async () => {
    for (const isHome of [false, true, false, true]) await render({ isHome })
    expect(booted).toEqual([undefined])
    await act(async () => root.render(null))
    expect(released).toEqual(['conv-1'])
  })

  test('offers to retry when the assistant does not answer', async () => {
    await act(async () => root.render(null))
    isBootDown = true
    await render()
    expect(bar.textContent).toContain('L’assistant est indisponible.')
    await type('ok')
    await press('Enter')
    expect([sent, field.value]).toEqual([[], 'ok'])
    isBootDown = false
    await click(button('Réessayer'))
    expect(bar.textContent).not.toContain('indisponible')
    await press('Enter')
    expect(sent).toEqual(['ok'])
  })

  test('sends the chosen files with the text', async () => {
    const input = bar.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'bail.pdf', { type: 'application/pdf' })]
    })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(bar.querySelector('[title="bail.pdf"]')).not.toBeNull()
    await click(button('Envoyer'))
    expect(sent).toEqual([''])
    expect(button('Retirer bail.pdf')).toBeUndefined()
  })
})

describe('FloatingComposer: position', () => {
  function offset() {
    return [bar.style.getPropertyValue('--composer-x'), bar.style.getPropertyValue('--composer-y')]
  }
  /** Le navigateur de test ne met rien en page : la barre affichée suit ce qui vient d’être écrit. */
  function layOut() {
    bar.getBoundingClientRect = () => {
      const [x = 0, y = 0] = offset().map((value) => Number.parseFloat(value) || 0)
      return new DOMRect(window.innerWidth / 2 - 336 + x, window.innerHeight - 64 + y, 672, 64)
    }
    bar.setPointerCapture = () => {}
  }
  async function drag(from: Element, dx: number, dy: number) {
    await act(async () => {
      const at = { bubbles: true, pointerId: 1, button: 0 }
      from.dispatchEvent(new PointerEvent('pointerdown', { ...at, clientX: 100, clientY: 100 }))
      window.dispatchEvent(
        new PointerEvent('pointermove', { ...at, clientX: 100 + dx, clientY: 100 + dy })
      )
      window.dispatchEvent(
        new PointerEvent('pointerup', { ...at, clientX: 100 + dx, clientY: 100 + dy })
      )
    })
  }

  test('drags from the icon, and comes back when dropped near its place', async () => {
    layOut()
    const icon = bar.querySelector('img')!
    await drag(icon, 2, 2)
    expect([offset(), document.activeElement === field]).toEqual([['', ''], true])
    await drag(icon, 120, -80)
    expect(offset()).toEqual(['120px', '-80px'])
    await drag(icon, -100, 70)
    expect([offset(), bar.hasAttribute('data-returning')]).toEqual([['0px', '0px'], true])
  })

  test('drags from the empty field, but leaves a text to its selection', async () => {
    layOut()
    await drag(field, 60, 0)
    expect(offset()).toEqual(['60px', '0px'])
    await type('ok')
    await drag(field, 60, 0)
    expect(offset()).toEqual(['60px', '0px'])
  })

  test('moves with the arrows and resets with a double click', async () => {
    layOut()
    const handle = bar.querySelector('[aria-label="Déplacer la barre avec les flèches"]')!
    await press('ArrowRight', {}, handle)
    await press('ArrowUp', {}, handle)
    expect(offset()).toEqual(['16px', '-16px'])
    await act(async () => handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(offset()).toEqual(['0px', '0px'])
    const icon = bar.querySelector('img')!
    await drag(icon, 120, -80)
    await act(async () => icon.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(offset()).toEqual(['0px', '0px'])
  })

  test('does not move once enlarged', async () => {
    await ask()
    layOut()
    await click(button('Agrandir'))
    await drag(bar.querySelector('img')!, 120, -80)
    expect(offset()).toEqual(['', ''])
  })
})
