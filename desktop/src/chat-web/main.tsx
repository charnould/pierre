import './theme.css'
import type { ChatBoot } from '@pierre/shared/chat'
import { createRoot } from 'react-dom/client'

import { ChatPanel } from '@/features/chat/chat-panel'
import { createHttpChatTransport } from '@/features/chat/lib/http-chat-transport'

document.documentElement.dataset['chatChrome'] = 'public'
const root = document.getElementById('root')
if (root) {
  const raw = document.getElementById('pierre-data')?.textContent
  if (!raw) throw new Error('Missing #pierre-data script tag')
  const boot = JSON.parse(raw) as ChatBoot
  createRoot(root).render(
    <ChatPanel
      arrival
      boot={boot}
      transport={createHttpChatTransport()}
      scroll={boot.embed ? 'panel' : 'window'}
    />
  )
}
