import { isDesktopAgentIdentity } from '@pierre/shared/agent-identity'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { AgentAvatar } from '@/shared/components/timeline/timeline-actor-avatar'
import { Badge } from '@/shared/components/ui/badge'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { formatMentionDisplay } from '@/shared/lib/activities/mentions'
import { cn } from '@/shared/lib/utils'

export function CollaboratorChip(p: {
  identity: string
  compact?: boolean
  title?: string
  className?: string
}) {
  const agent = useAgentIdentity()
  const isAgent = isDesktopAgentIdentity(p.identity, agent.name)
  const avatar = useUserAvatar(isAgent ? undefined : p.identity)
  const name = isAgent ? agent.name : formatMentionDisplay(p.identity)

  return (
    <Badge
      variant="secondary"
      size="chip"
      compact={p.compact}
      title={p.title}
      className={cn('max-w-full min-w-0 overflow-hidden align-middle', p.className)}
    >
      {isAgent ? (
        <AgentAvatar size="xs" className="aspect-square size-4! shrink-0" />
      ) : (
        <UserAvatar
          photoUrl={avatar}
          name={name}
          login={p.identity}
          size="sm"
          className="aspect-square size-4! shrink-0"
        />
      )}
      <span className="truncate">{name}</span>
    </Badge>
  )
}
