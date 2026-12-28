import { initialize as initMermaid, render as renderMermaid } from 'mermaid'

let dialog: HTMLDialogElement | null = null

function getDialog(): HTMLDialogElement {
  if (dialog) return dialog
  dialog = document.createElement('dialog')
  dialog.className = 'mermaid-dialog'
  dialog.innerHTML = `<div class="mermaid-dialog-body"></div><button class="mermaid-dialog-close" aria-label="Fermer">✕</button>`
  document.body.append(dialog)
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog?.close()
  })
  dialog.querySelector('.mermaid-dialog-close')?.addEventListener('click', () => dialog?.close())
  return dialog
}

function wrapDiagram(diagram: HTMLPreElement) {
  if (diagram.parentElement?.classList.contains('mermaid-container')) return
  const container = document.createElement('div')
  container.className = 'mermaid-container'
  diagram.parentNode?.insertBefore(container, diagram)
  container.append(diagram)

  const expand = document.createElement('button')
  expand.type = 'button'
  expand.className = 'mermaid-expand'
  expand.setAttribute('aria-label', 'Agrandir le diagramme')
  expand.textContent = '⤢'
  expand.addEventListener('click', () => {
    const d = getDialog()
    const clone = container.cloneNode(true) as HTMLElement
    clone.querySelector('.mermaid-expand')?.remove()
    d.querySelector('.mermaid-dialog-body')?.replaceChildren(clone)
    d.showModal()
  })
  container.append(expand)
}

async function renderDiagrams(): Promise<void> {
  const diagrams = Array.from(document.querySelectorAll<HTMLPreElement>('pre.mermaid'))
  if (diagrams.length === 0) return

  const mode = document.documentElement.getAttribute('data-mode')
  const isDark =
    mode === 'dark' ||
    (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  initMermaid({
    startOnLoad: false,
    theme: 'base',
    flowchart: { useMaxWidth: true, curve: 'linear' },
    themeVariables: isDark
      ? {
          fontFamily: "'Geist', ui-sans-serif, system-ui, -apple-system, sans-serif",
          fontSize: '13px',
          primaryColor: '#14171e',
          primaryBorderColor: '#3366ee',
          primaryTextColor: '#eaeae8',
          secondaryColor: '#1a1a1c',
          secondaryBorderColor: '#48484c',
          lineColor: '#3366ee',
          textColor: '#eaeae8',
          mainBkg: '#14171e',
          edgeLabelBackground: '#0b0d12'
        }
      : {
          fontFamily: "'Geist', ui-sans-serif, system-ui, -apple-system, sans-serif",
          fontSize: '13px',
          primaryColor: '#ffffff',
          primaryBorderColor: '#0000ee',
          primaryTextColor: '#0a0a0a',
          secondaryColor: '#f6f6f6',
          secondaryBorderColor: '#0a0a0a',
          lineColor: '#0000ee',
          textColor: '#0a0a0a',
          mainBkg: '#ffffff',
          edgeLabelBackground: '#ffffff'
        }
  })

  for (const [i, diagram] of diagrams.entries()) {
    const source = diagram.getAttribute('data-diagram') ?? diagram.textContent
    diagram.setAttribute('data-diagram', source)
    try {
      const { svg } = await renderMermaid(`mermaid-${i}-${Date.now()}`, source)
      diagram.innerHTML = svg
      diagram.setAttribute('data-processed', 'true')
      wrapDiagram(diagram)
    } catch {
      diagram.textContent = 'Impossible d’afficher le diagramme.'
      diagram.setAttribute('data-error', 'true')
      diagram.setAttribute('data-processed', 'true')
    }
  }
}

void renderDiagrams()
new MutationObserver(() => void renderDiagrams()).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-mode']
})
