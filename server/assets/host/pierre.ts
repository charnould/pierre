type HostRect = {
  top: number
  left: number
  width: number
  height: number
  bottom: number
  right: number
}

const EMBED_ID = 'pierre-embed'
const EMBED_Z_INDEX_OPEN = '2147483647'
const EMBED_Z_INDEX_CLOSED = '-1'

const EMBED_OUTBOUND_TYPES = new Set([
  'pierre:ready',
  'pierre:closing',
  'pierre:closed',
  'pierre:open-cancelled'
])

const EASING_OPEN = 'cubic-bezier(0.34, 1.28, 0.64, 1)'
const EASING_CLOSE = 'cubic-bezier(0.4, 0, 0.2, 1)'

const TIMING = {
  open: {
    scrim: 300,
    launcher: 160,
    launcherDelay: 40
  },
  close: {
    scrim: 220,
    launcher: 180,
    launcherDelay: 0
  }
} as const

const BACKDROP_SCALE = 0.97
const BACKDROP_BLUR_PX = 2
const RECEDE_NODE_CAP = 12

const hostScript =
  (document.currentScript as HTMLScriptElement | null) ??
  document.querySelector<HTMLScriptElement>('script[src$="/pierre.js"]')

function settings(): { url: string } {
  const scriptSrc = hostScript?.src ?? ''
  const scriptUrl = scriptSrc ? new URL(scriptSrc) : null

  return {
    url: scriptUrl?.origin ?? ''
  }
}

function embedIframeStyle(open: boolean) {
  return [
    'position:fixed',
    'inset:0',
    'width:100%',
    'height:100%',
    'border:0',
    `z-index:${open ? EMBED_Z_INDEX_OPEN : EMBED_Z_INDEX_CLOSED}`,
    'background:transparent',
    `pointer-events:${open ? 'auto' : 'none'}`,
    'color-scheme:normal'
  ].join(';')
}

let scrollLockPadding = ''
let scrollLockOverflow = ''
let overscrollLock = ''
type InertSnapshot = {
  node: Element
  hadInert: boolean
  inertValue: boolean
  hadAriaHidden: boolean
  ariaHiddenValue: string | null
}
const inertedNodes: InertSnapshot[] = []
const recessedNodes: HTMLElement[] = []
const recessedStyleSnapshots = new WeakMap<
  HTMLElement,
  {
    transform: string
    filter: string
    transformOrigin: string
    willChange: string
  }
>()
let hostCloseAnim: Promise<void> | null = null

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
function isMobile() {
  return window.matchMedia('(max-width: 600px)').matches
}
function waitAnimation(animation: Animation) {
  return animation.finished.catch(() => undefined)
}

function getAllLaunchers() {
  return document.querySelectorAll<HTMLElement>('[data-pierre-open]')
}

function readLauncherBaseTransform(button: HTMLElement): string {
  const inline = button.style.transform
  if (inline && inline !== 'none') return inline

  const computed = getComputedStyle(button).transform
  return computed !== 'none' ? computed : ''
}

function composeLauncherTransform(base: string, scale: number): string {
  const suffix = `scale(${scale})`
  if (!base || base === 'none') return suffix
  return `${base} ${suffix}`
}

function cacheLauncherBaseTransform(button: HTMLElement) {
  if (!button.dataset['pierreBaseTransform']) {
    button.dataset['pierreBaseTransform'] = readLauncherBaseTransform(button)
  }
}

function resetLauncher(button: HTMLElement) {
  button.style.opacity = ''
  button.style.transform = button.dataset['pierreBaseTransform'] ?? ''
  button.style.pointerEvents = ''
  button.removeAttribute('aria-hidden')
}

function hideInactiveLaunchers(active: HTMLElement) {
  getAllLaunchers().forEach((launcher) => {
    if (launcher === active) return
    launcher.style.opacity = '0'
    launcher.style.pointerEvents = 'none'
    launcher.setAttribute('aria-hidden', 'true')
  })
}

function restoreAllLaunchers() {
  getAllLaunchers().forEach(resetLauncher)
}

function animateLauncherTimeline(
  button: HTMLElement,
  direction: 'in' | 'out',
  duration: number,
  delay: number
): Animation {
  cacheLauncherBaseTransform(button)
  const base = button.dataset['pierreBaseTransform'] ?? ''
  const easing = direction === 'in' ? EASING_OPEN : EASING_CLOSE

  if (prefersReducedMotion()) return button.animate([], { duration: 0 })

  if (direction === 'in') {
    return button.animate(
      [
        { opacity: 1, transform: base || 'none' },
        {
          opacity: 0,
          transform: composeLauncherTransform(base, 0.92),
          offset: 0.7
        },
        { opacity: 0, transform: composeLauncherTransform(base, 0.92) }
      ],
      { duration, delay, easing, fill: 'forwards' }
    )
  }

  return button.animate(
    [
      { opacity: 0, transform: composeLauncherTransform(base, 0.92) },
      { opacity: 1, transform: base || 'none' }
    ],
    { duration, delay, easing, fill: 'forwards' }
  )
}

function isBackgroundExcluded(element: Element, embedIframe: HTMLIFrameElement) {
  if (element === embedIframe) return true
  return (element as HTMLElement).matches('[data-pierre-open]')
}

function setRecedeBackground(embedIframe: HTMLIFrameElement) {
  recessedNodes.length = 0
  for (const child of document.body.children) {
    if (isBackgroundExcluded(child, embedIframe)) continue
    const element = child as HTMLElement
    recessedStyleSnapshots.set(element, {
      transform: element.style.transform,
      filter: element.style.filter,
      transformOrigin: element.style.transformOrigin,
      willChange: element.style.willChange
    })
    recessedNodes.push(element)
    if (recessedNodes.length >= RECEDE_NODE_CAP) break
  }
}

async function animateRecede(direction: 'in' | 'out', duration: number, delay: number) {
  if (prefersReducedMotion() || recessedNodes.length === 0) return

  const easing = direction === 'in' ? EASING_OPEN : EASING_CLOSE
  const toScale = `scale(${BACKDROP_SCALE})`
  const toBlur = `blur(${BACKDROP_BLUR_PX}px)`
  const scaleOnly = isMobile()

  await Promise.all(
    recessedNodes.map((element) => {
      element.style.transformOrigin = 'center center'
      element.style.willChange = scaleOnly ? 'transform' : 'transform, filter'

      const keyframes =
        direction === 'in'
          ? scaleOnly
            ? [{ transform: 'scale(1)' }, { transform: toScale }]
            : [
                { transform: 'scale(1)', filter: 'blur(0px)' },
                { transform: toScale, filter: toBlur }
              ]
          : scaleOnly
            ? [{ transform: toScale }, { transform: 'scale(1)' }]
            : [
                { transform: toScale, filter: toBlur },
                { transform: 'scale(1)', filter: 'blur(0px)' }
              ]

      return waitAnimation(
        element.animate(keyframes, {
          duration,
          delay,
          easing,
          fill: 'forwards'
        })
      )
    })
  )
}

function clearRecedeWillChange() {
  for (const element of recessedNodes) {
    element.style.willChange = ''
  }
}

function clearRecedeBackground() {
  for (const element of recessedNodes) {
    const snapshot = recessedStyleSnapshots.get(element)
    if (snapshot) {
      element.style.transform = snapshot.transform
      element.style.filter = snapshot.filter
      element.style.transformOrigin = snapshot.transformOrigin
      element.style.willChange = snapshot.willChange
      recessedStyleSnapshots.delete(element)
    } else {
      element.style.transform = ''
      element.style.filter = ''
      element.style.transformOrigin = ''
      element.style.willChange = ''
    }
  }
  recessedNodes.length = 0
}

async function runHostOpenAnimations(launcher: HTMLElement) {
  const timing = TIMING.open
  await Promise.all([
    animateRecede('in', timing.scrim, 0),
    waitAnimation(animateLauncherTimeline(launcher, 'in', timing.launcher, timing.launcherDelay))
  ])
  clearRecedeWillChange()
}

async function runHostCloseAnimations(launcher: HTMLElement) {
  const timing = TIMING.close
  await Promise.all([
    animateRecede('out', timing.scrim, 0),
    waitAnimation(animateLauncherTimeline(launcher, 'out', timing.launcher, timing.launcherDelay))
  ])
  clearRecedeWillChange()
}

function hapticOpen() {
  if (prefersReducedMotion()) return
  if ('vibrate' in navigator) navigator.vibrate(5)
}

function setInertBackground(embedIframe: HTMLIFrameElement) {
  inertedNodes.length = 0
  for (const child of document.body.children) {
    if (child === embedIframe) continue
    const snapshot: InertSnapshot = {
      node: child,
      hadInert: 'inert' in child,
      inertValue: 'inert' in child ? (child as HTMLElement).inert : false,
      hadAriaHidden: child.hasAttribute('aria-hidden'),
      ariaHiddenValue: child.getAttribute('aria-hidden')
    }
    inertedNodes.push(snapshot)

    if (snapshot.hadInert) (child as HTMLElement).inert = true
    else child.setAttribute('aria-hidden', 'true')
  }
}

function clearInertBackground() {
  for (const snapshot of inertedNodes) {
    if (snapshot.hadInert) {
      ;(snapshot.node as HTMLElement).inert = snapshot.inertValue
    } else if (snapshot.hadAriaHidden) {
      if (snapshot.ariaHiddenValue === null) snapshot.node.setAttribute('aria-hidden', '')
      else snapshot.node.setAttribute('aria-hidden', snapshot.ariaHiddenValue)
    } else {
      snapshot.node.removeAttribute('aria-hidden')
    }
  }
  inertedNodes.length = 0
}

function lockBodyScroll() {
  const scrollbar = window.innerWidth - document.documentElement.clientWidth
  scrollLockPadding = document.body.style.paddingRight
  scrollLockOverflow = document.body.style.overflow
  overscrollLock = document.documentElement.style.overscrollBehavior
  document.body.style.overflow = 'hidden'
  document.documentElement.style.overscrollBehavior = 'none'
  if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
}

function unlockBodyScroll() {
  document.body.style.overflow = scrollLockOverflow
  document.body.style.paddingRight = scrollLockPadding
  document.documentElement.style.overscrollBehavior = overscrollLock
}

function ensureEmbedIframe(url: string): HTMLIFrameElement {
  const selector = hostScript?.dataset['pierreEmbedTarget'] ?? `#${EMBED_ID}`
  const existing = document.querySelector<HTMLIFrameElement>(selector)
  if (existing) return existing

  const host = encodeURIComponent(window.location.origin)
  const iframe = document.createElement('iframe')
  iframe.id = EMBED_ID
  iframe.title = 'PIERRE — assistant IA'
  iframe.src = `${url.replace(/\/$/, '')}/embed?host=${host}`
  iframe.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms'
  )
  iframe.style.cssText = embedIframeStyle(false)
  document.body.appendChild(iframe)
  return iframe
}

function init() {
  const { url } = settings()
  if (!url) {
    console.warn(
      '[PIERRE] Impossible de déterminer l’URL du serveur (attribut src manquant sur le <script> ?).'
    )
    return
  }

  const origin = new URL(url).origin
  const iframe = ensureEmbedIframe(url)
  let iframeReady = false
  let pendingOpen: { rect: HostRect; launcher: HTMLElement } | null = null
  let activeLauncher: HTMLElement | null = null

  function closeEmbedLayer() {
    iframe.style.cssText = embedIframeStyle(false)
    clearInertBackground()
    unlockBodyScroll()
    if (activeLauncher && document.contains(activeLauncher)) activeLauncher.focus()
    activeLauncher = null
  }

  function rollbackHostOpen() {
    clearRecedeBackground()
    restoreAllLaunchers()
    closeEmbedLayer()
    hostCloseAnim = null
  }

  async function finishHostClose() {
    if (hostCloseAnim) await hostCloseAnim
    clearRecedeBackground()
    restoreAllLaunchers()
    closeEmbedLayer()
    hostCloseAnim = null
  }

  function sendOpen(rect: HostRect, launcher: HTMLElement) {
    activeLauncher = launcher
    cacheLauncherBaseTransform(launcher)
    lockBodyScroll()
    setInertBackground(iframe)
    setRecedeBackground(iframe)
    hideInactiveLaunchers(launcher)
    iframe.style.cssText = embedIframeStyle(true)
    hapticOpen()
    void runHostOpenAnimations(launcher)
    iframe.contentWindow?.postMessage({ type: 'pierre:open', rect }, origin)
  }

  function markReady() {
    if (iframeReady) return
    iframeReady = true
    if (pendingOpen) {
      sendOpen(pendingOpen.rect, pendingOpen.launcher)
      pendingOpen = null
    }
  }

  function readTrustedEmbedMessageType(event: MessageEvent): string | null {
    const data =
      event.data && typeof event.data === 'object' ? (event.data as Record<string, unknown>) : null
    const type = data?.['type']
    return event.origin === origin &&
      event.source === iframe.contentWindow &&
      typeof type === 'string' &&
      EMBED_OUTBOUND_TYPES.has(type)
      ? type
      : null
  }

  window.addEventListener('message', (event) => {
    const type = readTrustedEmbedMessageType(event)
    if (!type) return

    if (type === 'pierre:ready') markReady()
    if (type === 'pierre:open-cancelled') rollbackHostOpen()
    if (type === 'pierre:closing' && activeLauncher) {
      hostCloseAnim = runHostCloseAnimations(activeLauncher)
    }
    if (type === 'pierre:closed') void finishHostClose()
  })

  function probeEmbed() {
    return iframe.contentWindow?.postMessage({ type: 'pierre:probe' }, origin)
  }

  iframe.addEventListener('load', () => probeEmbed())

  function openFrom(launcher: HTMLElement) {
    const rect = launcher.getBoundingClientRect()
    const hostRect: HostRect = {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      bottom: rect.bottom,
      right: rect.right
    }

    if (!iframeReady) {
      pendingOpen = { rect: hostRect, launcher }
      probeEmbed()
      return
    }

    sendOpen(hostRect, launcher)
  }

  document.addEventListener('click', (event) => {
    const launcher = (event.target as Element).closest('[data-pierre-open]')
    if (!launcher) return
    event.preventDefault()
    openFrom(launcher as HTMLElement)
  })
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init)
} else {
  init()
}
