import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test'

import type { ChatBoot } from '@pierre/shared/chat'
import { installDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'
import { type Ref, useImperativeHandle } from 'react'

import { resetCustomization } from '@/shared/lib/instance-customization'

const releases: Array<{ url: string; convId: string }> = []
const sentPrompts: string[] = []
let lastChatPanelProps: Record<string, unknown> | null = null
let realChatPanel: Record<string, unknown>
let realReleaseConversationVm: Record<string, unknown>
let restoreDom: (() => void) | undefined

const boot: ChatBoot = {
  convId: '00000000-0000-4000-8000-000000000001',
  configId: 'default',
  greetings: [],
  disclaimer: '',
  examples: [],
  displayableConfigs: [],
  trace: 'none',
  attachments: false,
  embed: false
}

beforeAll(async () => {
  realChatPanel = { ...(await import('@/features/chat/chat-panel')) }
  realReleaseConversationVm = {
    ...(await import('@/shared/lib/release-conversation-vm'))
  }
  await mock.module('@/features/chat/chat-panel', () => ({
    ...realChatPanel,
    ChatPanel: function MockChatPanel({
      ref,
      ...props
    }: {
      compactEmpty?: boolean
      onHasMessagesChange?: (hasMessages: boolean) => void
      ref?: Ref<unknown>
    }) {
      lastChatPanelProps = props
      useImperativeHandle(ref, () => ({
        focus: () => {},
        sendPrompt: (text: string) => {
          sentPrompts.push(text)
          props.onHasMessagesChange?.(true)
        },
        stop: () => {},
        clearMessages: () => {},
        resetAfterAbortedStop: () => {}
      }))
      return (
        <div data-testid="chat-panel" data-compact-empty={props.compactEmpty ? 'true' : 'false'}>
          <button
            type="button"
            data-trigger-first-message=""
            onClick={() => props.onHasMessagesChange?.(true)}
          >
            send
          </button>
        </div>
      )
    }
  }))
  await mock.module('@/shared/lib/release-conversation-vm', () => ({
    ...realReleaseConversationVm,
    releaseConversationVm: (url: string, convId: string) => {
      releases.push({ url, convId })
    }
  }))
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await mock.module('@/features/chat/chat-panel', () => realChatPanel)
  await mock.module('@/shared/lib/release-conversation-vm', () => realReleaseConversationVm)
  restoreDom?.()
})

beforeEach(() => {
  releases.length = 0
  sentPrompts.length = 0
  lastChatPanelProps = null
  loadCustomizationFixture()
})

afterEach(() => {
  resetCustomization()
})

describe('ChatWindow', () => {
  test('opens as a unified compact composer (no border-b), grows on first message, expands/restores in one click, and preserves the conversation', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { ChatWindow } = await import('./chat-window')

    let bootCalls = 0
    let closeCalls = 0
    const previousApi = window.api
    window.api = {
      getChatBoot: async () => {
        bootCalls += 1
        return boot
      }
    } as unknown as typeof window.api

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <ChatWindow
          open
          agentName="Pierre"
          url="https://pierre.test"
          onClose={() => {
            closeCalls += 1
          }}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })
    const frame = host.querySelector<HTMLElement>('[data-chat-window]')!
    frame.getBoundingClientRect = () => ({
      bottom: 208,
      height: 152,
      left: 312,
      right: 888,
      top: 56,
      width: 576,
      x: 312,
      y: 56,
      toJSON: () => {}
    })
    const panel = host.querySelector('[data-testid="chat-panel"]')
    expect(panel).not.toBeNull()
    expect(bootCalls).toBe(1)
    expect(frame.dataset['chatCompact']).toBe('true')
    expect(frame.className.split(/\s+/)).toContain('bg-control')
    expect(frame.className.split(/\s+/)).toContain('h-auto')
    expect(lastChatPanelProps?.['compactEmpty']).toBe(true)

    const moveHandle = host.querySelector<HTMLElement>('[aria-label^="Déplacer la conversation"]')
    expect(moveHandle?.className.split(/\s+/)).not.toContain('border-b')

    // Moving while compact moves position without locking height or breaking compact mode
    await act(async () => {
      moveHandle?.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'ArrowRight',
          bubbles: true
        })
      )
    })
    expect(frame.style.left).toBe('328px')
    expect(frame.style.height).toBe('')
    expect(frame.dataset['chatCompact']).toBe('true')

    // One-click expand fills viewport and hides resize zones; restoring keeps previous floating position
    const expandButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Agrandir la conversation"]'
    )
    expect(expandButton).not.toBeNull()
    await act(async () => expandButton?.click())
    expect(frame.dataset['chatExpanded']).toBe('true')
    expect(host.querySelectorAll('[data-chat-resize-direction]')).toHaveLength(0)
    expect(
      host.querySelector('[aria-label="Restaurer la taille de la conversation"]')
    ).not.toBeNull()

    const restoreButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Restaurer la taille de la conversation"]'
    )
    await act(async () => restoreButton?.click())
    expect(frame.dataset['chatExpanded']).toBeUndefined()
    expect(frame.style.left).toBe('328px')
    expect(
      [...host.querySelectorAll('[data-chat-resize-direction]')].map((node) =>
        node.getAttribute('data-chat-resize-direction')
      )
    ).toEqual(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'])

    // First message automatically grows the same card downward to full floating conversation height
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-trigger-first-message]')?.click()
    })
    expect(frame.dataset['chatCompact']).toBeUndefined()
    expect(frame.className.split(/\s+/)).toContain('bg-background')
    expect(frame.className).toContain('h-chat-window')
    expect(moveHandle?.className.split(/\s+/)).toContain('border-b')
    expect(lastChatPanelProps?.['compactEmpty']).toBe(false)

    // Keyboard resize locks custom size
    frame.getBoundingClientRect = () => ({
      bottom: 616,
      height: 576,
      left: 328,
      right: 904,
      top: 40,
      width: 576,
      x: 328,
      y: 40,
      toJSON: () => {}
    })
    await act(async () => {
      moveHandle?.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'ArrowRight',
          shiftKey: true,
          bubbles: true
        })
      )
    })
    expect(frame.style.width).toBe('592px')

    const close = host.querySelector<HTMLButtonElement>('[aria-label="Fermer la conversation"]')
    await act(async () => close?.click())
    expect(closeCalls).toBe(1)
    expect(releases).toEqual([])
    expect(host.querySelector('[data-testid="chat-panel"]')).toBe(panel)

    await act(async () => {
      root.render(
        <ChatWindow
          open={false}
          agentName="Pierre"
          url="https://pierre.test"
          onClose={() => {
            closeCalls += 1
          }}
        />
      )
    })
    expect(host.querySelector('[data-chat-window]')?.hasAttribute('hidden')).toBe(true)
    expect(releases).toEqual([])

    await act(async () => {
      root.render(
        <ChatWindow
          open
          agentName="Pierre"
          url="https://pierre.test"
          onClose={() => {
            closeCalls += 1
          }}
        />
      )
    })
    expect(bootCalls).toBe(1)
    expect(host.querySelector('[data-testid="chat-panel"]')).toBe(panel)

    await act(async () => root.unmount())
    expect(releases).toEqual([
      {
        url: 'https://pierre.test',
        convId: '00000000-0000-4000-8000-000000000001'
      }
    ])

    host.remove()
    window.api = previousApi
  })

  test('anchors exactly on the Home composer slot when on Home, or Spotlight top-center elsewhere', async () => {
    const { resolveChatWindowAnchor } = await import('./chat-window')
    const bounds = {
      minY: 40,
      viewportHeight: 800,
      viewportWidth: 1200
    }

    expect(
      resolveChatWindowAnchor(bounds, {
        left: 612,
        top: 56,
        width: 556,
        height: 128
      })
    ).toEqual({
      position: { x: 612, y: 56 },
      width: 556
    })

    expect(resolveChatWindowAnchor(bounds, null)).toEqual({
      position: { x: 312, y: 56 },
      width: 576
    })
  })

  test('dispatches a pending home prompt directly in floating conversation mode and consumes it', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { ChatWindow } = await import('./chat-window')

    const consumed: number[] = []
    const previousApi = window.api
    window.api = {
      getChatBoot: async () => boot
    } as unknown as typeof window.api

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <ChatWindow
          open
          agentName="Pierre"
          url="https://pierre.test"
          pendingPrompt={{
            id: 7,
            text: 'Synthétise le dossier',
            configId: null
          }}
          onConsumePrompt={(id) => consumed.push(id)}
          onClose={() => {}}
        />
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(sentPrompts).toEqual(['Synthétise le dossier'])
    expect(consumed).toEqual([7])
    expect(
      host.querySelector<HTMLElement>('[data-chat-window]')?.dataset['chatCompact']
    ).toBeUndefined()

    await act(async () => root.unmount())
    host.remove()
    window.api = previousApi
  })

  test('switches to the home profile before sending the prompt', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { ChatWindow } = await import('./chat-window')

    const consumed: number[] = []
    const requested: Array<string | undefined> = []
    const previousApi = window.api
    window.api = {
      getChatBoot: async (params: { config?: string }) => {
        requested.push(params.config)
        return {
          ...boot,
          configId: params.config ?? boot.configId,
          convId: params.config ? '00000000-0000-4000-8000-000000000099' : boot.convId
        }
      }
    } as unknown as typeof window.api

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    await act(async () => {
      root.render(
        <ChatWindow
          open
          agentName="Pierre"
          url="https://pierre.test"
          pendingPrompt={{ id: 8, text: 'Bonjour', configId: 'astreinte' }}
          onConsumePrompt={(id) => consumed.push(id)}
          onClose={() => {}}
        />
      )
      for (let step = 0; step < 6; step += 1) await Promise.resolve()
    })

    expect(requested).toEqual([undefined, 'astreinte'])
    expect(sentPrompts).toEqual(['Bonjour'])
    expect(consumed).toEqual([8])

    await act(async () => root.unmount())
    host.remove()
    window.api = previousApi
  })

  test('clamps the whole reduced frame and expanded frame inside the viewport', async () => {
    const { clampChatWindowGeometry, clampChatWindowPosition, expandedChatWindowGeometry } =
      await import('./chat-window')
    const bounds = {
      minY: 40,
      viewportHeight: 800,
      viewportWidth: 1200
    }

    expect(
      clampChatWindowPosition({ x: -10, y: 900 }, { width: 576, height: 152 }, bounds)
    ).toEqual({ x: 8, y: 640 })
    expect(expandedChatWindowGeometry(bounds)).toEqual({
      position: { x: 8, y: 40 },
      size: { width: 1184, height: 752 }
    })
    expect(
      clampChatWindowGeometry(
        { position: { x: -100, y: -100 }, size: { width: 100, height: 100 } },
        bounds
      )
    ).toEqual({ position: { x: 8, y: 40 }, size: { width: 320, height: 320 } })
    expect(
      clampChatWindowGeometry(
        { position: { x: 2000, y: 2000 }, size: { width: 500, height: 600 } },
        bounds
      )
    ).toEqual({
      position: { x: 692, y: 192 },
      size: { width: 500, height: 600 }
    })
    expect(
      clampChatWindowGeometry(
        { position: { x: 0, y: 0 }, size: { width: 2000, height: 2000 } },
        bounds
      )
    ).toEqual({
      position: { x: 8, y: 40 },
      size: { width: 1184, height: 752 }
    })
  })

  test('resizes from every invisible edge and corner while keeping the opposite edge fixed', async () => {
    const { resizeChatWindowGeometry } = await import('./chat-window')
    const geometry = {
      position: { x: 100, y: 100 },
      size: { width: 400, height: 400 }
    }
    const bounds = {
      minY: 40,
      viewportHeight: 800,
      viewportWidth: 1200
    }

    expect(resizeChatWindowGeometry(geometry, 'n', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 100, y: 130 },
      size: { width: 400, height: 370 }
    })
    expect(resizeChatWindowGeometry(geometry, 'ne', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 100, y: 130 },
      size: { width: 420, height: 370 }
    })
    expect(resizeChatWindowGeometry(geometry, 'e', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 100, y: 100 },
      size: { width: 420, height: 400 }
    })
    expect(resizeChatWindowGeometry(geometry, 'se', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 100, y: 100 },
      size: { width: 420, height: 430 }
    })
    expect(resizeChatWindowGeometry(geometry, 's', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 100, y: 100 },
      size: { width: 400, height: 430 }
    })
    expect(resizeChatWindowGeometry(geometry, 'sw', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 120, y: 100 },
      size: { width: 380, height: 430 }
    })
    expect(resizeChatWindowGeometry(geometry, 'w', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 120, y: 100 },
      size: { width: 380, height: 400 }
    })
    expect(resizeChatWindowGeometry(geometry, 'nw', { x: 20, y: 30 }, bounds)).toEqual({
      position: { x: 120, y: 130 },
      size: { width: 380, height: 370 }
    })
  })
})

describe('chat boot failures', () => {
  test('shows the existing error when the first boot rejects', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { ChatWindow } = await import('./chat-window')
    window.api = {
      getChatBoot: async () => {
        throw new Error('boot down')
      }
    } as unknown as typeof window.api
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <ChatWindow open agentName="Pierre" url="https://pierre.test" onClose={() => {}} />
      )
      await Promise.resolve()
    })
    expect(host.textContent).toContain('Impossible de charger le chatbot.')
    await act(async () => root.unmount())
    host.remove()
  })

  test('restores the stopped thread when switching profile fails', async () => {
    const { switchChatProfile } = await import('./desktop-chat-body')
    let restored = 0
    window.api = {
      getChatBoot: async () => {
        throw new Error('profile down')
      }
    } as unknown as typeof window.api
    const next = await switchChatProfile('https://pierre.test', boot, 'private', {
      focus() {},
      sendPrompt() {},
      stop() {},
      clearMessages() {},
      resetAfterAbortedStop() {
        restored += 1
      }
    })
    expect(next).toBeNull()
    expect(restored).toBe(1)
    expect(releases).toEqual([{ url: 'https://pierre.test', convId: boot.convId }])
  })
})
