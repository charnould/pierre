import { loginFromEmail } from '@pierre/shared/activities'
import { isDesktopAgentIdentity } from '@pierre/shared/agent-identity'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { formatMentionDisplay, splitTextWithMentions } from '@/shared/lib/activities/mentions'
import { cn } from '@/shared/lib/utils'

export function MentionText(p: {
  text: string
  className?: string
  inline?: boolean
  mentionVariant?: 'badge' | 'inline' | 'activity' | 'activityRecipient'
  compact?: boolean
  omitLogins?: readonly string[]
}) {
  const agent = useAgentIdentity()
  const variant = p.mentionVariant ?? 'badge'
  const Tag = p.inline ? 'span' : 'p'
  const omitted = new Set((p.omitLogins ?? []).map(loginFromEmail).filter(Boolean))
  const isActivity = variant === 'activity' || variant === 'activityRecipient'

  return (
    <Tag
      className={cn(
        !p.inline && 'text-xs leading-relaxed text-balance',
        !isActivity && !p.inline && 'text-muted-foreground',
        p.className
      )}
    >
      {splitTextWithMentions(p.text).map((part, index) => {
        if (part.type !== 'mention') return <span key={`text-${index}`}>{part.value}</span>
        if (omitted.has(loginFromEmail(part.value))) return null
        if (variant === 'inline') {
          const name = isDesktopAgentIdentity(part.value, agent.name)
            ? agent.name
            : formatMentionDisplay(part.value)
          return (
            <span
              key={`${part.value}-${index}`}
              className="text-primary font-medium whitespace-nowrap"
            >
              {name}
            </span>
          )
        }
        return (
          <CollaboratorChip
            key={`${part.value}-${index}`}
            identity={part.value}
            compact={p.compact}
            className={isActivity ? 'me-0.5 first:ms-0' : 'mx-0.5'}
          />
        )
      })}
    </Tag>
  )
}
