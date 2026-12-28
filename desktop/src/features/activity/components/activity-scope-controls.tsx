import { loginFromEmail } from '@pierre/shared/activities'
import type { OrgUser } from '@pierre/shared/users'
import { Users } from 'lucide-react'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import { OrgUserListItem } from '@/shared/components/org-user-list-item'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger
} from '@/shared/components/ui/popover'
import { useOrgUsers } from '@/shared/hooks/use-org-users'

type ScopeProps = {
  feed: ActivityFeedApi
  url: string | undefined
  userLogin: string
}

export function activityAuthorKey(s: string) {
  const login = loginFromEmail(s)
  return login ? `@${login}` : ''
}
export function followedPeopleCount(
  feed: Pick<ActivityFeedApi, 'showOwnActivity' | 'followedActivityAuthors'>,
  userLogin: string
) {
  return (
    Number(feed.showOwnActivity) +
    feed.followedActivityAuthors.filter((a) => a !== activityAuthorKey(userLogin)).length
  )
}

function isOwn(u: OrgUser, login: string) {
  const k = login.trim().toLowerCase()
  return u.email.trim().toLowerCase() === k || u.login.trim().toLowerCase() === k
}

export function ActivityFollowList({ feed, url, userLogin }: ScopeProps) {
  const { users, loading } = useOrgUsers(url)
  const ownAuthor = activityAuthorKey(userLogin)
  const ownUser = users.find((u) => isOwn(u, userLogin))
  const collabs = users
    .filter((u) => !isOwn(u, userLogin))
    .toSorted((a, b) => a.displayName.localeCompare(b.displayName, 'fr'))
  const followed = new Set(feed.followedActivityAuthors)

  function toggleCollab(author: string, checked: boolean) {
    const next = new Set(feed.followedActivityAuthors.filter((e) => e !== ownAuthor))
    if (checked) next.add(author)
    else next.delete(author)
    void feed.setFollowedActivityAuthors([...next].toSorted())
  }

  function row(
    key: string,
    checked: boolean,
    label: string,
    onToggle: (c: boolean) => void,
    user?: OrgUser
  ) {
    return (
      <label
        key={key}
        className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-2 py-2"
      >
        <Checkbox checked={checked} onCheckedChange={(n) => onToggle(n)} aria-label={label} />
        {user ? (
          <OrgUserListItem user={user} className="min-w-0 flex-1" />
        ) : (
          <OrgUserListItem name="Vous" login={userLogin} className="min-w-0 flex-1" />
        )}
      </label>
    )
  }

  return (
    <div className="flex flex-col px-2">
      {row(
        '__self__',
        feed.showOwnActivity,
        ownUser ? `Suivre ${ownUser.displayName}` : 'Suivre vos activités',
        (c) => void feed.setShowOwnActivity(c),
        ownUser
      )}
      {collabs.map((u) => {
        const a = activityAuthorKey(u.email)
        return row(
          u.login,
          followed.has(a),
          `Suivre ${u.displayName}`,
          (c) => toggleCollab(a, c),
          u
        )
      })}
      {!loading && !collabs.length ? (
        <p className="text-muted-foreground px-2 py-2 text-sm leading-5">
          Aucun collaborateur disponible.
        </p>
      ) : null}
    </div>
  )
}

export function ActivityScopeControls(p: ScopeProps) {
  const n = followedPeopleCount(p.feed, p.userLogin)
  const trigger = (
    <Button type="button" variant="outline" size="sm">
      <Users data-icon="inline-start" aria-hidden />
      {n > 0 ? `${n} ${n > 1 ? 'suivis' : 'suivi'}` : 'Suivre'}
    </Button>
  )
  return (
    <Popover>
      <PopoverTrigger render={trigger} />
      <PopoverContent align="end" side="bottom" className="max-h-80 overflow-y-auto">
        <PopoverHeader>
          <PopoverTitle>Qui suivre</PopoverTitle>
        </PopoverHeader>
        <ActivityFollowList {...p} />
      </PopoverContent>
    </Popover>
  )
}
