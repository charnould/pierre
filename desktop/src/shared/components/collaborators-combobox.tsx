import type { OrgUser } from '@pierre/shared/users'
import { Fragment } from 'react'

import { OrgUserListItem } from '@/shared/components/org-user-list-item'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor
} from '@/shared/components/ui/combobox'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { collaboratorSearchLabel, orgUserListName } from '@/shared/lib/org-user-list-item'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'

type CollaboratorIdentity = Pick<OrgUser, 'login' | 'email'>

function collaboratorValueKey(user: CollaboratorIdentity): string {
  return (user.email || user.login).trim().toLowerCase()
}

function indexCollaborators<T extends CollaboratorIdentity>(users: readonly T[]): Map<string, T> {
  const byKey = new Map<string, T>()
  const loginCounts = new Map<string, number>()
  for (const user of users) {
    const login = user.login.trim().toLowerCase()
    if (login) loginCounts.set(login, (loginCounts.get(login) ?? 0) + 1)
  }
  for (const user of users) {
    if (user.email) byKey.set(user.email.trim().toLowerCase(), user)
    const login = user.login.trim().toLowerCase()
    if (login && loginCounts.get(login) === 1 && !byKey.has(login)) byKey.set(login, user)
  }
  return byKey
}

export function normalizeCollaboratorSelection(
  values: readonly string[],
  users: readonly CollaboratorIdentity[]
): string[] {
  const byKey = indexCollaborators(users)
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const lowered = raw.trim().toLowerCase()
    if (!lowered) continue
    const matched = byKey.get(lowered)
    const resolved = matched ? collaboratorValueKey(matched) : lowered
    if (!seen.has(resolved)) {
      seen.add(resolved)
      result.push(resolved)
    }
  }
  return result
}

function CollaboratorChipAvatar({ login, name }: { login: string; name: string }) {
  const photoUrl = useUserAvatar(login)
  return (
    <UserAvatar photoUrl={photoUrl} name={name} login={login} size="sm" className="size-3.5!" />
  )
}

export function CollaboratorsCombobox({
  url,
  ownerLogin,
  value,
  onValueChange
}: {
  url: string | undefined
  ownerLogin: string
  value: string[]
  onValueChange: (logins: string[]) => void
}) {
  const anchor = useComboboxAnchor()
  const { users: orgUsers } = useOrgUsers(url)
  const owner = ownerLogin.trim().toLowerCase()
  const usersByKey = indexCollaborators(orgUsers)
  const items = orgUsers
    .filter((u) => u.login.trim().toLowerCase() !== owner && u.email.trim().toLowerCase() !== owner)
    .toSorted(
      (a, b) => a.login.localeCompare(b.login, 'fr') || a.email.localeCompare(b.email, 'fr')
    )
    .map(collaboratorValueKey)

  return (
    <Combobox
      multiple
      autoHighlight
      items={items}
      value={normalizeCollaboratorSelection(value, orgUsers)}
      onValueChange={(next) => onValueChange(normalizeCollaboratorSelection(next, orgUsers))}
      itemToStringLabel={(entry) => {
        const user = usersByKey.get(entry.toLowerCase())
        return user ? collaboratorSearchLabel(user) : entry
      }}
    >
      <ComboboxChips ref={anchor} className="w-full">
        <ComboboxValue>
          {(values: string[]) => (
            <Fragment>
              {values.map((entry: string) => {
                const user = usersByKey.get(entry.toLowerCase())
                const label = user ? orgUserListName(user) : formatOrgCollaboratorLabel(entry)
                return (
                  <ComboboxChip key={entry}>
                    <CollaboratorChipAvatar login={user?.login ?? entry} name={label} />
                    <span className="truncate">{label}</span>
                  </ComboboxChip>
                )
              })}
              <ComboboxChipsInput
                aria-label="Collaborateurs"
                placeholder={values.length === 0 ? 'Rechercher un collaborateur…' : undefined}
              />
            </Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>Aucun utilisateur trouvé.</ComboboxEmpty>
        <ComboboxList>
          {(entry: string) => {
            const user = usersByKey.get(entry.toLowerCase())
            return (
              <ComboboxItem key={entry} value={entry}>
                {user ? (
                  <OrgUserListItem user={user} />
                ) : (
                  <OrgUserListItem name={formatOrgCollaboratorLabel(entry)} login={entry} />
                )}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
