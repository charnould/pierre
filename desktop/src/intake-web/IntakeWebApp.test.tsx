import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { IntakeConfig, IntakePublicBoot } from '@pierre/shared/intakes'
import { JSDOM } from 'jsdom'

let installedDom = false
const originalGlobals = new Map<string, unknown>()
let originalFormData: typeof globalThis.FormData | undefined

beforeAll(() => {
  originalFormData = globalThis.FormData
  if (typeof globalThis.document !== 'undefined') {
    const winFormData = (window as unknown as { FormData?: typeof globalThis.FormData }).FormData
    if (winFormData) globalThis.FormData = winFormData
    return
  }

  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>')
  const globals = globalThis as Record<string, unknown>
  for (const key of [
    'document',
    'window',
    'HTMLElement',
    'HTMLInputElement',
    'Element',
    'Node',
    'Event',
    'InputEvent',
    'MouseEvent',
    'MutationObserver',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'navigator'
  ]) {
    originalGlobals.set(key, globals[key])
  }

  globalThis.document = dom.window.document
  globalThis.window = dom.window as unknown as Window & typeof globalThis
  globalThis.HTMLElement = dom.window.HTMLElement
  globalThis.HTMLInputElement = dom.window.HTMLInputElement
  globalThis.Element = dom.window.Element
  globalThis.Node = dom.window.Node
  globalThis.Event = dom.window.Event
  globalThis.InputEvent = dom.window.InputEvent
  globalThis.MouseEvent = dom.window.MouseEvent
  globalThis.MutationObserver = dom.window.MutationObserver
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window)
  globalThis.requestAnimationFrame = (callback) => window.setTimeout(callback, 0)
  globalThis.cancelAnimationFrame = (id) => window.clearTimeout(id)
  globalThis.navigator = dom.window.navigator
  globalThis.FormData = dom.window.FormData as unknown as typeof globalThis.FormData
  installedDom = true
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  if (originalFormData !== undefined) {
    globalThis.FormData = originalFormData
  }
  if (!installedDom) return
  const globals = globalThis as Record<string, unknown>
  for (const [key, value] of originalGlobals) {
    if (value === undefined) delete globals[key]
    else globals[key] = value
  }
})

const sampleForm: IntakeConfig['form'] = {
  title: 'Affaires urgentes reçues durant la migration Aravis',
  description: 'Liste des affaires urgentes collectées par les équipes durant la migration Aravis',
  notice: 'Mentions légales de la collecte.',
  fields: [
    { type: 'section', label: 'Signalement' },
    {
      type: 'short_text',
      label: 'Nom',
      description: 'Nom de la personne.',
      required: true
    }
  ]
}

const unlockedBoot: Extract<IntakePublicBoot, { locked: false }> = {
  title: sampleForm.title,
  logoUrl: '/repondre/token/logo?v=abc123def456',
  actionUrl: '/repondre/token',
  unlockUrl: '/repondre/token/unlock',
  locked: false,
  form: sampleForm,
  speechUrl: null,
  initialSubmissionId: 'submission-1'
}

const lockedBoot: Extract<IntakePublicBoot, { locked: true }> = {
  title: sampleForm.title,
  logoUrl: '/repondre/token/logo?v=abc123def456',
  actionUrl: '/repondre/token',
  unlockUrl: '/repondre/token/unlock',
  locked: true
}

const flush = async () => {
  const { act } = await import('react')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const setInputValue = async (input: HTMLInputElement, value: string) => {
  const { act } = await import('react')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })
    )
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

describe('IntakeWebApp', () => {
  test('renders max-w-lg unlocked form with logo, serif description, no password field at rest, and 12px notice', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(<IntakeWebApp boot={unlockedBoot} />)
    })

    const main = host.querySelector('main')
    const mainClasses = main?.className.split(/\s+/) ?? []
    expect(mainClasses).toContain('max-w-lg')
    expect(mainClasses).not.toContain('max-w-md')
    expect(mainClasses).not.toContain('max-w-document')

    const heading = host.querySelector('h1')
    expect(heading?.textContent).toBe(sampleForm.title)
    expect(heading?.className.split(/\s+/)).toContain('sr-only')

    const logo = host.querySelector<HTMLImageElement>('img')
    expect(logo?.getAttribute('src')).toBe(unlockedBoot.logoUrl)
    expect(logo?.className.split(/\s+/)).toContain('h-16')

    const headerDescription = host.querySelector('header p')
    expect(headerDescription?.textContent).toBe(sampleForm.description)
    expect(headerDescription?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['font-serif', 'text-base', 'leading-6', 'text-foreground'])
    )

    const text = host.textContent ?? ''
    expect(text).not.toContain('PIERRE')
    expect(text).not.toContain('Mot de passe')
    expect(text).toContain('Signalement')
    expect(host.querySelector('[data-field-key="_password"]')).toBeNull()

    const form = host.querySelector('form')
    const cards = [...(form?.querySelectorAll('[data-slot="card"]') ?? [])]
    expect(cards).toHaveLength(1)
    const card = cards[0]

    const submit = host.querySelector('button[type="submit"]')
    const descriptions = [...host.querySelectorAll('[data-slot="field-description"]')]
    const notice = descriptions.find((el) => el.textContent === sampleForm.notice)
    const help = descriptions.find((el) => el.textContent === 'Nom de la personne.')
    expect(submit).toBeTruthy()
    expect(notice).toBeTruthy()
    expect(card?.contains(notice ?? null)).toBe(true)
    expect(card?.contains(submit ?? null)).toBe(false)
    expect(notice?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['font-serif', '[font-size:12px]', 'leading-4'])
    )
    expect(help?.className.split(/\s+/)).toContain('[font-size:14px]')

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })

  test('renders locked password gate with logo only, then unlocks inline without reload', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const originalFetch = globalThis.fetch
    let unlockPayload = ''
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      unlockPayload = typeof init?.body === 'string' ? init.body : ''
      return new Response(
        JSON.stringify({
          data: {
            form: sampleForm,
            speechUrl: null,
            initialSubmissionId: 'submission-unlocked'
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }) as unknown as typeof fetch

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<IntakeWebApp boot={lockedBoot} />)
      })

      // Logo shown, no description, no form fields, password card + Accéder button
      expect(host.querySelector('img')?.getAttribute('src')).toBe(lockedBoot.logoUrl)
      expect(host.textContent).not.toContain(sampleForm.description ?? '')
      expect(host.textContent).not.toContain('Signalement')
      expect(host.textContent).toContain('Mot de passe')
      expect(host.querySelector('button[type="submit"]')?.textContent).toBe('Accéder')

      const pwInput = host.querySelector<HTMLInputElement>('input[name="_password"]')
      expect(pwInput).not.toBeNull()
      await setInputValue(pwInput!, 'secret-2026')

      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()

      expect(unlockPayload).toBe(JSON.stringify({ password: 'secret-2026' }))
      // Unlocked now: description + fields visible, password field gone
      expect(host.textContent).toContain(sampleForm.description ?? '')
      expect(host.textContent).toContain('Signalement')
      expect(host.querySelector('[data-field-key="_password"]')).toBeNull()
    } finally {
      globalThis.fetch = originalFetch
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('re-authenticates inline on 401 without losing filled values, then returns via button or 5s countdown', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const originalFetch = globalThis.fetch
    const originalScrollTo = window.scrollTo
    const originalScrollIntoView = Element.prototype.scrollIntoView
    window.scrollTo = () => {}
    Element.prototype.scrollIntoView = () => {}

    const submittedIds: string[] = []
    let attempt = 0
    let resolveSecondSubmit: (() => void) | null = null
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      attempt += 1
      const fd = init?.body as FormData
      const id = String(fd.get('_id') ?? '')
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'session_expired',
              message: 'Votre session a expiré. Saisissez le mot de passe pour envoyer.'
            }
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
      }
      submittedIds.push(id)
      expect(fd.get('nom')).toBe('Alice Martin')
      expect(fd.get('_password')).toBe('secret-2026')
      await new Promise<void>((resolve) => {
        resolveSecondSubmit = resolve
      })
      return new Response(JSON.stringify({ data: { id } }), {
        status: 201,
        headers: { 'content-type': 'application/json' }
      })
    }) as unknown as typeof fetch

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<IntakeWebApp boot={unlockedBoot} />)
      })

      const nameInput = host.querySelector<HTMLInputElement>('input[name="nom"]')!
      await setInputValue(nameInput, 'Alice Martin')

      // First submit -> 401 session_expired
      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()

      // Password field appears inline inside a canonical data-invalid alert card, is focused, and typed value is preserved
      expect(host.querySelector<HTMLInputElement>('input[name="nom"]')?.value).toBe('Alice Martin')
      const reauthPw = host.querySelector<HTMLInputElement>('input[name="_password"]')
      expect(reauthPw).not.toBeNull()
      expect(document.activeElement === reauthPw).toBe(true)
      expect(host.querySelector('[data-slot="card"][data-invalid] [role="alert"]')).not.toBeNull()
      expect(host.textContent).toContain('Votre session a expiré')

      await setInputValue(reauthPw!, 'secret-2026')
      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })

      // While submitting, Envoyer shows Spinner + aria-busy while Déverrouiller is disabled without loading state
      const submitBtn = host.querySelector<HTMLButtonElement>('button[type="submit"]')!
      const unlockBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
        btn.textContent?.includes('Déverrouiller')
      )!
      expect(submitBtn.disabled).toBe(true)
      expect(submitBtn.getAttribute('aria-busy')).toBe('true')
      expect(submitBtn.querySelector('[data-slot="spinner"]')).not.toBeNull()
      expect(unlockBtn.disabled).toBe(true)
      expect(unlockBtn.getAttribute('aria-busy')).toBe('false')
      expect(unlockBtn.querySelector('[data-slot="spinner"]')).toBeNull()

      await act(async () => {
        resolveSecondSubmit?.()
      })
      await flush()

      // Confirmation screen keeps logo, scopes aria-live="polite" to CardHeader (outside ticking countdown), shows reference, Retour button & 5 s countdown
      expect(host.querySelector('img')?.getAttribute('src')).toBe(unlockedBoot.logoUrl)
      const liveHeader = host.querySelector('[data-slot="card-header"][aria-live="polite"]')
      expect(liveHeader).not.toBeNull()
      expect(liveHeader?.textContent).not.toContain('Retour automatique')
      expect(host.querySelector('[data-slot="card"][aria-live]')).toBeNull()
      expect(host.querySelector('[data-slot="card-title"]')?.textContent).toBe(
        'Réponse enregistrée'
      )
      expect(host.textContent).toContain('submission-1')
      expect(host.textContent).toContain('Retour automatique dans 5 s')
      const backButton = [...host.querySelectorAll('button')].find(
        (btn) => btn.textContent === 'Retour'
      )
      expect(backButton).toBeTruthy()

      // Clicking Retour resets to an empty unlocked form with a fresh submissionId
      await act(async () => {
        backButton?.click()
      })
      await flush()

      expect(host.textContent).not.toContain('Réponse enregistrée')
      expect(host.querySelector<HTMLInputElement>('input[name="nom"]')?.value).toBe('')
      expect(host.querySelector('[data-field-key="_password"]')).toBeNull()
      expect(submittedIds).toEqual(['submission-1'])
    } finally {
      globalThis.fetch = originalFetch
      window.scrollTo = originalScrollTo
      Element.prototype.scrollIntoView = originalScrollIntoView
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('allows inline session unlock via Déverrouiller without submitting or losing form values', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const originalFetch = globalThis.fetch
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = () => {}

    const calls: Array<{ url: string; body: unknown }> = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body })
      if (url === unlockedBoot.actionUrl) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'session_expired',
              message: 'Votre session a expiré. Saisissez le mot de passe pour envoyer.'
            }
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(
        JSON.stringify({
          data: {
            form: sampleForm,
            speechUrl: null,
            initialSubmissionId: 'submission-2'
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }) as unknown as typeof fetch

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<IntakeWebApp boot={unlockedBoot} />)
      })

      const nameInput = host.querySelector<HTMLInputElement>('input[name="nom"]')!
      await setInputValue(nameInput, 'Alice Martin')

      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()

      const reauthPw = host.querySelector<HTMLInputElement>('input[name="_password"]')!
      await setInputValue(reauthPw, 'secret-2026')

      // Pressing Enter inside the inline re-auth password input unlocks instead of submitting the form
      await act(async () => {
        reauthPw.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        )
      })
      await flush()

      expect(calls).toHaveLength(2)
      expect(calls[1]).toEqual({
        url: unlockedBoot.unlockUrl,
        body: JSON.stringify({ password: 'secret-2026' })
      })
      expect(host.querySelector('[data-field-key="_password"]')).toBeNull()
      expect(host.querySelector<HTMLInputElement>('input[name="nom"]')?.value).toBe('Alice Martin')
    } finally {
      globalThis.fetch = originalFetch
      Element.prototype.scrollIntoView = originalScrollIntoView
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('auto-returns from confirmation after 5s countdown with a fresh submissionId', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const originalFetch = globalThis.fetch
    const originalScrollTo = window.scrollTo
    const originalSetInterval = window.setInterval
    const originalClearInterval = window.clearInterval
    window.scrollTo = () => {}

    const ticks: Array<() => void> = []
    window.setInterval = ((fn: TimerHandler) => {
      if (typeof fn === 'function') ticks.push(() => (fn as () => void)())
      return ticks.length
    }) as unknown as typeof window.setInterval
    window.clearInterval = (() => {}) as unknown as typeof window.clearInterval

    const seenIds: string[] = []
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      const fd = init?.body as FormData | undefined
      const id = String(fd?.get('_id') ?? '')
      seenIds.push(id)
      return new Response(JSON.stringify({ data: { id } }), {
        status: 201,
        headers: { 'content-type': 'application/json' }
      })
    }) as unknown as typeof fetch

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<IntakeWebApp boot={unlockedBoot} />)
      })

      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()

      expect(host.textContent).toContain('Retour automatique dans 5 s')
      expect(ticks).toHaveLength(1)

      for (let i = 0; i < 5; i += 1) {
        await act(async () => {
          ticks[0]?.()
        })
      }
      await flush()

      // Back to the form automatically; next submit sends a fresh _id
      expect(host.textContent).not.toContain('Réponse enregistrée')
      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()
      expect(seenIds).toHaveLength(2)
      expect(seenIds[0]).toBe('submission-1')
      expect(seenIds[1]).not.toBe('submission-1')
    } finally {
      globalThis.fetch = originalFetch
      window.scrollTo = originalScrollTo
      window.setInterval = originalSetInterval
      window.clearInterval = originalClearInterval
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('newSubmissionId falls back to crypto.getRandomValues when randomUUID is absent', async () => {
    const { newSubmissionId } = await import('./intake-unlock')
    const originalRandomUUID = crypto.randomUUID
    Object.defineProperty(crypto, 'randomUUID', {
      value: undefined,
      configurable: true
    })
    try {
      const id = newSubmissionId()
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    } finally {
      Object.defineProperty(crypto, 'randomUUID', {
        value: originalRandomUUID,
        configurable: true
      })
    }
  })

  test('uses an auto-highlight combobox for single_choice selects and rejects unmatched free text', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const selectBoot: IntakePublicBoot = {
      ...unlockedBoot,
      logoUrl: null,
      title: 'Signalement résidence',
      form: {
        title: 'Signalement résidence',
        fields: [
          {
            type: 'single_choice',
            label: 'Résidence',
            required: true,
            display: 'select',
            options: ['Résidence Les Tilleuls', 'Étage 2 — Bâtiment B', 'Immeuble Pasteur']
          },
          {
            type: 'single_choice',
            label: 'Urgence',
            display: 'radio',
            options: ['Normale', 'Haute']
          }
        ]
      }
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(<IntakeWebApp boot={selectBoot} />)
    })
    await flush()

    const form = host.querySelector('form')
    expect(form).not.toBeNull()

    // Radio display stays a RadioGroup
    expect(host.querySelector('[data-slot="radio-group"]')).not.toBeNull()
    expect(host.querySelector('[data-slot="select-trigger"]')).toBeNull()

    const label = [...host.querySelectorAll('label')].find((el) =>
      el.textContent?.includes('Résidence')
    )
    const input = host.querySelector<HTMLInputElement>(`#${label?.getAttribute('for')}`)
    expect(input).not.toBeNull()
    expect(input?.getAttribute('role')).toBe('combobox')

    // Typing an accent-free query filters options and auto-highlights the first match
    await act(async () => {
      input?.focus()
    })
    await setInputValue(input!, 'etage')

    const items = [...document.querySelectorAll<HTMLElement>('[data-slot="combobox-item"]')]
    expect(items.map((item) => item.textContent)).toEqual(['Étage 2 — Bâtiment B'])
    expect(items[0]?.hasAttribute('data-highlighted')).toBe(true)

    // Pressing Enter selects the auto-highlighted option and populates FormData
    await act(async () => {
      input?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      )
    })
    await flush()

    expect(input?.value).toBe('Étage 2 — Bâtiment B')
    expect(new window.FormData(form!).get('residence')).toBe('Étage 2 — Bâtiment B')

    // Clearing via showClear empties the selection
    const clearButton = host.querySelector<HTMLButtonElement>('[data-slot="combobox-clear"]')
    expect(clearButton).not.toBeNull()
    await act(async () => {
      clearButton?.click()
    })
    await flush()

    expect(input?.value).toBe('')
    expect(new window.FormData(form!).get('residence')).toBe('')

    // Typing unmatched text shows the empty state and never leaks invalid text into FormData
    await setInputValue(input!, 'Saisie libre inexistante')
    const empty = document.querySelector<HTMLElement>('[data-slot="combobox-empty"]')
    expect(empty?.textContent).toContain('Aucun résultat.')
    expect(new window.FormData(form!).get('residence')).toBe('')

    // Closing without a valid match resets the visible input back to empty
    await act(async () => {
      input?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    })
    await flush()
    expect(input?.value).toBe('')
    expect(new window.FormData(form!).get('residence')).toBe('')

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })

  test('marks combobox invalid on 422 validation error and clears it on selection', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { IntakeWebApp } = await import('./IntakeWebApp')

    const selectBoot: IntakePublicBoot = {
      ...unlockedBoot,
      logoUrl: null,
      title: 'Signalement résidence',
      form: {
        title: 'Signalement résidence',
        fields: [
          {
            type: 'single_choice',
            label: 'Résidence',
            required: true,
            options: ['Résidence A', 'Résidence B']
          }
        ]
      }
    }

    const originalFetch = globalThis.fetch
    const originalCss = globalThis.CSS
    const originalScrollIntoView = Element.prototype.scrollIntoView
    globalThis.CSS = { escape: (value: string) => value } as typeof CSS
    Element.prototype.scrollIntoView = () => {}
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'validation_error',
            message: 'Veuillez corriger les champs en erreur.',
            fields: { residence: 'Ce champ est obligatoire.' }
          }
        }),
        { status: 422, headers: { 'content-type': 'application/json' } }
      )) as unknown as typeof fetch

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<IntakeWebApp boot={selectBoot} />)
      })
      await flush()

      const form = host.querySelector('form')
      await act(async () => {
        form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      await flush()

      const input = host.querySelector<HTMLInputElement>('input[role="combobox"]')
      expect(input?.getAttribute('aria-invalid')).toBe('true')
      expect(host.textContent).toContain('Ce champ est obligatoire.')

      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      await act(async () => {
        input?.focus()
        setter?.call(input, 'Résidence B')
        input?.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Résidence B' })
        )
      })
      await flush()

      const item = document.querySelector<HTMLElement>('[data-slot="combobox-item"]')
      expect(item?.textContent).toBe('Résidence B')
      await act(async () => {
        item?.click()
      })
      await flush()

      expect(input?.getAttribute('aria-invalid')).toBeNull()
      expect(host.textContent).not.toContain('Ce champ est obligatoire.')
    } finally {
      globalThis.fetch = originalFetch
      globalThis.CSS = originalCss
      Element.prototype.scrollIntoView = originalScrollIntoView
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })
})
