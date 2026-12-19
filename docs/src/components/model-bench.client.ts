import { mount } from '@cloudflare/nimbus-docs/client'

type BenchPayload = {
  data?: {
    milliseconds?: number
    output?: unknown
  }
  error?: {
    message?: string
  }
}

function exampleButtonOf(node: EventTarget | null): HTMLButtonElement | null {
  return node instanceof Element ? node.closest<HTMLButtonElement>('button[data-texte]') : null
}

function initModelBench(root: HTMLElement): () => void {
  const api = root.dataset.api
  const placeholder = root.dataset.placeholder ?? ''
  const emptyError = root.dataset.emptyError ?? 'Saisissez un texte ou choisissez un exemple.'
  const form = root.querySelector<HTMLFormElement>('[data-bench-form]')
  const textarea = root.querySelector<HTMLTextAreaElement>('textarea[name="texte"]')
  const submit = root.querySelector<HTMLButtonElement>('[data-bench-submit]')
  const examples = root.querySelector<HTMLElement>('[data-bench-examples]')
  const idle = root.querySelector<HTMLElement>('[data-bench-idle]')
  const errorBox = root.querySelector<HTMLElement>('[data-bench-error]')
  const resultBox = root.querySelector<HTMLElement>('[data-bench-result]')
  const duration = root.querySelector<HTMLElement>('[data-bench-duration]')

  if (
    !api ||
    !form ||
    !textarea ||
    !submit ||
    !examples ||
    !idle ||
    !errorBox ||
    !resultBox ||
    !duration
  ) {
    return () => {}
  }

  const origin = new URL(api).origin
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-texte]'))

  const syncPressed = () => {
    for (const button of buttons) {
      button.setAttribute(
        'aria-pressed',
        button.dataset.texte === textarea.value ? 'true' : 'false'
      )
    }
  }

  const setPreviewPlaceholder = (button: HTMLButtonElement | null) => {
    textarea.placeholder = button?.dataset.texte || placeholder
  }

  const showError = (message: string) => {
    resultBox.hidden = true
    idle.hidden = true
    duration.textContent = ''
    errorBox.hidden = false
    errorBox.textContent = message
  }

  const showResult = (payload: BenchPayload) => {
    errorBox.hidden = true
    idle.hidden = true
    resultBox.hidden = false
    resultBox.textContent = JSON.stringify(payload.data?.output, null, 2)
    const ms = payload.data?.milliseconds ?? 0
    duration.textContent = ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`
  }

  let controller: AbortController | null = null

  const classify = async () => {
    const texte = textarea.value
    if (!texte.trim()) {
      showError(emptyError)
      textarea.focus()
      return
    }
    controller?.abort()
    controller = new AbortController()
    submit.disabled = true
    submit.textContent = 'Qualification…'
    form.setAttribute('aria-busy', 'true')
    try {
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ texte }),
        signal: controller.signal
      })
      const payload = (await response.json().catch(() => null)) as BenchPayload | null
      if (!root.isConnected) return
      if (!response.ok) {
        if (response.status === 503) {
          showError('Les poids ne sont pas installés.')
        } else if (!payload) {
          showError('Le serveur a répondu sans JSON.')
        } else {
          showError(payload.error?.message || 'Le classement a échoué.')
        }
        return
      }
      if (!payload?.data) {
        showError('Réponse JSON incomplète.')
        return
      }
      showResult(payload)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (!root.isConnected) return
      showError(`PIERRE ne répond pas sur ${origin}.`)
    } finally {
      if (root.isConnected) {
        submit.disabled = false
        submit.textContent = 'Qualifier'
        form.removeAttribute('aria-busy')
      }
    }
  }

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault()
    void classify()
  }
  const onMouseOver = (event: MouseEvent) => {
    const button = exampleButtonOf(event.target)
    if (button) setPreviewPlaceholder(button)
  }
  const onMouseOut = (event: MouseEvent) => {
    if (!exampleButtonOf(event.target)) return
    const next = exampleButtonOf(event.relatedTarget)
    if (next) {
      setPreviewPlaceholder(next)
      return
    }
    const active = document.activeElement
    setPreviewPlaceholder(active && root.contains(active) ? exampleButtonOf(active) : null)
  }
  const onFocusIn = (event: FocusEvent) => {
    const button = exampleButtonOf(event.target)
    if (button) setPreviewPlaceholder(button)
  }
  const onFocusOut = (event: FocusEvent) => {
    if (exampleButtonOf(event.relatedTarget)) return
    if (root.querySelector('button[data-texte]:hover')) return
    setPreviewPlaceholder(null)
  }
  const onExampleClick = (event: MouseEvent) => {
    const button = exampleButtonOf(event.target)
    if (!button) return
    textarea.value = button.dataset.texte ?? ''
    syncPressed()
    void classify()
  }

  form.addEventListener('submit', onSubmit)
  textarea.addEventListener('input', syncPressed)
  examples.addEventListener('mouseover', onMouseOver)
  examples.addEventListener('mouseout', onMouseOut)
  examples.addEventListener('focusin', onFocusIn)
  examples.addEventListener('focusout', onFocusOut)
  examples.addEventListener('click', onExampleClick)

  return () => {
    controller?.abort()
    form.removeEventListener('submit', onSubmit)
    textarea.removeEventListener('input', syncPressed)
    examples.removeEventListener('mouseover', onMouseOver)
    examples.removeEventListener('mouseout', onMouseOut)
    examples.removeEventListener('focusin', onFocusIn)
    examples.removeEventListener('focusout', onFocusOut)
    examples.removeEventListener('click', onExampleClick)
  }
}

mount('[data-nb-model-bench]', initModelBench)
