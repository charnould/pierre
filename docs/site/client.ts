const THEME_KEY = 'pierre-docs-theme'

type SearchItem = {
  title: string
  description: string
  section: string
  url: string
  headings: string[]
  excerpt: string
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function initTheme(): void {
  function isCurrentlyDark() {
    const mode = document.documentElement.getAttribute('data-mode')
    if (mode === 'dark') return true
    if (mode === 'light') return false
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }

  document
    .querySelector<HTMLButtonElement>('[data-theme-toggle]')
    ?.addEventListener('click', () => {
      const next = isCurrentlyDark() ? 'light' : 'dark'
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        // ignore storage errors
      }
      document.documentElement.setAttribute('data-mode', next)
      document.documentElement.style.colorScheme = next
    })
}

function initMobileMenu(): void {
  const sidebarEl = document.querySelector<HTMLElement>('[data-sidebar]')
  const openBtn = document.querySelector<HTMLButtonElement>('[data-menu-open]')
  const backdropEl = document.querySelector<HTMLElement>('[data-menu-close]')
  if (!sidebarEl || !openBtn || !backdropEl) return
  const sidebar = sidebarEl
  const backdrop = backdropEl

  function setOpen(open: boolean) {
    sidebar.classList.toggle('is-open', open)
    backdrop.hidden = !open
  }

  openBtn.addEventListener('click', () => setOpen(!sidebar.classList.contains('is-open')))
  backdrop.addEventListener('click', () => setOpen(false))
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false)
  })
}

function initSidebarFilter(): void {
  const input = document.querySelector<HTMLInputElement>('[data-sidebar-filter]')
  const sidebar = document.querySelector<HTMLElement>('[data-sidebar]')
  if (!input || !sidebar) return

  const links = Array.from(sidebar.querySelectorAll<HTMLAnchorElement>('.sidebar-link'))
  input.addEventListener('input', () => {
    const q = normalize(input.value.trim())
    for (const link of links) {
      const li = link.closest('li')
      if (!li) continue
      const visible = !q || normalize(link.textContent).includes(q)
      li.hidden = !visible
    }
    for (const details of sidebar.querySelectorAll<HTMLDetailsElement>('.sidebar-details')) {
      const hasVisible = Array.from(details.querySelectorAll('li')).some((li) => !li.hidden)
      const parentLi = details.closest('li')
      if (parentLi) parentLi.hidden = !hasVisible
      if (q && hasVisible) details.open = true
    }
  })
}

function initCopyButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-code]')) {
    button.addEventListener('click', () => {
      const code = button.closest('.code-block')?.querySelector('pre')?.textContent ?? ''
      if (!code) return
      void navigator.clipboard.writeText(code).then(() => {
        button.setAttribute('data-copied', 'true')
        setTimeout(() => button.removeAttribute('data-copied'), 1500)
      })
    })
  }

  const copyPageBtn = document.querySelector<HTMLButtonElement>('[data-copy-page]')
  if (copyPageBtn) {
    copyPageBtn.addEventListener('click', () => {
      const url = copyPageBtn.dataset['copyPage']
      if (!url) return
      const label = copyPageBtn.querySelector<HTMLElement>('[data-copy-page-label]')
      void fetch(url)
        .then((res) => (res.ok ? res.text() : null))
        .then((text) => {
          if (!text) return
          return navigator.clipboard.writeText(text).then(() => {
            if (label) {
              const previous = label.textContent
              label.textContent = 'Copié'
              setTimeout(() => {
                label.textContent = previous
              }, 1500)
            }
          })
        })
    })
  }
}

function initTocSpy(): void {
  const toc = document.querySelector<HTMLElement>('[data-toc]')
  if (!toc) return
  const links = Array.from(toc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
  const targets = links
    .map((a) => document.getElementById(a.getAttribute('href')?.slice(1) ?? ''))
    .filter((el): el is HTMLElement => Boolean(el))
  if (targets.length === 0) return

  function setActive(id: string) {
    for (const a of links) {
      a.classList.toggle('is-active', a.getAttribute('href') === `#${id}`)
    }
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setActive(entry.target.id)
          break
        }
      }
    },
    { rootMargin: '-80px 0px -70% 0px' }
  )
  for (const el of targets) observer.observe(el)
}

function initSearch(): void {
  const dialogEl = document.querySelector<HTMLDialogElement>('[data-search-dialog]')
  const openBtn = document.querySelector<HTMLButtonElement>('[data-search-open]')
  const inputEl = document.querySelector<HTMLInputElement>('[data-search-input]')
  const resultsEl = document.querySelector<HTMLUListElement>('[data-search-results]')
  const emptyEl = document.querySelector<HTMLElement>('[data-search-empty]')
  if (!dialogEl || !openBtn || !inputEl || !resultsEl || !emptyEl) return
  const dialog = dialogEl
  const input = inputEl
  const results = resultsEl
  const empty = emptyEl

  const base = document.documentElement.dataset['base'] ?? ''
  let indexPromise: Promise<SearchItem[]> | null = null
  let activeIdx = 0

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(`${base}/search.json`)
        .then((r) => (r.ok ? (r.json() as Promise<SearchItem[]>) : []))
        .catch(() => [])
    }
    return indexPromise
  }

  function renderResults(items: SearchItem[]) {
    results.replaceChildren()
    activeIdx = 0
    empty.hidden = items.length > 0 || !input.value.trim()
    for (const [i, item] of items.slice(0, 12).entries()) {
      const li = document.createElement('li')
      const a = document.createElement('a')
      a.className = 'search-result-link'
      a.href = item.url
      a.setAttribute('aria-selected', i === 0 ? 'true' : 'false')
      a.innerHTML = `<span class="search-result-head"><span class="search-result-title"></span><span class="search-result-section"></span></span><span class="search-result-desc"></span>`
      a.querySelector('.search-result-title')!.textContent = item.title
      a.querySelector('.search-result-section')!.textContent = item.section
      a.querySelector('.search-result-desc')!.textContent = item.description || item.excerpt
      li.append(a)
      results.append(li)
    }
  }

  async function runSearch() {
    const items = await loadIndex()
    const terms = normalize(input.value.trim()).split(/\s+/).filter(Boolean)
    if (terms.length === 0) {
      renderResults(items.slice(0, 8))
      return
    }
    const scored = items
      .map((item) => {
        const title = normalize(item.title)
        const headings = normalize(item.headings.join(' '))
        const haystack = `${title} ${normalize(item.section)} ${headings} ${normalize(item.description)} ${normalize(item.excerpt)}`
        if (!terms.every((t) => haystack.includes(t))) return null
        let score = 0
        for (const t of terms) {
          if (title.includes(t)) score += 10
          if (headings.includes(t)) score += 4
          score += 1
        }
        return { item, score }
      })
      .filter((x): x is { item: SearchItem; score: number } => Boolean(x))
      .toSorted((a, b) => b.score - a.score)
      .map((x) => x.item)

    renderResults(scored)
  }

  function openSearch() {
    if (!dialog.open) dialog.showModal()
    input.focus()
    input.select()
    void runSearch()
  }

  openBtn.addEventListener('click', openSearch)
  input.addEventListener('input', () => void runSearch())
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })

  input.addEventListener('keydown', (event) => {
    const links = Array.from(results.querySelectorAll<HTMLAnchorElement>('.search-result-link'))
    if (links.length === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      activeIdx = (activeIdx + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length
      links.forEach((a, i) => a.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false'))
      links[activeIdx]?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
      const selected = links[activeIdx]
      if (selected) {
        event.preventDefault()
        window.location.href = selected.href
      }
    }
  })

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (dialog.open) dialog.close()
      else openSearch()
    }
  })
}

function initModelBenches(): void {
  type BenchPayload = {
    data?: { milliseconds?: number; output?: unknown }
    error?: { message?: string }
  }

  for (const root of document.querySelectorAll<HTMLElement>('[data-model-bench]')) {
    const apiValue = root.dataset['api']
    let currentRegister = root.dataset['register'] ?? 'reclamation'
    let placeholder = root.dataset['placeholder'] ?? ''
    let emptyError = root.dataset['emptyError'] ?? 'Saisissez un texte ou choisissez un exemple.'
    const form = root.querySelector<HTMLFormElement>('[data-bench-form]')
    const inputLabelEl = root.querySelector<HTMLLabelElement>('[data-bench-input-label]')
    const textareaEl = root.querySelector<HTMLTextAreaElement>('textarea[name="texte"]')
    const submitEl = root.querySelector<HTMLButtonElement>('[data-bench-submit]')
    const registerBar = root.querySelector<HTMLElement>('[data-bench-registers]')
    const registerButtons = Array.from(
      root.querySelectorAll<HTMLButtonElement>('button[data-bench-register]')
    )
    const exampleGroups = Array.from(root.querySelectorAll<HTMLElement>('[data-bench-examples]'))
    const idleEl = root.querySelector<HTMLElement>('[data-bench-idle]')
    const errorBoxEl = root.querySelector<HTMLElement>('[data-bench-error]')
    const resultBoxEl = root.querySelector<HTMLElement>('[data-bench-result]')
    const durationEl = root.querySelector<HTMLElement>('[data-bench-duration]')
    if (
      !apiValue ||
      !form ||
      !textareaEl ||
      !submitEl ||
      exampleGroups.length === 0 ||
      !idleEl ||
      !errorBoxEl ||
      !resultBoxEl ||
      !durationEl
    ) {
      continue
    }
    const api = apiValue
    const textarea = textareaEl
    const submit = submitEl
    const idle = idleEl
    const errorBox = errorBoxEl
    const resultBox = resultBoxEl
    const duration = durationEl

    const origin = new URL(api).origin
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-texte]'))
    let controller: AbortController | null = null

    function syncPressed() {
      for (const b of buttons) {
        const group = b.closest<HTMLElement>('[data-bench-examples]')
        const inActiveGroup = !group || !group.hidden
        b.setAttribute(
          'aria-pressed',
          inActiveGroup && b.dataset['texte'] === textarea.value ? 'true' : 'false'
        )
      }
    }

    function setRegister(nextRegister: string) {
      if (nextRegister === currentRegister) return
      const activeBtn = registerButtons.find((b) => b.dataset['benchRegister'] === nextRegister)
      if (!activeBtn) return
      const wasExample = buttons.some((b) => b.getAttribute('aria-pressed') === 'true')
      currentRegister = nextRegister
      root.dataset['register'] = nextRegister
      for (const btn of registerButtons) {
        btn.setAttribute(
          'aria-pressed',
          btn.dataset['benchRegister'] === nextRegister ? 'true' : 'false'
        )
      }
      for (const group of exampleGroups) {
        group.hidden = group.dataset['benchExamples'] !== nextRegister
      }
      if (inputLabelEl && activeBtn.dataset['inputLabel']) {
        inputLabelEl.textContent = activeBtn.dataset['inputLabel']
      }
      placeholder = activeBtn.dataset['placeholder'] ?? placeholder
      emptyError = activeBtn.dataset['emptyError'] ?? emptyError
      textarea.placeholder = placeholder
      if (wasExample) {
        textarea.value = ''
        controller?.abort()
        errorBox.hidden = true
        resultBox.hidden = true
        idle.hidden = false
        duration.textContent = ''
      }
      syncPressed()
    }

    function showError(message: string) {
      resultBox.hidden = true
      idle.hidden = true
      duration.textContent = ''
      errorBox.hidden = false
      errorBox.textContent = message
    }

    async function classify() {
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
      try {
        const res = await fetch(api, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ texte, registre: currentRegister }),
          signal: controller.signal
        })
        const payload = (await res.json().catch(() => null)) as BenchPayload | null
        if (!res.ok) {
          showError(
            res.status === 503
              ? 'Les poids ne sont pas installés.'
              : payload?.error?.message || 'Le classement a échoué.'
          )
          return
        }
        if (!payload?.data) {
          showError('Réponse JSON incomplète.')
          return
        }
        errorBox.hidden = true
        idle.hidden = true
        resultBox.hidden = false
        resultBox.textContent = JSON.stringify(payload.data.output, null, 2)
        const ms = payload.data.milliseconds ?? 0
        duration.textContent =
          ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        showError(`PIERRE ne répond pas sur ${origin}.`)
      } finally {
        submit.disabled = false
        submit.textContent = 'Qualifier'
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      void classify()
    })
    textarea.addEventListener('input', syncPressed)
    registerBar?.addEventListener('click', (event) => {
      const btn = (event.target as Element).closest<HTMLButtonElement>(
        'button[data-bench-register]'
      )
      if (!btn?.dataset['benchRegister']) return
      setRegister(btn.dataset['benchRegister'])
    })
    for (const examples of exampleGroups) {
      examples.addEventListener('click', (event) => {
        const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-texte]')
        if (!btn) return
        textarea.value = btn.dataset['texte'] ?? ''
        syncPressed()
        void classify()
      })
      examples.addEventListener('mouseover', (event) => {
        const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-texte]')
        if (btn) textarea.placeholder = btn.dataset['texte'] || placeholder
      })
      examples.addEventListener('mouseleave', () => {
        textarea.placeholder = placeholder
      })
    }
  }
}

initTheme()
initMobileMenu()
initSidebarFilter()
initCopyButtons()
initTocSpy()
initSearch()
initModelBenches()
