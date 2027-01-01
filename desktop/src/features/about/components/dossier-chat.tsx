import type { ChatBoot } from '@pierre/shared/chat'
import { useEffect, useState } from 'react'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { ChatPanel } from '@/features/chat/chat-panel'
import { createWorkflowChatTransport } from '@/features/chat/lib/workflow-chat-transport'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'

const EXAMPLES = [
  'Prépare mon rendez-vous',
  'Rédige une note pour une commission',
  'Fais le point pour une passation'
]

/** Un fil par dossier : monter avec une `key` propre au dossier. Démonter libère la session IA. */
export function DossierChat(p: {
  url: string
  payload: { id_bail: string } | { id_lot: string }
  hasOtherLeases: boolean
}) {
  const agent = useAgentIdentity()
  const [convId] = useState(() => crypto.randomUUID())
  const [transport] = useState(() => createWorkflowChatTransport(p.url, p.payload))
  useEffect(() => () => releaseConversationVm(p.url, convId), [p.url, convId])

  const boot: ChatBoot = {
    convId,
    configId: 'about',
    greetings: [],
    disclaimer: null,
    examples: p.hasOtherLeases ? [...EXAMPLES, 'Fais le point sur tous ses baux'] : EXAMPLES,
    displayableConfigs: [],
    trace: 'collapsed',
    attachments: false,
    embed: true
  }
  return (
    <section
      aria-label={agent.name}
      className="border-border bg-background flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border"
    >
      <div className="border-border/60 flex h-10 shrink-0 items-center border-b px-3 text-sm leading-5 font-medium">
        {agent.name}
      </div>
      <ChatPanel
        boot={boot}
        transport={transport}
        composerAppearance="form"
        placeholder="Posez une question sur ce dossier"
        copyable
      />
    </section>
  )
}
