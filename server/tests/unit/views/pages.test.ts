import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'

import type { ChatbotConfig } from '../../../utils/_schema'
import { CHAT_CSS, CHAT_JS, readChatWebEntry, widgetAssets } from '../../../views/assets'
import { chatPage } from '../../../views/chat'
import { emptyPage } from '../../../views/empty'

const defaultConfig: ChatbotConfig = {
  id: 'default',
  display: 'PIERRE',
  capabilities: ['knowledge:reference', 'knowledge:public'],
  trace: 'none',
  attachments: false,
  greetings: ['Bonjour'],
  examples: ['Question'],
  disclaimer: 'Vérifier.'
}

const HASHED_JS = /^\/assets\/dist\/js\/.+-[A-Za-z0-9_-]{8,}\.js$/
const HASHED_CSS = /^\/assets\/dist\/css\/.+-[A-Za-z0-9_-]{8,}\.css$/
const STAMPED_ASSET = /\.\d{13}\.(?:js|css)/

async function render(page: ReturnType<typeof chatPage>) {
  return String(await page)
}

describe('chat web assets', () => {
  it('resolves content-hashed files from the chat manifest', () => {
    const entry = readChatWebEntry()
    expect(entry.jsHref).toMatch(HASHED_JS)
    expect(entry.cssHref).toMatch(HASHED_CSS)
    expect(entry.jsHref).toBe(CHAT_JS)
    expect(entry.cssHref).toBe(CHAT_CSS)
    expect(existsSync(entry.jsPath)).toBe(true)
    expect(existsSync(entry.cssPath)).toBe(true)
  })
})

describe('pages', () => {
  it('serves the public chat shell without a build stamp', async () => {
    const html = await render(chatPage({ active_config: defaultConfig }))
    expect(html).toContain(`href="${CHAT_CSS}"`)
    expect(html).toContain(`src="${CHAT_JS}"`)
    expect(html).toContain('id="pierre-data"')
    expect(html).not.toContain('dataParam')
    expect(html).toContain('id="root"')
    expect(html).not.toContain('id="pierre-embed-modal"')
    expect(html).not.toContain(widgetAssets.embedJs)
    expect(html).not.toMatch(STAMPED_ASSET)
  })

  it('wraps the same chat in the embed modal chrome', async () => {
    const html = await render(chatPage({ active_config: defaultConfig, embed: true }))
    expect(html).toContain(widgetAssets.embedJs)
    expect(html).toContain(widgetAssets.frameCss)
    expect(html).toContain(widgetAssets.modalCss)
    expect(html).toContain('id="pierre-embed-modal"')
    expect(html.indexOf('id="pierre-embed-modal-chat"')).toBeLessThan(html.indexOf('id="root"'))
    expect(html).not.toMatch(STAMPED_ASSET)
  })

  it('keeps the empty page CSS-only', async () => {
    const html = await render(emptyPage())
    expect(html).toContain('<title>Accès réservé</title>')
    expect(html).toContain('/assets/404.svg')
    expect(html).toContain(`href="${CHAT_CSS}"`)
    expect(html).not.toContain(CHAT_JS)
    expect(html).not.toContain('id="pierre-data"')
    expect(html).not.toMatch(/<body[^>]*>[\s\S]*Rien ici/)
    expect(html).not.toMatch(STAMPED_ASSET)
  })
})
