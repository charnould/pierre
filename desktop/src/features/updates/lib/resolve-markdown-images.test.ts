import { describe, expect, test } from 'bun:test'

import { resolveMarkdownImages, updateAssetUrl } from './github-updates'

describe('resolveMarkdownImages', () => {
  test('rewrites relative image paths to github raw urls', () => {
    const markdown = '![screenshot](./desktop-screenshot.png)'
    const slug = '2026-05-from-rag-to-sqlite-and-harness-(EN)'

    expect(resolveMarkdownImages(markdown, slug)).toBe(
      `![screenshot](${updateAssetUrl(slug, 'desktop-screenshot.png')})`
    )
  })
})
