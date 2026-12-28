import { afterEach, describe, expect, it } from 'bun:test'

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { ChatTransport } from '@/features/chat/lib/chat-transport'

import { useChatSession } from './use-chat-session'

const roots: Root[] = []
afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop()!
    act(() => root.unmount())
  }
  document.body.innerHTML = ''
})

const CONFIG = { configId: 'default', convId: 'conv-1' }

describe('useChatSession', () => {
  it('streams assistant text deltas to ready state and resets cleanly', async () => {
    const transport: ChatTransport = {
      async stream(_req, onEvent) {
        onEvent({ type: 'text_delta', contentIndex: 0, delta: 'Bonjour ' })
        onEvent({ type: 'text_delta', contentIndex: 0, delta: 'locataire' })
        onEvent({ type: 'stream_end' })
      },
      async submitQuestionnaire() {
        return true
      }
    }

    let latest!: ReturnType<typeof useChatSession>
    function Harness() {
      const session = useChatSession(CONFIG, transport)
      useEffect(() => {
        latest = session
      })
      return null
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push(root)

    await act(async () => {
      root.render(<Harness />)
    })

    await act(async () => {
      await latest.sendMessage('Salut')
    })

    expect(latest.status).toBe('ready')
    expect(latest.messages).toHaveLength(2)
    expect(latest.messages[0]?.role).toBe('user')
    expect(latest.messages[1]?.role).toBe('assistant')
    const textPart = latest.messages[1]?.parts.find((p) => p.type === 'text')
    expect(textPart?.type === 'text' && textPart.text).toBe('Bonjour locataire')

    await act(async () => {
      latest.clearMessages()
    })
    expect(latest.messages).toHaveLength(0)
    expect(latest.status).toBe('ready')
  })

  it('transitions to stopped when stop() aborts an in-flight stream', async () => {
    let aborted = false
    let resolveStream!: () => void
    const transport: ChatTransport = {
      stream(_req, _onEvent, signal) {
        signal.addEventListener('abort', () => {
          aborted = true
          resolveStream()
        })
        return new Promise<void>((resolve) => {
          resolveStream = resolve
        })
      },
      async submitQuestionnaire() {
        return true
      }
    }

    let latest!: ReturnType<typeof useChatSession>
    function Harness() {
      const session = useChatSession(CONFIG, transport)
      useEffect(() => {
        latest = session
      })
      return null
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push(root)

    await act(async () => {
      root.render(<Harness />)
    })

    let sendPromise!: Promise<void>
    await act(async () => {
      sendPromise = latest.sendMessage('Question longue')
    })
    await act(async () => {
      latest.stop()
      await sendPromise
    })

    expect(aborted).toBe(true)
    expect(latest.status).toBe('stopped')
  })
})
