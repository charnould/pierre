import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'

import { installDesktopTestDom } from '@test/dom-harness'

import { mascotBodyPaint } from '@/mascot/look'
import { mascotBodyPath } from '@/mascot/profiles'
import type { TimelineActorKind } from '@/shared/lib/timeline/parse-activity-author'

const MASCOT_COLOR = '#5b8c5a' as const

let realUiSettingsContext: Record<string, unknown>
let restoreDom: (() => void) | undefined

beforeAll(async () => {
  realUiSettingsContext = {
    ...(await import('@/contexts/ui-settings-context'))
  }
  await mock.module('@/contexts/ui-settings-context', () => ({
    ...realUiSettingsContext,
    useUiSettings: () => ({
      settings: { mascot: { shape: 'galet', color: MASCOT_COLOR } }
    }),
    useResolvedUiSettings: () => ({
      mascot: { shape: 'galet', color: MASCOT_COLOR }
    })
  }))
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await mock.module('@/contexts/ui-settings-context', () => realUiSettingsContext)
  restoreDom?.()
})

async function renderActor(kind: TimelineActorKind, size: 'default' | 'lg' = 'lg') {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { TimelineActorAvatar } = await import('./timeline-actor-avatar')

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <TimelineActorAvatar
          actor={{ kind, id: kind, label: kind === 'agent' ? 'Bot' : kind }}
          size={size}
        />
      </TooltipProvider>
    )
  })

  return {
    host,
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  }
}

describe('TimelineActorAvatar', () => {
  test('Pierre uses the companion circle cropped to the body, tinted from settings', async () => {
    const { host, unmount } = await renderActor('agent')
    const svg = host.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe('-50 -50 100 100')
    expect(host.innerHTML).toContain(mascotBodyPath('cercle'))
    expect(host.innerHTML).not.toContain(mascotBodyPath('galet'))
    expect(host.innerHTML.toLowerCase()).toContain(mascotBodyPaint(MASCOT_COLOR).vol.mid)
    await unmount()
  })

  test('Inspector default uses the size-8 hit target', async () => {
    const { host, unmount } = await renderActor('agent', 'default')
    const trigger = host.querySelector('span')
    expect(trigger?.className).toContain('size-8')
    expect(trigger?.className).not.toContain('size-10')
    await unmount()
  })

  test('database facts use the BookMarked stamp', async () => {
    const { host, unmount } = await renderActor('database')
    const icon = host.querySelector('svg')
    const className = icon?.className.baseVal ?? icon?.getAttribute('class') ?? ''
    expect(className).toContain('lucide-book-marked')
    await unmount()
  })

  test('non-user actors use the muted surface', async () => {
    const kinds = ['database', 'tenant', 'external', 'candidate'] as const

    for (const kind of kinds) {
      const { host, unmount } = await renderActor(kind)
      expect(host.querySelector('[data-slot="avatar-fallback"]')?.className).toContain('bg-muted')
      await unmount()
    }
  })
})
