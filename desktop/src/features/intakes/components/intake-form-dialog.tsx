import {
  type CreateIntakeBody,
  INTAKE_DEFAULT_SESSION_MINUTES,
  INTAKE_MAX_SESSION_MINUTES,
  INTAKE_MIN_SESSION_MINUTES,
  type IntakeConfig,
  type IntakeRecord,
  type PatchIntakeBody
} from '@pierre/shared/intakes'
import { normalizeKnowledgeName } from '@pierre/shared/knowledge'
import { BookOpen, Eye, Plus, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'

import { IntakeFieldEditor } from '@/features/intakes/components/intake-field-editor'
import { IntakeLogoField } from '@/features/intakes/components/intake-logo-field'
import { useIntakeLogo } from '@/features/intakes/hooks/use-intake-logo'
import {
  cleanIntakeFields,
  createEmptyIntakeConfig,
  type DraftIntakeField,
  INTAKE_STATUS_META,
  type IntakePreviewDraft,
  type IntakePreviewLogo,
  remotePreviewLogo,
  toDraftIntakeFields,
  validateIntakeDraft
} from '@/features/intakes/lib/intake-ui'
import { CollaboratorsCombobox } from '@/shared/components/collaborators-combobox'
import { ScheduleFields } from '@/shared/components/schedule-fields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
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
import { Separator } from '@/shared/components/ui/separator'
import { Textarea } from '@/shared/components/ui/textarea'
import { requestSetup } from '@/shared/lib/open-setup'

export type SaveIntakePayload =
  { mode: 'create'; body: CreateIntakeBody } | { mode: 'patch'; body: PatchIntakeBody }

type Draft = {
  name: string
  tableName: string
  tableTouched: boolean
  description: string
  publishToKnowledge: boolean
  mentions: string[]
  config: IntakeConfig
  sessionMinutes: string
  entries: DraftIntakeField[]
  logo: string | null | undefined
}

type RowProps = {
  id?: string
  label: string
  desc?: ReactNode
  children: ReactNode
}
function Row({ id, label, desc, children }: RowProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {desc ? <FieldDescription>{desc}</FieldDescription> : null}
    </Field>
  )
}

export function IntakeFormDialog({
  open,
  intake,
  url,
  userLogin,
  isAdministrator,
  saving,
  onClose,
  onSave,
  onPreview
}: {
  open: boolean
  intake: IntakeRecord | null
  url: string | undefined
  userLogin: string
  isAdministrator: boolean
  saving: boolean
  onClose: () => void
  onSave: (payload: SaveIntakePayload) => Promise<void>
  onPreview: (draft: IntakePreviewDraft) => void
}) {
  const isEditing = intake !== null
  const isPublished = intake !== null && intake.publishedAt !== null
  const [draft, setDraft] = useState<Draft>(() => {
    const config = structuredClone(intake?.config ?? createEmptyIntakeConfig())
    return {
      name: intake?.name ?? '',
      tableName: intake?.tableName ?? '',
      tableTouched: isEditing,
      description: intake?.description ?? '',
      publishToKnowledge: intake?.publishToKnowledge ?? false,
      mentions: intake?.mentions ?? [],
      config,
      sessionMinutes: String(config.access.sessionMinutes ?? INTAKE_DEFAULT_SESSION_MINUTES),
      entries: toDraftIntakeFields(config.form.fields, isPublished),
      logo: undefined
    }
  })
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  function patch(next: Partial<Draft>) {
    return setDraft((prev) => ({ ...prev, ...next }))
  }
  function patchForm(next: Partial<IntakeConfig['form']>) {
    return setDraft((prev) => ({
      ...prev,
      config: { ...prev.config, form: { ...prev.config.form, ...next } }
    }))
  }
  function setPasswords(passwords: string[]) {
    return setDraft((prev) => ({
      ...prev,
      config: { ...prev.config, access: { ...prev.config.access, passwords } }
    }))
  }

  const existingLogo = useIntakeLogo(
    url,
    intake?.id,
    intake?.logoVersion,
    open && draft.logo === undefined
  )
  const logoPreviewUrl =
    draft.logo === undefined
      ? existingLogo
      : draft.logo
        ? `data:image/png;base64,${draft.logo}`
        : null
  const hasLogo = draft.logo !== null && (Boolean(draft.logo) || Boolean(intake?.logoVersion))
  const previewLogo: IntakePreviewLogo = logoPreviewUrl
    ? { kind: 'dataUrl', url: logoPreviewUrl }
    : draft.logo === undefined && intake
      ? remotePreviewLogo(intake)
      : { kind: 'none' }

  const rawPasswords = draft.config.access.passwords
  const passwords = rawPasswords.map((p) => p.trim()).filter(Boolean)

  function buildConfig(): IntakeConfig {
    const mins = Number.parseInt(draft.sessionMinutes.trim(), 10)
    return {
      form: {
        title: draft.name.trim(),
        description: draft.config.form.description?.trim() || undefined,
        notice: draft.config.form.notice?.trim() || undefined,
        fields: cleanIntakeFields(draft.entries.map((e) => e.field))
      },
      access: {
        passwords,
        sessionMinutes:
          passwords.length > 0 && Number.isFinite(mins) ? mins : INTAKE_DEFAULT_SESSION_MINUTES
      },
      notifications: draft.config.notifications
    }
  }

  function addPassword() {
    const trimmed = newPassword.trim()
    if (!trimmed) return
    if (!rawPasswords.includes(trimmed)) setPasswords([...rawPasswords, trimmed])
    setNewPassword('')
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const validation = validateIntakeDraft({
      name: draft.name,
      tableName: draft.tableName,
      entries: draft.entries,
      isPublished,
      lockedColumns: intake?.lockedColumns ?? [],
      passwords,
      sessionMinutes: draft.sessionMinutes
    })
    if (validation) return setError(validation)
    setError(null)
    const tableName = normalizeKnowledgeName(draft.tableName)
    const base = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      publishToKnowledge: draft.publishToKnowledge,
      mentions: draft.mentions,
      config: buildConfig(),
      ...(draft.logo !== undefined && (isEditing || draft.logo !== null)
        ? { logo: draft.logo }
        : {})
    }
    await onSave(
      isEditing
        ? {
            mode: 'patch',
            body: { ...base, ...(isPublished ? {} : { tableName }) }
          }
        : {
            mode: 'create',
            body: { ...base, tableName, logo: draft.logo ?? undefined }
          }
    )
  }

  const statusMeta = intake ? INTAKE_STATUS_META[intake.status] : null

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{isEditing ? 'Modifier la collecte' : 'Créer une collecte'}</DialogTitle>
            {statusMeta ? <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge> : null}
          </div>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-5 py-1"
        >
          <FieldSet>
            <FieldLegend>Identité</FieldLegend>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Row id="intake-name" label="Nom">
                  <Input
                    id="intake-name"
                    value={draft.name}
                    placeholder="Ex. Enquête de satisfaction"
                    onChange={(e) =>
                      patch({
                        name: e.target.value,
                        ...(!draft.tableTouched && !isPublished
                          ? {
                              tableName: normalizeKnowledgeName(e.target.value)
                            }
                          : {})
                      })
                    }
                  />
                </Row>
                <Row id="intake-table-name" label="Nom de la table">
                  <Input
                    id="intake-table-name"
                    value={draft.tableName}
                    disabled={isPublished}
                    placeholder="enquete_satisfaction"
                    onChange={(e) => patch({ tableTouched: true, tableName: e.target.value })}
                    onBlur={() =>
                      !isPublished &&
                      patch({
                        tableName: normalizeKnowledgeName(draft.tableName)
                      })
                    }
                  />
                </Row>
              </div>
              <Row id="intake-description" label="Description">
                <Textarea
                  id="intake-description"
                  rows={2}
                  value={draft.description}
                  placeholder="Résumé affiché dans la liste des collectes et transmis à l’encyclopédie."
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </Row>
              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Field orientation="horizontal" className="w-fit">
                    <Checkbox
                      id="intake-knowledge"
                      checked={draft.publishToKnowledge}
                      onCheckedChange={(checked) => patch({ publishToKnowledge: checked })}
                    />
                    <FieldLabel htmlFor="intake-knowledge">Rejoindre l’encyclopédie</FieldLabel>
                  </Field>
                  {isAdministrator && intake?.publishToKnowledge ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        onClose()
                        requestSetup('knowledge')
                      }}
                    >
                      <BookOpen data-icon="inline-start" />
                      Ouvrir l’Encyclopédie
                    </Button>
                  ) : null}
                </div>
                <FieldDescription>
                  Les réponses sont projetées automatiquement dans l’encyclopédie. Seules les pièces
                  jointes (<code>_files</code>) et les colonnes personnelles reconnues (
                  <code>nom_locataire</code>, <code>prenom_locataire</code>,{' '}
                  <code>email_locataire</code>, <code>telephone_locataire</code>,{' '}
                  <code>adresse</code>, etc.) en sont exclues automatiquement : toute autre colonne
                  entre dans l’encyclopédie.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </FieldSet>

          <Separator />

          <FieldSet>
            <FieldLegend>Accès et notifications</FieldLegend>
            <FieldGroup>
              <Row
                label="Collaborateurs"
                desc="Les collaborateurs ajoutés reçoivent les notifications et peuvent exporter les réponses."
              >
                <CollaboratorsCombobox
                  url={url}
                  ownerLogin={intake?.owner ?? userLogin}
                  value={draft.mentions}
                  onValueChange={(mentions) => patch({ mentions })}
                />
              </Row>
              <Row label="Notifications">
                <ScheduleFields
                  idPrefix="intake-notifications"
                  allowImmediate
                  value={draft.config.notifications}
                  onChange={(notifications) =>
                    patch({ config: { ...draft.config, notifications } })
                  }
                />
              </Row>
              <Row
                id="intake-new-password"
                label="Mots de passe d’accès (optionnel)"
                desc={
                  rawPasswords.length === 0
                    ? 'Aucun mot de passe configuré : toute personne disposant du lien peut répondre.'
                    : undefined
                }
              >
                <div className="flex items-center gap-2">
                  <Input
                    id="intake-new-password"
                    value={newPassword}
                    placeholder="Ajouter un mot de passe accepté sur le formulaire public"
                    onChange={(e) => setNewPassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return
                      e.preventDefault()
                      addPassword()
                    }}
                  />
                  <Button type="button" variant="outline" onClick={addPassword}>
                    <Plus data-icon="inline-start" />
                    Ajouter
                  </Button>
                </div>
                {rawPasswords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rawPasswords.map((pwd) => (
                      <Button
                        key={pwd}
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label={`Retirer le mot de passe ${pwd}`}
                        onClick={() => setPasswords(rawPasswords.filter((p) => p !== pwd))}
                      >
                        <span>{pwd}</span>
                        <X data-icon="inline-end" aria-hidden />
                      </Button>
                    ))}
                  </div>
                ) : null}
              </Row>
              {rawPasswords.length > 0 ? (
                <Row
                  id="intake-session-minutes"
                  label="Durée de session (minutes)"
                  desc="Durée d’accès après saisie du mot de passe, renouvelée à chaque utilisation (1 à 1 440 min)."
                >
                  <Input
                    id="intake-session-minutes"
                    type="number"
                    min={INTAKE_MIN_SESSION_MINUTES}
                    max={INTAKE_MAX_SESSION_MINUTES}
                    value={draft.sessionMinutes}
                    onChange={(e) => patch({ sessionMinutes: e.target.value })}
                  />
                </Row>
              ) : null}
            </FieldGroup>
          </FieldSet>

          <Separator />

          <FieldSet>
            <FieldLegend>Formulaire</FieldLegend>
            <FieldGroup>
              <IntakeLogoField
                previewUrl={logoPreviewUrl}
                hasLogo={hasLogo}
                onReplace={(logo) => patch({ logo })}
                onRemove={() => patch({ logo: null })}
              />
              <Row id="intake-form-description" label="Description d’en-tête (optionnel)">
                <Textarea
                  id="intake-form-description"
                  rows={2}
                  value={draft.config.form.description ?? ''}
                  placeholder="Courte présentation affichée en haut du formulaire public."
                  onChange={(e) => patchForm({ description: e.target.value })}
                />
              </Row>
              <Row id="intake-notice" label="Mentions libres (optionnel)">
                <Textarea
                  id="intake-notice"
                  rows={2}
                  value={draft.config.form.notice ?? ''}
                  placeholder="Mentions RGPD, consignes ou coordonnées affichées en bas du formulaire."
                  onChange={(e) => patchForm({ notice: e.target.value })}
                />
              </Row>
              <IntakeFieldEditor
                entries={draft.entries}
                onChange={(entries) => patch({ entries })}
                isPublished={isPublished}
              />
            </FieldGroup>
          </FieldSet>

          {error ? <FieldError>{error}</FieldError> : null}

          <DialogFooter className="flex-col items-stretch sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                onPreview({
                  logo: previewLogo,
                  name: draft.name.trim() || 'Collecte sans titre',
                  config: buildConfig()
                })
              }
            >
              <Eye data-icon="inline-start" />
              Prévisualiser
            </Button>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                Annuler
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Enregistrement…' : isEditing ? 'Enregistrer' : 'Créer'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
