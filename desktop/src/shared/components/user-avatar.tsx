import { useState } from 'react'

import { Avatar, AvatarFallback, AvatarImage, type AvatarSize } from '@/shared/components/ui/avatar'
import { avatarInitials } from '@/shared/lib/avatar/initials'

export function UserAvatar({
  photoUrl,
  name,
  login,
  size = 'default',
  className
}: {
  photoUrl?: string | null
  name: string
  login: string
  size?: AvatarSize
  className?: string
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const src = photoUrl && failedUrl !== photoUrl ? photoUrl : null
  return (
    <Avatar size={size} className={className}>
      {src ? <AvatarImage src={src} alt="" onError={() => setFailedUrl(photoUrl ?? null)} /> : null}
      <AvatarFallback tone="user-initials">
        <span aria-hidden>{avatarInitials(login)}</span>
        <span className="sr-only">{name}</span>
      </AvatarFallback>
    </Avatar>
  )
}
