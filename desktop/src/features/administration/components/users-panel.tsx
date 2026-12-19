import {
  ArrowLeft,
  CircleAlert,
  IdCard,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Users
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { FloatingSelectionDock, SelectionDockButton } from '@/shared/components/board/board-surface'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import {
  DirectoryList,
  DirectoryListLoading,
  DirectoryRow
} from '@/shared/components/directory-list'
import { Avatar, AvatarFallback } from '@/shared/components/ui/avatar'
import { Button } from '@/shared/components/ui/button'
import { CardTitle } from '@/shared/components/ui/card'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { FieldDescription } from '@/shared/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/components/ui/input-group'
import { toast } from '@/shared/components/ui/toast'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { resolveOrgUserByLoginOrEmail } from '@/shared/lib/org-users-cache'
import type {
  AdminUser,
  AdminUserProfile,
  AdminUsersData,
  UserPrincipal
} from '@/shared/types/users'

import { ProfileFormDialog } from './profile-form-dialog'
import { UserFormDialog } from './user-form-dialog'

type UserIdentityProps = {
  url: string
  user: UserPrincipal
  onBack: () => void
  onCurrentUserPasswordChange: () => Promise<void>
  onUserChange: (user: UserPrincipal) => void
}

const profileColumns = 'grid-cols-[minmax(14rem,1.4fr)_minmax(8rem,1fr)_minmax(8rem,1fr)_4rem]'
const userColumns = 'grid-cols-[2rem_minmax(14rem,1.4fr)_minmax(10rem,1fr)_8rem_4rem]'

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`
}

function profileName(entry: AdminUser, profiles: AdminUserProfile[]) {
  if (!entry.profileId) return 'Personnalisé'
  return profiles.find((profile) => profile.id === entry.profileId)?.name ?? 'Personnalisé'
}

export function UserIdentity({ email }: { email: string }) {
  const photoUrl = useUserAvatar(email)
  const orgUser = resolveOrgUserByLoginOrEmail(email)
  const separator = email.indexOf('@')
  const login = orgUser?.login || (separator > 0 ? email.slice(0, separator) : email)
  const name = orgUser?.displayName?.trim() || login

  return (
    <div className="flex min-w-0 items-center gap-2">
      <UserAvatar photoUrl={photoUrl} name={name} login={login} />
      <div className="flex min-w-0 flex-col items-start">
        <div className="truncate text-sm leading-5 font-medium">{name}</div>
        <FieldDescription>{email}</FieldDescription>
      </div>
    </div>
  )
}

export function UsersPanel({
  url,
  user,
  onBack,
  onCurrentUserPasswordChange,
  onUserChange
}: UserIdentityProps) {
  const [data, setData] = useState<AdminUsersData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [profileFormOpen, setProfileFormOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<AdminUserProfile | null>(null)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const [deletingProfile, setDeletingProfile] = useState<AdminUserProfile | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [assigning, setAssigning] = useState(false)
  const lastClickedEmailRef = useRef<string | null>(null)
  const shiftPressedRef = useRef(false)

  const load = useCallback(async () => {
    const response = await serverApi.getAdminUsers({ url })
    if (!response) {
      setLoadError('Impossible de joindre le serveur.')
      return
    }
    if ('error' in response) {
      setLoadError(response.error.message)
      return
    }
    setData(response.data)
    setLoadError('')
  }, [url])

  useEffect(() => {
    let active = true
    void Promise.resolve(serverApi.getAdminUsers({ url }) ?? null).then((response) => {
      if (!active) return
      if (!response) {
        setLoadError('Impossible de joindre le serveur.')
        return
      }
      if ('error' in response) {
        setLoadError(response.error.message)
        return
      }
      setData(response.data)
      setLoadError('')
    })
    return () => {
      active = false
    }
  }, [url])

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(entry: AdminUser) {
    setEditing(entry)
    setFormOpen(true)
  }

  function openCreateProfile() {
    setEditingProfile(null)
    setProfileFormOpen(true)
  }

  function openEditProfile(entry: AdminUserProfile) {
    setEditingProfile(entry)
    setProfileFormOpen(true)
  }

  function handleSaved(saved: AdminUser) {
    setData((current) => {
      if (!current) return current
      const users = current.users.some(({ email }) => email === saved.email)
        ? current.users.map((entry) => (entry.email === saved.email ? saved : entry))
        : [...current.users, saved]
      return { ...current, users: users.sort((a, b) => a.email.localeCompare(b.email)) }
    })
    if (saved.email === user.email) {
      onUserChange({ ...saved, preferredName: user.preferredName })
    }
  }

  function handleProfileSaved(saved: AdminUserProfile) {
    setData((current) => {
      if (!current) return current
      const profiles = current.profiles.some(({ id }) => id === saved.id)
        ? current.profiles.map((entry) => (entry.id === saved.id ? saved : entry))
        : [...current.profiles, saved]
      return {
        ...current,
        profiles: profiles.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
        users: current.users.map((entry) =>
          entry.profileId === saved.id
            ? { ...entry, moduleIds: saved.moduleIds, chatbotIds: saved.chatbotIds }
            : entry
        )
      }
    })
    const mine = data?.users.find((entry) => entry.email === user.email)
    if (mine?.profileId === saved.id) {
      onUserChange({
        email: user.email,
        isAdministrator: mine.isAdministrator,
        moduleIds: saved.moduleIds,
        chatbotIds: saved.chatbotIds,
        preferredName: user.preferredName
      })
    }
  }

  async function importCsv() {
    const response = await window.api?.importAdminUsersCsv({ url })
    if (!response) return
    if ('error' in response) {
      const first = response.error.details?.[0]
      toast.add({
        title: response.error.message,
        description: first ? `Ligne ${first.row} : ${first.message}` : undefined,
        type: 'error'
      })
      return
    }
    await load()
    toast.add({
      title: 'Import terminé',
      description: `${response.data.created} créé(s), ${response.data.updated} mis à jour.`,
      type: 'success'
    })
  }

  async function confirmDelete() {
    if (!deleting) return
    const response = await serverApi.deleteAdminUser({ url, email: deleting.email })
    if (!response) {
      toast.add({ title: 'Impossible de joindre le serveur.', type: 'error' })
      return
    }
    if ('error' in response) {
      toast.add({ title: response.error.message, type: 'error' })
      return
    }
    setData((current) =>
      current
        ? {
            ...current,
            users: current.users.filter(({ email }) => email !== deleting.email)
          }
        : current
    )
    setSelected((current) => {
      const next = new Set(current)
      next.delete(deleting.email)
      return next
    })
    setDeleting(null)
    toast.add({ title: 'Utilisateur supprimé', type: 'success' })
  }

  async function confirmDeleteProfile() {
    if (!deletingProfile) return
    const response = await serverApi.deleteAdminUserProfile({ url, id: deletingProfile.id })
    if (!response) {
      toast.add({ title: 'Impossible de joindre le serveur.', type: 'error' })
      return
    }
    if ('error' in response) {
      toast.add({ title: response.error.message, type: 'error' })
      return
    }
    setData((current) =>
      current
        ? {
            ...current,
            profiles: current.profiles.filter(({ id }) => id !== deletingProfile.id)
          }
        : current
    )
    setDeletingProfile(null)
    toast.add({ title: 'Profil supprimé', type: 'success' })
  }

  const filteredUsers = useMemo(() => {
    const users = data?.users ?? []
    const q = query.trim().toLowerCase()
    if (!q) return users
    const profiles = data?.profiles ?? []
    return users.filter((entry) => {
      const orgUser = resolveOrgUserByLoginOrEmail(entry.email)
      const haystack = [
        orgUser?.displayName,
        orgUser?.login,
        entry.email,
        profileName(entry, profiles),
        entry.isAdministrator ? 'administrateur' : 'utilisateur'
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [data?.profiles, data?.users, query])

  function toggleSelected(email: string, checked: boolean, shiftKey: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      if (shiftKey && lastClickedEmailRef.current) {
        const emails = filteredUsers.map((entry) => entry.email)
        const from = emails.indexOf(lastClickedEmailRef.current)
        const to = emails.indexOf(email)
        if (from !== -1 && to !== -1) {
          const [start, end] = from < to ? [from, to] : [to, from]
          for (let idx = start; idx <= end; idx += 1) {
            const targetEmail = emails[idx]
            if (checked) next.add(targetEmail)
            else next.delete(targetEmail)
          }
          return next
        }
      }
      if (checked) next.add(email)
      else next.delete(email)
      return next
    })
    lastClickedEmailRef.current = email
  }

  async function assignProfile(profileId: string) {
    if (!data || assigning) return
    const emails = data.users
      .filter((entry) => selected.has(entry.email))
      .map((entry) => entry.email)
    if (emails.length === 0) return
    setAssigning(true)
    for (const email of emails) {
      const response = await serverApi.patchAdminUser({ url, email, profileId })
      if (!response) {
        toast.add({ title: 'Impossible de joindre le serveur.', description: email, type: 'error' })
        setAssigning(false)
        return
      }
      if ('error' in response) {
        toast.add({ title: response.error.message, description: email, type: 'error' })
        setAssigning(false)
        return
      }
      handleSaved(response.data.user)
    }
    setSelected(new Set())
    setAssigning(false)
    toast.add({ title: 'Profil affecté', type: 'success' })
  }

  const profileCount = data?.profiles.length ?? 0
  const userCount = data?.users.length ?? 0
  const selectionLabel = `${selected.size} utilisateur${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''}`
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {loadError ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleAlert />
            </EmptyMedia>
            <EmptyTitle>Utilisateurs indisponibles</EmptyTitle>
            <EmptyDescription>{loadError}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Retour"
              onClick={onBack}
            >
              <ArrowLeft />
            </Button>
            <Button type="button" variant="outline" onClick={() => void load()}>
              Réessayer
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <section>
            <header className="border-border bg-background flex shrink-0 items-center gap-2 border-b px-4 py-2">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Retour"
                onClick={onBack}
              >
                <ArrowLeft />
              </Button>
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                <CardTitle className="m-0">Profils</CardTitle>
                <span className="text-muted-foreground text-sm leading-5">·</span>
                <span className="text-muted-foreground text-sm leading-5 tabular-nums">
                  {countLabel(profileCount, 'profil', 'profils')}
                </span>
              </div>
              <Button type="button" onClick={openCreateProfile}>
                <Plus data-icon="inline-start" />
                Créer
              </Button>
            </header>
            {data && data.profiles.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IdCard />
                  </EmptyMedia>
                  <EmptyTitle>Aucun profil</EmptyTitle>
                  <EmptyDescription>
                    Créez un profil pour préremplir les accès des utilisateurs.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <DirectoryList>
                {data?.profiles.map((entry) => (
                  <DirectoryRow
                    key={entry.id}
                    className={profileColumns}
                    onSelect={() => openEditProfile(entry)}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar>
                        <AvatarFallback>
                          <IdCard className="size-4" aria-hidden />
                        </AvatarFallback>
                      </Avatar>
                      <div className="truncate text-sm font-medium">{entry.name}</div>
                    </div>
                    <div className="text-muted-foreground text-start text-xs">
                      {countLabel(entry.moduleIds.length, 'module', 'modules')}
                    </div>
                    <div className="text-muted-foreground text-start text-xs">
                      {countLabel(entry.chatbotIds.length, 'chatbot', 'chatbots')}
                    </div>
                    <div className="flex items-center gap-1 text-start">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Modifier ${entry.name}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          openEditProfile(entry)
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Supprimer ${entry.name}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          setDeletingProfile(entry)
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </DirectoryRow>
                ))}
              </DirectoryList>
            )}
          </section>

          <section>
            <header className="border-border bg-background flex shrink-0 items-center gap-2 border-b px-4 py-2">
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                <CardTitle className="m-0">Utilisateurs</CardTitle>
                <span className="text-muted-foreground text-sm leading-5">·</span>
                <span className="text-muted-foreground text-sm leading-5 tabular-nums">
                  {query.trim()
                    ? `${filteredUsers.length} / ${countLabel(userCount, 'utilisateur', 'utilisateurs')}`
                    : countLabel(userCount, 'utilisateur', 'utilisateurs')}
                </span>
              </div>
              <InputGroup className="w-56">
                <InputGroupInput
                  value={query}
                  placeholder="Rechercher"
                  aria-label="Rechercher un utilisateur"
                  onChange={(event) => setQuery(event.target.value)}
                />
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
              </InputGroup>
              <Button type="button" variant="outline" onClick={() => void importCsv()}>
                <Upload data-icon="inline-start" />
                Importer un CSV
              </Button>
              <Button type="button" onClick={openCreate}>
                <Plus data-icon="inline-start" />
                Créer
              </Button>
            </header>
            {!data && !loadError ? (
              <DirectoryListLoading />
            ) : data?.users.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Users />
                  </EmptyMedia>
                  <EmptyTitle>Aucun utilisateur</EmptyTitle>
                  <EmptyDescription>
                    Créez le premier utilisateur de cette organisation.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : filteredUsers.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Search />
                  </EmptyMedia>
                  <EmptyTitle>Aucun résultat</EmptyTitle>
                  <EmptyDescription>
                    Aucun compte ne correspond à « {query.trim()} ».
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <DirectoryList>
                {filteredUsers.map((entry) => (
                  <DirectoryRow
                    key={entry.email}
                    className={userColumns}
                    onSelect={() => openEdit(entry)}
                  >
                    <div
                      className="flex items-center"
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => {
                        shiftPressedRef.current = event.shiftKey
                        event.stopPropagation()
                      }}
                    >
                      <Checkbox
                        checked={selected.has(entry.email)}
                        disabled={assigning}
                        aria-label={`Sélectionner ${entry.email}`}
                        onCheckedChange={(checked) => {
                          const shiftKey = shiftPressedRef.current
                          shiftPressedRef.current = false
                          toggleSelected(entry.email, checked === true, shiftKey)
                        }}
                      />
                    </div>
                    <UserIdentity email={entry.email} />
                    <div className="text-muted-foreground text-start text-xs">
                      {profileName(entry, data?.profiles ?? [])}
                    </div>
                    <div className="text-start text-xs">
                      {entry.isAdministrator ? 'Administrateur' : 'Utilisateur'}
                    </div>
                    <div className="flex items-center gap-1 text-start">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Modifier ${entry.email}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          openEdit(entry)
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Supprimer ${entry.email}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          setDeleting(entry)
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </DirectoryRow>
                ))}
              </DirectoryList>
            )}
          </section>
        </div>
      )}

      {selected.size > 0 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <FloatingSelectionDock
            label={selectionLabel}
            disabled={assigning}
            onClear={() => setSelected(new Set())}
          >
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                render={<SelectionDockButton disabled={profileCount === 0 || assigning} />}
              >
                <IdCard data-icon="inline-start" />
                Affecter un profil
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" className="w-auto min-w-48">
                <DropdownMenuGroup>
                  {data?.profiles.map((profile) => (
                    <DropdownMenuItem
                      key={profile.id}
                      disabled={assigning}
                      onClick={() => void assignProfile(profile.id)}
                    >
                      {profile.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </FloatingSelectionDock>
        </div>
      ) : null}

      {data && formOpen ? (
        <UserFormDialog
          url={url}
          currentUserEmail={user.email}
          user={editing}
          catalogues={data}
          onClose={() => setFormOpen(false)}
          onCurrentUserPasswordChange={onCurrentUserPasswordChange}
          onSaved={handleSaved}
        />
      ) : null}
      {data && profileFormOpen ? (
        <ProfileFormDialog
          url={url}
          profile={editingProfile}
          catalogues={data}
          onClose={() => setProfileFormOpen(false)}
          onSaved={handleProfileSaved}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        title="Supprimer l’utilisateur"
        description={
          deleting
            ? `Le compte ${deleting.email} sera supprimé définitivement.`
            : 'Ce compte sera supprimé définitivement.'
        }
        confirmLabel="Supprimer"
        confirmVariant="destructive"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ConfirmDialog
        open={deletingProfile !== null}
        title="Supprimer le profil"
        description={
          deletingProfile
            ? `Le profil ${deletingProfile.name} sera supprimé définitivement.`
            : 'Ce profil sera supprimé définitivement.'
        }
        confirmLabel="Supprimer"
        confirmVariant="destructive"
        onCancel={() => setDeletingProfile(null)}
        onConfirm={() => void confirmDeleteProfile()}
      />
    </div>
  )
}
