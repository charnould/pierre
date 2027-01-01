import { afterEach, describe, expect, test } from 'bun:test'

import type { TimelineResponse } from '@pierre/shared/timeline'

import { serverApi } from '@/shared/api'
import {
  invalidateInspectorTimeline,
  prefetchInspectorTimeline
} from '@/shared/hooks/use-inspector-timeline'

const originalGetTimeline = serverApi.getTimeline

function sampleTimeline(leaseId: string): TimelineResponse {
  return {
    bail: { id_bail: leaseId, id_client: 'CLI-1' },
    evenements: [],
    autres_baux: []
  } as unknown as TimelineResponse
}

describe('inspector timeline LRU cache', () => {
  afterEach(() => {
    serverApi.getTimeline = originalGetTimeline
    invalidateInspectorTimeline()
  })

  test('caches fetched timelines and skips duplicate requests', async () => {
    let calls = 0
    serverApi.getTimeline = async (params) => {
      calls += 1
      return sampleTimeline(params.id_bail ?? 'UNKNOWN')
    }

    const first = await prefetchInspectorTimeline({
      url: 'https://pierre.test',
      leaseId: 'BAIL-1'
    })
    const second = await prefetchInspectorTimeline({
      url: 'https://pierre.test',
      leaseId: 'BAIL-1'
    })

    expect(calls).toBe(1)
    expect(first?.bail?.id_bail).toBe('BAIL-1')
    expect(second).toBe(first)
  })

  test('invalidates entries scoped by server URL', async () => {
    let calls = 0
    serverApi.getTimeline = async (params) => {
      calls += 1
      return sampleTimeline(params.id_bail ?? 'UNKNOWN')
    }

    await prefetchInspectorTimeline({
      url: 'https://a.test',
      leaseId: 'BAIL-1'
    })
    await prefetchInspectorTimeline({
      url: 'https://b.test',
      leaseId: 'BAIL-1'
    })
    expect(calls).toBe(2)

    invalidateInspectorTimeline('https://a.test')
    await prefetchInspectorTimeline({
      url: 'https://a.test',
      leaseId: 'BAIL-1'
    })
    await prefetchInspectorTimeline({
      url: 'https://b.test',
      leaseId: 'BAIL-1'
    })
    expect(calls).toBe(3)
  })

  test('evicts the least recently used entry beyond 24 cached timelines', async () => {
    let calls = 0
    serverApi.getTimeline = async (params) => {
      calls += 1
      return sampleTimeline(params.id_bail ?? 'UNKNOWN')
    }

    for (let i = 1; i <= 25; i += 1) {
      await prefetchInspectorTimeline({
        url: 'https://pierre.test',
        leaseId: `BAIL-${i}`
      })
    }
    expect(calls).toBe(25)

    // BAIL-25 is still cached
    await prefetchInspectorTimeline({
      url: 'https://pierre.test',
      leaseId: 'BAIL-25'
    })
    expect(calls).toBe(25)

    // BAIL-1 was evicted when BAIL-25 arrived
    await prefetchInspectorTimeline({
      url: 'https://pierre.test',
      leaseId: 'BAIL-1'
    })
    expect(calls).toBe(26)
  })
})
