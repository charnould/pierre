import { useSyncExternalStore } from 'react'

import type { Tab } from '@/shared/lib/tab-registry'

const WORKFLOW_TABS = new Set<Tab>(['tickets', 'about'])
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export function isTypingInField(target: EventTarget | null): boolean {
  const field = target as {
    tagName?: unknown
    readOnly?: unknown
    isContentEditable?: unknown
  } | null
  if (!field) return false
  if (field.isContentEditable === true) return true
  const tag = typeof field.tagName === 'string' ? field.tagName : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA') return field.readOnly !== true
  return tag === 'SELECT'
}

export function isComposingEnter(event: {
  key: string
  isComposing?: boolean
  keyCode: number
}): boolean {
  return event.key === 'Enter' && (event.isComposing === true || event.keyCode === 229)
}

export function hasOpenDialog(): boolean {
  return document.querySelector('[data-slot="dialog-content"][data-open]') !== null
}

export function hasOpenFindInPage(): boolean {
  return document.querySelector('[data-find-in-page]') !== null
}

export function hasOpenChatWindow(): boolean {
  return document.querySelector('[data-chat-window]:not([hidden])') !== null
}

export function shouldNavigateHomeOnEscape(options: {
  activeTab: Tab
  isLoggedIn: boolean
  isTypingInField: boolean
  hasOpenDialog: boolean
  hasOpenFindInPage?: boolean
  hasOpenChatWindow?: boolean
}): boolean {
  return (
    options.activeTab !== 'home' &&
    !WORKFLOW_TABS.has(options.activeTab) &&
    options.isLoggedIn &&
    !options.isTypingInField &&
    !options.hasOpenDialog &&
    !(options.hasOpenFindInPage ?? false) &&
    !(options.hasOpenChatWindow ?? false)
  )
}

function isPanelHidden(panel: Element): boolean {
  if (panel.classList.contains('hidden')) return true
  const el = panel as HTMLElement
  return el.style.pointerEvents === 'none' || getComputedStyle(el).pointerEvents === 'none'
}

export function isFocusInHiddenPanel(target: EventTarget | null): boolean {
  const panel = (target as HTMLElement | null)?.closest?.('[data-tab-panel]')
  return panel ? isPanelHidden(panel) : false
}

export function releaseHiddenPanelFocus(): void {
  const el = document.activeElement
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.readOnly) return
  const panel = el.closest('[data-tab-panel]')
  if (panel && isPanelHidden(panel)) el.blur()
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  )
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const media = window.matchMedia(REDUCED_MOTION_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false)
}

export function scrollBehavior(smooth = true): ScrollBehavior {
  return !smooth || prefersReducedMotion() ? 'auto' : 'smooth'
}
