import { BookMarked, Globe, Home, type LucideIcon, UserPlus } from 'lucide-react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { MascotSvg } from '@/mascot/mascot-svg'
import { Avatar, AvatarFallback, type AvatarSize } from '@/shared/components/ui/avatar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { resolveOrgUserByLoginOrEmail } from '@/shared/lib/org-users-cache'
import type {
  ParsedActivityAuthor,
  TimelineActorKind
} from '@/shared/lib/timeline/parse-activity-author'
import { resolveMascotSettings } from '@/shared/lib/ui-settings/schema'
import { cn } from '@/shared/lib/utils'

const PIERRE_KINDS = new Set<TimelineActorKind>(['agent', 'automation', 'intake', 'system'])
const KIND_ICONS: Partial<Record<TimelineActorKind, LucideIcon>> = {
  database: BookMarked,
  tenant: Home,
  external: Globe,
  candidate: UserPlus
}

export function actorDisplayName(actor: ParsedActivityAuthor): string {
  if (actor.kind === 'user' || actor.kind === 'unknown') {
    const org = resolveOrgUserByLoginOrEmail(actor.id || actor.label)
    if (org?.displayName?.trim()) return org.displayName.trim()
    if (org?.email) return org.email
  }
  return actor.label.trim() || actor.id.trim() || 'Inconnu'
}

export function AgentAvatar(p: { size?: AvatarSize; className?: string }) {
  const color = resolveMascotSettings(useResolvedUiSettings()).color
  return (
    <Avatar size={p.size ?? 'default'} className={p.className}>
      <MascotSvg shape="cercle" color={color} fit="body" className="size-full" />
    </Avatar>
  )
}

export function TimelineActorAvatar(p: {
  actor: ParsedActivityAuthor
  className?: string
  size?: AvatarSize
}) {
  const size = p.size ?? 'default'
  const Icon = KIND_ICONS[p.actor.kind]
  const login = p.actor.kind === 'user' || p.actor.kind === 'unknown' ? p.actor.id : undefined
  const avatar = useUserAvatar(login)
  const name = actorDisplayName(p.actor)
  const hit =
    size === 'lg' ? 'size-10' : size === 'sm' ? 'size-6' : size === 'xs' ? 'size-4' : 'size-8'
  const iconCls = size === 'xs' ? 'size-2.5' : size === 'sm' ? 'size-3' : 'size-4'
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              'focus-visible:ring-ring/40 inline-flex shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-1',
              hit,
              p.className
            )}
          />
        }
        aria-label={name}
      >
        {PIERRE_KINDS.has(p.actor.kind) ? (
          <AgentAvatar size={size} className={p.className} />
        ) : login ? (
          <UserAvatar
            photoUrl={avatar}
            name={name}
            login={login}
            size={size}
            className={p.className}
          />
        ) : (
          <Avatar size={size} className={p.className}>
            <AvatarFallback>{Icon && <Icon className={iconCls} aria-hidden />}</AvatarFallback>
          </Avatar>
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{name}</TooltipContent>
    </Tooltip>
  )
}
