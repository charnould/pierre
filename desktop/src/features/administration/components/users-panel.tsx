import type { AdminUser, AdminUserProfile, UserPrincipal } from '@pierre/shared/users'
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
import { useMemo, useRef, useState } from 'react'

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
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import { FieldDescription } from '@/shared/components/ui/field'
import { toast } from '@/shared/components/ui/toast'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import { resolveOrgUserByLoginOrEmail } from '@/shared/lib/org-users-cache'
import type { IpcDataResult } from '@/shared/types/window-api'

import { AdminEmpty, SearchInput, SectionHeader, useAdminFetch } from './admin-document-layout'
import { ProfileFormDialog, UserFormDialog } from './user-form-dialog'

const PROFILE_COLUMNS = 'grid-cols-users'
const USER_COLUMNS = 'grid-cols-users-selectable'

type DialogState =
  | null
  | { kind: 'user'; user: AdminUser | null }
  | { kind: 'profile'; profile: AdminUserProfile | null }
type DeleteTarget =
  null | { kind: 'user'; user: AdminUser } | { kind: 'profile'; profile: AdminUserProfile }

function countLabel(n: number, s: string, p: string) {
  return `${n} ${n === 1 ? s : p}`
}
function profileName(entry: AdminUser, profiles: AdminUserProfile[]) {
  return profiles.find((p) => p.id === entry.profileId)?.name ?? 'Personnalisé'
}
function upsertSorted<T>(list: T[], item: T, key: keyof T, cmp: (a: T, b: T) => number) {
  return (
    list.some((x) => x[key] === item[key])
      ? list.map((x) => (x[key] === item[key] ? item : x))
      : [...list, item]
  ).toSorted(cmp)
}

function RowEditDeleteActions({
  label,
  onEdit,
  onDelete
}: {
  label: string
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="flex items-center gap-1 text-start">
      {(
        [
          ['Modifier', Pencil, onEdit],
          ['Supprimer', Trash2, onDelete]
        ] as const
      ).map(([verb, Icon, fn]) => (
        <Button
          key={verb}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`${verb} ${label}`}
          onClick={(e) => {
            e.stopPropagation()
            fn()
          }}
        >
          <Icon />
        </Button>
      ))}
    </div>
  )
}

export function UserIdentity({ email }: { email: string }) {
  const photoUrl = useUserAvatar(email)
  const org = resolveOrgUserByLoginOrEmail(email)
  const sep = email.indexOf('@')
  const login = org?.login || (sep > 0 ? email.slice(0, sep) : email)
  const name = org?.displayName?.trim() || login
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

export function UsersPanel(p: {
  url: string
  user: UserPrincipal
  onBack: () => void
  onCurrentUserPasswordChange: () => Promise<void>
  onUserChange: (user: UserPrincipal) => void
}) {
  const {
    data,
    error: loadError,
    setData,
    reload: load
  } = useAdminFetch(() => serverApi.getAdminUsers({ url: p.url }), p.url)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [deleting, setDeleting] = useState<DeleteTarget>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [assigning, setAssigning] = useState(false)
  const lastClicked = useRef<string | null>(null)
  const shiftPressed = useRef(false)

  function handleSaved(saved: AdminUser) {
    setData(
      (cur) =>
        cur && {
          ...cur,
          users: upsertSorted(cur.users, saved, 'email', (a, b) => a.email.localeCompare(b.email))
        }
    )
    if (saved.email === p.user.email)
      p.onUserChange({ ...saved, preferredName: p.user.preferredName })
  }

  function handleProfileSaved(saved: AdminUserProfile) {
    setData(
      (cur) =>
        cur && {
          ...cur,
          profiles: upsertSorted(cur.profiles, saved, 'id', (a, b) =>
            a.name.localeCompare(b.name, 'fr')
          ),
          users: cur.users.map((e) =>
            e.profileId === saved.id
              ? {
                  ...e,
                  moduleIds: saved.moduleIds
                }
              : e
          )
        }
    )
    const mine = data?.users.find((e) => e.email === p.user.email)
    if (mine?.profileId === saved.id) {
      p.onUserChange({
        email: p.user.email,
        isAdministrator: mine.isAdministrator,
        moduleIds: saved.moduleIds,
        profileId: mine.profileId,
        preferredName: p.user.preferredName
      })
    }
  }

  async function importCsv() {
    const res = await window.api?.importAdminUsersCsv({ url: p.url })
    if (!res) return
    if ('error' in res) {
      const first = res.error.details?.[0]
      return void toast.add({
        title: res.error.message,
        description: first ? `Ligne ${first.row} : ${first.message}` : undefined,
        type: 'error'
      })
    }
    await load()
    toast.add({
      title: 'Import terminé',
      description: `${res.data.created} créé(s), ${res.data.updated} mis à jour.`,
      type: 'success'
    })
  }

  async function confirmDelete() {
    if (!deleting) return
    const isUser = deleting.kind === 'user'
    const res: IpcDataResult<unknown> = isUser
      ? await serverApi.deleteAdminUser({
          url: p.url,
          email: deleting.user.email
        })
      : await serverApi.deleteAdminUserProfile({
          url: p.url,
          id: deleting.profile.id
        })
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res))
      return void toast.add({
        title: err ?? 'Impossible de joindre le serveur.',
        type: 'error'
      })
    toast.add({
      title: isUser ? 'Utilisateur supprimé' : 'Profil supprimé',
      type: 'success'
    })
    if (isUser) {
      setData(
        (cur) =>
          cur && {
            ...cur,
            users: cur.users.filter((u) => u.email !== deleting.user.email)
          }
      )
      setSelected((cur) => {
        const next = new Set(cur)
        next.delete(deleting.user.email)
        return next
      })
    } else {
      setData(
        (cur) =>
          cur && {
            ...cur,
            profiles: cur.profiles.filter((x) => x.id !== deleting.profile.id)
          }
      )
    }
    setDeleting(null)
  }

  const filteredUsers = useMemo(() => {
    const users = data?.users ?? []
    const q = query.trim().toLowerCase()
    if (!q) return users
    const profiles = data?.profiles ?? []
    return users.filter((e) => {
      const org = resolveOrgUserByLoginOrEmail(e.email)
      return [
        org?.displayName,
        org?.login,
        e.email,
        profileName(e, profiles),
        e.isAdministrator ? 'administrateur' : 'utilisateur'
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [data?.profiles, data?.users, query])

  function toggleSelected(email: string, checked: boolean, shiftKey: boolean) {
    setSelected((cur) => {
      const next = new Set(cur)
      const emails = filteredUsers.map((e) => e.email)
      const [from, to] = [
        shiftKey && lastClicked.current ? emails.indexOf(lastClicked.current) : -1,
        emails.indexOf(email)
      ]
      const targets =
        from !== -1 && to !== -1
          ? emails.slice(Math.min(from, to), Math.max(from, to) + 1)
          : [email]
      for (const t of targets) checked ? next.add(t) : next.delete(t)
      return next
    })
    lastClicked.current = email
  }

  async function assignProfile(profileId: string) {
    if (!data || assigning) return
    const emails = data.users.filter((e) => selected.has(e.email)).map((e) => e.email)
    if (emails.length === 0) return
    setAssigning(true)
    for (const email of emails) {
      const res = await serverApi.patchAdminUser({
        url: p.url,
        email,
        profileId
      })
      const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
      if (err || !isIpcData(res)) {
        toast.add({
          title: err ?? 'Impossible de joindre le serveur.',
          description: email,
          type: 'error'
        })
        return setAssigning(false)
      }
      handleSaved(res.data.user)
    }
    setSelected(new Set())
    setAssigning(false)
    toast.add({ title: 'Profil affecté', type: 'success' })
  }

  const [profileCount, userCount] = [data?.profiles.length ?? 0, data?.users.length ?? 0]

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {loadError ? (
        <AdminEmpty icon={CircleAlert} title="Utilisateurs indisponibles" description={loadError}>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Retour"
            onClick={p.onBack}
          >
            <ArrowLeft />
          </Button>
          <Button type="button" variant="outline" onClick={() => void load()}>
            Réessayer
          </Button>
        </AdminEmpty>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <section>
            <SectionHeader
              title="Profils"
              count={countLabel(profileCount, 'profil', 'profils')}
              onBack={p.onBack}
            >
              <Button type="button" onClick={() => setDialog({ kind: 'profile', profile: null })}>
                <Plus data-icon="inline-start" />
                Créer
              </Button>
            </SectionHeader>
            {data && data.profiles.length === 0 ? (
              <AdminEmpty
                icon={IdCard}
                title="Aucun profil"
                description="Créez un profil pour préremplir les accès des utilisateurs."
              />
            ) : (
              <DirectoryList>
                {data?.profiles.map((entry) => (
                  <DirectoryRow
                    key={entry.id}
                    className={PROFILE_COLUMNS}
                    onSelect={() => setDialog({ kind: 'profile', profile: entry })}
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
                    <RowEditDeleteActions
                      label={entry.name}
                      onEdit={() => setDialog({ kind: 'profile', profile: entry })}
                      onDelete={() => setDeleting({ kind: 'profile', profile: entry })}
                    />
                  </DirectoryRow>
                ))}
              </DirectoryList>
            )}
          </section>

          <section>
            <SectionHeader
              title="Utilisateurs"
              count={
                query.trim()
                  ? `${filteredUsers.length} / ${countLabel(userCount, 'utilisateur', 'utilisateurs')}`
                  : countLabel(userCount, 'utilisateur', 'utilisateurs')
              }
            >
              <SearchInput value={query} label="Rechercher un utilisateur" onChange={setQuery} />
              <Button type="button" variant="outline" onClick={() => void importCsv()}>
                <Upload data-icon="inline-start" />
                Importer un CSV
              </Button>
              <Button type="button" onClick={() => setDialog({ kind: 'user', user: null })}>
                <Plus data-icon="inline-start" />
                Créer
              </Button>
            </SectionHeader>
            {!data ? (
              <DirectoryListLoading />
            ) : data.users.length === 0 ? (
              <AdminEmpty
                icon={Users}
                title="Aucun utilisateur"
                description="Créez le premier utilisateur de cette organisation."
              />
            ) : filteredUsers.length === 0 ? (
              <AdminEmpty
                icon={Search}
                title="Aucun résultat"
                description={`Aucun compte ne correspond à « ${query.trim()} ».`}
              />
            ) : (
              <DirectoryList>
                {filteredUsers.map((entry) => (
                  <DirectoryRow
                    key={entry.email}
                    className={USER_COLUMNS}
                    onSelect={() => setDialog({ kind: 'user', user: entry })}
                  >
                    <div
                      className="flex items-center"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        shiftPressed.current = e.shiftKey
                        e.stopPropagation()
                      }}
                    >
                      <Checkbox
                        checked={selected.has(entry.email)}
                        disabled={assigning}
                        aria-label={`Sélectionner ${entry.email}`}
                        onCheckedChange={(checked) => {
                          const shiftKey = shiftPressed.current
                          shiftPressed.current = false
                          toggleSelected(entry.email, checked, shiftKey)
                        }}
                      />
                    </div>
                    <UserIdentity email={entry.email} />
                    <div className="text-muted-foreground text-start text-xs">
                      {profileName(entry, data.profiles)}
                    </div>
                    <div className="text-start text-xs">
                      {entry.isAdministrator ? 'Administrateur' : 'Utilisateur'}
                    </div>
                    <RowEditDeleteActions
                      label={entry.email}
                      onEdit={() => setDialog({ kind: 'user', user: entry })}
                      onDelete={() => setDeleting({ kind: 'user', user: entry })}
                    />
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
            label={`${selected.size} utilisateur${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''}`}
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
                  {data?.profiles.map((prof) => (
                    <DropdownMenuItem
                      key={prof.id}
                      disabled={assigning}
                      onClick={() => void assignProfile(prof.id)}
                    >
                      {prof.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </FloatingSelectionDock>
        </div>
      ) : null}

      {data && dialog?.kind === 'user' ? (
        <UserFormDialog
          url={p.url}
          currentUserEmail={p.user.email}
          user={dialog.user}
          catalogues={data}
          onClose={() => setDialog(null)}
          onCurrentUserPasswordChange={p.onCurrentUserPasswordChange}
          onSaved={handleSaved}
        />
      ) : null}
      {data && dialog?.kind === 'profile' ? (
        <ProfileFormDialog
          url={p.url}
          profile={dialog.profile}
          catalogues={data}
          onClose={() => setDialog(null)}
          onSaved={handleProfileSaved}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.kind === 'profile' ? 'Supprimer le profil' : 'Supprimer l’utilisateur'}
        description={
          deleting?.kind === 'profile'
            ? `Le profil ${deleting.profile.name} sera supprimé définitivement.`
            : deleting
              ? `Le compte ${deleting.user.email} sera supprimé définitivement.`
              : ''
        }
        confirmLabel="Supprimer"
        confirmVariant="destructive"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
