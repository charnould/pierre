import { afterEach, describe, expect, test } from 'bun:test'

import {
  clearUpdatesCache,
  fetchUpdateMarkdown,
  fetchUpdatesIndex,
  parseUpdatesIndex
} from './github-updates'
import { DOCS_BASE_URL, updateMarkdownUrl, updatesIndexUrl } from './updates-urls'

describe('parseUpdatesIndex', () => {
  test('parses and sorts changelog entries newest first', () => {
    const entries = parseUpdatesIndex([
      { slug: 'b', title: 'B', date: '2026-01-01' },
      { slug: 'a', title: 'A', date: '2026-05-12' }
    ])

    expect(entries.map((e) => e.slug)).toEqual(['a', 'b'])
  })

  test('ignores invalid items and non-array payloads', () => {
    expect(parseUpdatesIndex({ not: 'an array' })).toEqual([])
    expect(parseUpdatesIndex([{ slug: 'only-slug' }, null])).toEqual([])
  })
})

describe('updatesIndexUrl', () => {
  test('points at the static changelog.json on the docs site', () => {
    expect(updatesIndexUrl()).toBe(`${DOCS_BASE_URL}/changelog.json`)
  })
})

describe('updateMarkdownUrl', () => {
  test('points at the raw changelog markdown on the docs site', () => {
    expect(updateMarkdownUrl('2026-11-01-desktop-alpha')).toBe(
      `${DOCS_BASE_URL}/changelog/2026-11-01-desktop-alpha.md`
    )
  })
})

describe('fetchUpdatesIndex', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    clearUpdatesCache()
  })

  test('loads and caches changelog entries', async () => {
    let calls = 0
    globalThis.fetch = (async () => {
      calls += 1
      return new Response(JSON.stringify([{ slug: 'a', title: 'A', date: '2026-05-12' }]), {
        status: 200
      })
    }) as unknown as typeof fetch

    const first = await fetchUpdatesIndex()
    const second = await fetchUpdatesIndex()

    expect(first).toEqual([{ slug: 'a', title: 'A', date: '2026-05-12' }])
    expect(second).toEqual(first)
    expect(calls).toBe(1)
  })
})

describe('fetchUpdateMarkdown', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    clearUpdatesCache()
  })

  test('returns stripped markdown without leading h1', async () => {
    globalThis.fetch = (async () =>
      new Response(
        `# Hello

**bold** and [link](https://example.com)`,
        { status: 200 }
      )) as unknown as typeof fetch

    const markdown = await fetchUpdateMarkdown('hello-world')

    expect(markdown).toContain('**bold**')
    expect(markdown).toContain('[link](https://example.com)')
    expect(markdown).not.toContain('# Hello')
  })
})
