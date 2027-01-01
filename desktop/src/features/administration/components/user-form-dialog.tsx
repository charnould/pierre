import type { AdminUser, AdminUserProfile, AdminUsersData } from '@pierre/shared/users'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { CheckboxGroupField, copyToClipboard, SelectField } from '@/shared/components/form-fields'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/shared/components/ui/input-group'
import { Switch } from '@/shared/components/ui/switch'
import { toast } from '@/shared/components/ui/toast'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'

import { AdminFormDialog } from './admin-document-layout'

const CUSTOM_PROFILE = '__custom__'
export function createProposedPassword(): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 20)
}

function ModulesFieldSet(p: {
  modules: AdminUsersData['modules']
  moduleIds: AdminUser['moduleIds']
  disabled?: boolean
  description: string
  onModules: (next: AdminUser['moduleIds']) => void
}) {
  return (
    <FieldSet>
      <FieldLegend>Modules</FieldLegend>
      <FieldDescription>{p.description}</FieldDescription>
      <CheckboxGroupField
        options={p.modules.map((m) => ({
          value: m.id,
          label: m.label
        }))}
        selected={p.moduleIds}
        disabled={p.disabled}
        columnsClass="grid-cols-2"
        onChange={p.onModules}
      />
    </FieldSet>
  )
}

export function UserFormDialog(p: {
  url: string
  currentUserEmail: string
  user: AdminUser | null
  catalogues: Pick<AdminUsersData, 'modules' | 'profiles'>
  onClose: () => void
  onCurrentUserPasswordChange: () => Promise<void>
  onSaved: (user: AdminUser) => void
}) {
  const fieldId = useId()
  const [form, setForm] = useState(() => ({
    email: p.user?.email ?? '',
    password: p.user ? '' : createProposedPassword(),
    showPassword: false,
    isAdministrator: p.user?.isAdministrator ?? false,
    profileId: p.user?.profileId ?? null,
    moduleIds: p.user?.moduleIds ?? ([] as AdminUser['moduleIds'])
  }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const profileItems = [
    { label: 'Personnalisé', value: CUSTOM_PROFILE },
    ...p.catalogues.profiles.map((x) => ({ label: x.name, value: x.id }))
  ]

  async function save() {
    if (!form.email.trim()) return setError('Adresse e-mail obligatoire.')
    if (!p.user && !form.password) return setError('Mot de passe obligatoire.')
    setSaving(true)
    setError('')
    const common = {
      url: p.url,
      email: form.email.trim(),
      isAdministrator: form.isAdministrator,
      moduleIds: form.moduleIds,
      profileId: form.profileId,
      ...(form.password ? { password: form.password } : {})
    }
    const res = p.user
      ? await serverApi.patchAdminUser(common)
      : await serverApi.createAdminUser({ ...common, password: form.password })
    setSaving(false)
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res)) return setError(err ?? 'Impossible de joindre le serveur.')
    if (res.data.user.email === p.currentUserEmail && form.password) {
      toast.add({
        title: 'Mot de passe modifié. Reconnectez-vous.',
        type: 'success'
      })
      await p.onCurrentUserPasswordChange()
      return p.onClose()
    }
    p.onSaved(res.data.user)
    toast.add({
      title: p.user ? 'Utilisateur modifié' : 'Utilisateur créé',
      type: 'success'
    })
    p.onClose()
  }

  return (
    <AdminFormDialog
      title={p.user ? 'Modifier l’utilisateur' : 'Créer un utilisateur'}
      onClose={p.onClose}
      saving={saving}
      saveLabel={p.user ? 'Enregistrer' : 'Créer'}
      onSave={() => void save()}
    >
      <FieldSet>
        <FieldLegend>Compte</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-email`}>Adresse e-mail</FieldLabel>
            <Input
              id={`${fieldId}-email`}
              type="email"
              value={form.email}
              disabled={Boolean(p.user)}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-password`}>
              {p.user ? 'Nouveau mot de passe' : 'Mot de passe'}
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id={`${fieldId}-password`}
                type={form.showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder={p.user ? 'Laisser vide pour ne pas le modifier' : undefined}
                autoComplete="new-password"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="button"
                  size="icon-xs"
                  aria-label={
                    form.showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                  }
                  onClick={() => setForm((f) => ({ ...f, showPassword: !f.showPassword }))}
                >
                  {form.showPassword ? <EyeOff /> : <Eye />}
                </InputGroupButton>
                <InputGroupButton
                  type="button"
                  size="icon-xs"
                  disabled={!form.password}
                  aria-label="Copier le mot de passe"
                  onClick={() => void copyToClipboard(form.password)}
                >
                  <Copy />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>
      </FieldSet>
      <FieldSet>
        <FieldLegend>Profil</FieldLegend>
        <FieldDescription>
          Un profil recopie ses modules sur le compte. Personnalisé laisse cocher au cas par cas.
        </FieldDescription>
        <Field>
          <FieldLabel htmlFor={`${fieldId}-profile`}>Affectation</FieldLabel>
          <SelectField
            id={`${fieldId}-profile`}
            items={profileItems}
            value={form.profileId ?? CUSTOM_PROFILE}
            onValueChange={(value) => {
              const next = value === CUSTOM_PROFILE ? null : value
              const prof = next ? p.catalogues.profiles.find((x) => x.id === next) : undefined
              setForm((f) => ({
                ...f,
                profileId: next,
                ...(prof ? { moduleIds: prof.moduleIds } : {})
              }))
            }}
          />
        </Field>
      </FieldSet>
      <ModulesFieldSet
        modules={p.catalogues.modules}
        moduleIds={form.moduleIds}
        disabled={form.profileId !== null}
        description="Écrans métier ouverts à ce compte."
        onModules={(moduleIds) => setForm((f) => ({ ...f, moduleIds }))}
      />
      <FieldSet>
        <FieldLegend>Administration</FieldLegend>
        <FieldDescription>
          Ouvre cet écran. Le statut administrateur ne dépend pas du profil.
        </FieldDescription>
        <Field orientation="horizontal">
          <Switch
            id={`${fieldId}-admin`}
            checked={form.isAdministrator}
            onCheckedChange={(c) => setForm((f) => ({ ...f, isAdministrator: c }))}
          />
          <FieldLabel htmlFor={`${fieldId}-admin`}>Administrateur</FieldLabel>
        </Field>
      </FieldSet>
      {error ? <FieldError>{error}</FieldError> : null}
    </AdminFormDialog>
  )
}

export function ProfileFormDialog(p: {
  url: string
  profile: AdminUserProfile | null
  catalogues: Pick<AdminUsersData, 'modules'>
  onClose: () => void
  onSaved: (profile: AdminUserProfile) => void
}) {
  const fieldId = useId()
  const [form, setForm] = useState({
    name: p.profile?.name ?? '',
    moduleIds: p.profile?.moduleIds ?? ([] as AdminUserProfile['moduleIds'])
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!form.name.trim()) return setError('Nom obligatoire.')
    setSaving(true)
    setError('')
    const payload = {
      url: p.url,
      name: form.name.trim(),
      moduleIds: form.moduleIds
    }
    const res = p.profile
      ? await serverApi.patchAdminUserProfile({ ...payload, id: p.profile.id })
      : await serverApi.createAdminUserProfile(payload)
    setSaving(false)
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res)) return setError(err ?? 'Impossible de joindre le serveur.')
    p.onSaved(res.data.profile)
    toast.add({
      title: p.profile ? 'Profil modifié' : 'Profil créé',
      type: 'success'
    })
    p.onClose()
  }

  return (
    <AdminFormDialog
      title={p.profile ? 'Modifier le profil' : 'Créer un profil'}
      onClose={p.onClose}
      saving={saving}
      saveLabel={p.profile ? 'Enregistrer' : 'Créer'}
      onSave={() => void save()}
    >
      <Field>
        <FieldLabel htmlFor={`${fieldId}-name`}>Nom</FieldLabel>
        <FieldDescription>
          Nom du gabarit recopié sur les comptes auxquels on l’affecte.
        </FieldDescription>
        <Input
          id={`${fieldId}-name`}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
        />
      </Field>
      <ModulesFieldSet
        modules={p.catalogues.modules}
        moduleIds={form.moduleIds}
        description="Écrans métier ouverts aux comptes de ce profil."
        onModules={(moduleIds) => setForm((f) => ({ ...f, moduleIds }))}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </AdminFormDialog>
  )
}
