import type { Context } from 'hono'
import { Hono } from 'hono'

import { isDefaultChatbotConfig } from '../utils/_schema'
import { ChatbotConfigError, loadChatbotConfig } from '../utils/chatbot-config'
import { chatPage } from '../views/chat'
import { emptyPage } from '../views/empty'

async function getHome(c: Context) {
  try {
    const config = await loadChatbotConfig('default')
    if (!isDefaultChatbotConfig(config)) {
      return c.html(emptyPage(), 404)
    }
    return c.html(chatPage({ active_config: config }))
  } catch (error) {
    if (!(error instanceof ChatbotConfigError))
      console.error('Error loading public chatbot:', error)
    return c.html(emptyPage(), 404)
  }
}

export async function getEmbed(c: Context) {
  const dest = c.req.header('sec-fetch-dest')
  if (dest !== 'iframe' && !(dest == null && Boolean(c.req.query('host')))) return c.redirect('/')

  try {
    const config = await loadChatbotConfig('default')
    if (!isDefaultChatbotConfig(config)) {
      return c.html(emptyPage(), 404)
    }
    return c.html(chatPage({ active_config: config, embed: true }))
  } catch (error) {
    if (!(error instanceof ChatbotConfigError)) console.error('Error loading embed chatbot:', error)
    return c.html(emptyPage(), 404)
  }
}

export const publicRoutes = new Hono()

publicRoutes.get('/', getHome)
publicRoutes.get('/embed', getEmbed)
