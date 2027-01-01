import { describe, expect, it } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'

import { startRenderer } from './dev'

const REFRESH = /reactRefresh|hmr\.reactRefreshAccept|\$RefreshReg\$/

async function collectScripts(page: URL, html: string): Promise<string> {
  const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].flatMap((match) =>
    match[1] ? [match[1]] : []
  )
  const queue = srcs.map((src) => new URL(src, page).href)
  const seen = new Set<string>()
  let text = html
  while (queue.length > 0 && seen.size < 80) {
    const url = queue.shift()
    if (!url || seen.has(url) || url.split('?')[0]?.endsWith('.css')) continue
    seen.add(url)
    const response = await fetch(url)
    if (!response.ok) continue
    const body = await response.text()
    text += `\n${body}`
    for (const match of body.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const spec = match[1]
      if (!spec || (!spec.startsWith('.') && !spec.startsWith('/'))) continue
      queue.push(new URL(spec, url).href)
    }
  }
  return text
}

describe('renderer dev server', () => {
  it('serves both pages with fast refresh and compiled stylesheets', async () => {
    const server = await startRenderer()
    try {
      const indexResponse = await fetch(new URL('/', server.url))
      const mascotResponse = await fetch(new URL('/mascot.html', server.url))
      expect(indexResponse.status).toBe(200)
      expect(mascotResponse.status).toBe(200)
      const indexHtml = await indexResponse.text()
      const mascotHtml = await mascotResponse.text()
      expect(mascotHtml).toContain('<script')
      const source = await collectScripts(new URL('/', server.url), indexHtml)
      expect(source).toMatch(REFRESH)
      const stylesheets = [...new Set(source.match(/\.\/assets\/[^"'\\\s]+\.css/g) ?? [])]
      expect(stylesheets.length).toBeGreaterThan(0)
      const bodies = await Promise.all(
        stylesheets.map(async (href) => {
          const css = await fetch(new URL(href, server.url))
          expect(css.status).toBe(200)
          return css.text()
        })
      )
      expect(bodies.some((css) => css.includes('--font-sans'))).toBe(true)
    } finally {
      await server.stop(true)
    }
  }, 120_000)

  it('serves classes added after startup, which the bundled stylesheet misses', async () => {
    const server = await startRenderer()
    const probe = join(import.meta.dir, 'src/dev-stylesheet-probe.ts')
    // Composée ici pour que Tailwind ne la lise pas dans ce test.
    const size = `${1000 + 237}px`
    try {
      const html = await (await fetch(server.url)).text()
      expect(await collectScripts(server.url, html)).toContain('/styles/globals.css')
      const stylesheet = new URL('/styles/globals.css', server.url)
      expect(await (await fetch(stylesheet)).text()).not.toContain(size)
      await Bun.write(probe, `export const PROBE = 'pt-[${size}]'\n`)
      const response = await fetch(stylesheet)
      expect(response.headers.get('content-type')).toBe('text/css')
      expect(await response.text()).toContain(size)
      expect((await fetch(new URL('/styles/absent.css', server.url))).status).toBe(404)
    } finally {
      await rm(probe, { force: true })
      await server.stop(true)
    }
  }, 120_000)
})
