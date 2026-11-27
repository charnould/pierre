import { afterEach, describe, expect, test } from 'bun:test'

import { mockServerApi } from '@test/dom-harness'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { useKnowledgeCatalog } from './useKnowledgeCatalog'

const realSetInterval = window.setInterval
const realClearInterval = window.clearInterval

async function mount(status: 'queued' | 'running' | 'succeeded') {
  const delays: number[] = []
  window.setInterval = ((fn: TimerHandler, delay?: number) => {
    delays.push(delay ?? 0)
    return delays.length
  }) as typeof window.setInterval
  window.clearInterval = (() => {}) as typeof window.clearInterval
  const restore = mockServerApi({
    getAdminKnowledge: async () =>
      ({
        data: { sources: [], lastBuild: { id: 'build-1', status } }
      }) as never,
    getKnowledgeBuilds: async () => ({ data: { builds: [] } })
  })

  function Probe() {
    useKnowledgeCatalog('https://pierre.test')
    return null
  }

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => {
      root.render(<Probe />)
      await Promise.resolve()
    })
    await act(async () => root.unmount())
    host.remove()
    return delays
  } finally {
    restore()
  }
}

describe('useKnowledgeCatalog polling', () => {
  afterEach(() => {
    window.setInterval = realSetInterval
    window.clearInterval = realClearInterval
  })

  test('does not poll while the encyclopedia is idle', async () => {
    expect(await mount('succeeded')).toEqual([])
  })

  test('polls every 1.5 seconds while a build is running', async () => {
    expect(await mount('running')).toEqual([1_500])
  })
})
