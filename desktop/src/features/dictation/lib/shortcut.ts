import type { DictationSettings } from '@/shared/types/settings'

export const DEFAULT_DICTATION_SHORTCUT = 'Alt+Space'

const MODS = [
  ['Ctrl', 'ctrl', 'ctrlKey', 'Control', 'Ctrl'],
  ['Alt', 'alt', 'altKey', 'Alt', '⌥'],
  ['Meta', 'meta', 'metaKey', 'Meta', '⌘'],
  ['Shift', 'shift', 'shiftKey', 'Shift', '⇧']
] as const

export type ShortcutChord = Record<'alt' | 'ctrl' | 'meta' | 'shift', boolean> & { code: string }
type KeyEvent = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>

export function resolveDictationSettings(v?: DictationSettings) {
  return {
    enabled: v?.enabled !== false,
    deviceId: v?.deviceId || 'default',
    shortcut: v?.shortcut || DEFAULT_DICTATION_SHORTCUT,
    pushToTalk: v?.pushToTalk !== false
  }
}

export function parseShortcut(value: string): ShortcutChord | null {
  const parts = value.split('+').filter(Boolean)
  const code = parts.at(-1)
  const set = new Set(parts.slice(0, -1))
  if (!code || MODS.some(([t]) => t === code) || [...set].some((p) => !MODS.some(([t]) => t === p)))
    return null
  return {
    alt: set.has('Alt'),
    ctrl: set.has('Ctrl'),
    meta: set.has('Meta'),
    shift: set.has('Shift'),
    code
  }
}

export function matchShortcut(e: KeyEvent, c: ShortcutChord) {
  return e.code === c.code && MODS.every(([, k, ek]) => e[ek] === c[k])
}

export function shortcutFromEvent(e: KeyEvent) {
  return MODS.some(([, , , p]) => e.code === `${p}Left` || e.code === `${p}Right`)
    ? null
    : [...MODS.filter(([, , ek]) => e[ek]).map(([t]) => t), e.code].join('+')
}

export function shortcutLabels(value: string) {
  return value
    .split('+')
    .filter(Boolean)
    .map((p) =>
      p === 'Space' ? 'Espace' : (MODS.find(([t]) => t === p)?.[4] ?? p.replace(/^Key/, ''))
    )
}
