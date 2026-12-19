import { normalizeKnowledgeName } from '@pierre/shared/knowledge'
import { BookOpen, Eye } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { IntakeAccessSection } from '@/features/intakes/components/intake-access-section'
import { IntakeFieldEditor } from '@/features/intakes/components/intake-field-editor'
import { IntakeLogoField } from '@/features/intakes/components/intake-logo-field'
import {
  type IntakePreviewDraft,
  type IntakePreviewLogo,
  remotePreviewLogo
} from '@/features/intakes/components/intake-preview-dialog'
import { useIntakeLogo } from '@/features/intakes/hooks/use-intake-logo'
import {
  cleanIntakeFields,
  createEmptyIntakeConfig,
  type DraftIntakeField,
  intakeStatusLabel,
  intakeStatusVariant,
  toDraftIntakeFields,
  validateIntakeDraft
} from '@/features/intakes/lib/intake-ui'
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
import {
  type CreateIntakeBody,
  INTAKE_DEFAULT_SESSION_MINUTES,
  type IntakeConfig,
  type IntakeNotificationSchedule,
  type IntakeRecord,
  type PatchIntakeBody
} from '@/shared/types/intakes'

export type SaveIntakePayload =
  { mode: 'create'; body: CreateIntakeBody } | { mode: 'patch'; body: PatchIntakeBody }

type LogoEdit = { kind: 'unchanged' } | { kind: 'removed' } | { kind: 'replaced'; base64: string }

type IntakeFormDialogProps = {
  open: boolean
  intake: IntakeRecord | null
  url: string | undefined
  userLogin: string
  isAdministrator: boolean
  saving: boolean
  onClose: () => void
  onSave: (payload: SaveIntakePayload) => Promise<void>
  onPreview: (draft: IntakePreviewDraft) => void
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
}: IntakeFormDialogProps) {
  const isEditing = intake !== null
  const isPublished = intake !== null && intake.publishedAt !== null

  const initialConfig = intake?.config ?? createEmptyIntakeConfig()
  const [name, setName] = useState(intake?.name ?? '')
  const [tableName, setTableName] = useState(intake?.tableName ?? '')
  const [tableTouched, setTableTouched] = useState(isEditing)
  const [description, setDescription] = useState(intake?.description ?? '')
  const [formDescription, setFormDescription] = useState(initialConfig.form.description ?? '')
  const [publishToKnowledge, setPublishToKnowledge] = useState(intake?.publishToKnowledge ?? false)
  const [mentions, setMentions] = useState<string[]>(intake?.mentions ?? [])
  const [notice, setNotice] = useState(initialConfig.form.notice ?? '')
  const [passwords, setPasswords] = useState<string[]>(initialConfig.access.passwords)
  const [sessionMinutes, setSessionMinutes] = useState(
    String(initialConfig.access.sessionMinutes ?? INTAKE_DEFAULT_SESSION_MINUTES)
  )
  const [notifications, setNotifications] = useState<IntakeNotificationSchedule>(
    initialConfig.notifications
  )
  const [draftFields, setDraftFields] = useState<DraftIntakeField[]>(() =>
    toDraftIntakeFields(initialConfig.form.fields, isPublished)
  )
  const [logoEdit, setLogoEdit] = useState<LogoEdit>({ kind: 'unchanged' })
  const [validationError, setValidationError] = useState<string | null>(null)

  const existingLogoUrl = useIntakeLogo(
    url,
    intake?.id,
    intake?.logoVersion,
    open && logoEdit.kind === 'unchanged'
  )

  const logoPreviewUrl =
    logoEdit.kind === 'replaced'
      ? `data:image/png;base64,${logoEdit.base64}`
      : logoEdit.kind === 'removed'
        ? null
        : existingLogoUrl

  const hasCurrentLogo =
    logoEdit.kind === 'replaced' || (logoEdit.kind === 'unchanged' && Boolean(intake?.logoVersion))

  const previewLogo: IntakePreviewLogo = logoPreviewUrl
    ? { kind: 'dataUrl', url: logoPreviewUrl }
    : logoEdit.kind === 'unchanged' && intake
      ? remotePreviewLogo(intake)
      : { kind: 'none' }

  const cleanPasswords = passwords.map((password) => password.trim()).filter(Boolean)

  function buildConfig(): IntakeConfig {
    const parsedMinutes = Number.parseInt(sessionMinutes.trim(), 10)
    return {
      form: {
        title: name.trim(),
        description: formDescription.trim() || undefined,
        notice: notice.trim() || undefined,
        fields: cleanIntakeFields(draftFields.map((entry) => entry.field))
      },
      access: {
        passwords: cleanPasswords,
        sessionMinutes:
          cleanPasswords.length > 0 && Number.isFinite(parsedMinutes)
            ? parsedMinutes
            : INTAKE_DEFAULT_SESSION_MINUTES
      },
      notifications
    }
  }

  function handleNameChange(nextName: string) {
    setName(nextName)
    if (!tableTouched && !isPublished) {
      setTableName(normalizeKnowledgeName(nextName))
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()

    const error = validateIntakeDraft({
      name,
      tableName,
      entries: draftFields,
      isPublished,
      lockedColumns: intake?.lockedColumns ?? [],
      passwords: cleanPasswords,
      sessionMinutes
    })
    if (error) {
      setValidationError(error)
      return
    }
    setValidationError(null)

    const config = buildConfig()
    const normalizedTable = normalizeKnowledgeName(tableName)

    if (isEditing) {
      const patch: PatchIntakeBody = {
        name: name.trim(),
        description: description.trim(),
        publishToKnowledge,
        mentions,
        config,
        ...(logoEdit.kind === 'replaced'
          ? { logo: logoEdit.base64 }
          : logoEdit.kind === 'removed'
            ? { logo: null }
            : {})
      }
      if (!isPublished) {
        patch.tableName = normalizedTable
      }
      await onSave({ mode: 'patch', body: patch })
      return
    }

    await onSave({
      mode: 'create',
      body: {
        name: name.trim(),
        description: description.trim(),
        tableName: normalizedTable,
        publishToKnowledge,
        mentions,
        config,
        ...(logoEdit.kind === 'replaced' ? { logo: logoEdit.base64 } : {})
      }
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
    >
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{isEditing ? 'Modifier la collecte' : 'Créer une collecte'}</DialogTitle>
            {intake ? (
              <Badge variant={intakeStatusVariant(intake.status)}>
                {intakeStatusLabel(intake.status)}
              </Badge>
            ) : null}
          </div>
        </DialogHeader>

        <form
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-5 py-1"
        >
          <FieldSet>
            <FieldLegend>Identité</FieldLegend>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="intake-name">Nom</FieldLabel>
                  <Input
                    id="intake-name"
                    value={name}
                    placeholder="Ex. Enquête de satisfaction"
                    onChange={(event) => handleNameChange(event.target.value)}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="intake-table-name">Nom de la table</FieldLabel>
                  <Input
                    id="intake-table-name"
                    value={tableName}
                    disabled={isPublished}
                    placeholder="enquete_satisfaction"
                    onChange={(event) => {
                      setTableTouched(true)
                      setTableName(event.target.value)
                    }}
                    onBlur={() => {
                      if (!isPublished) setTableName(normalizeKnowledgeName(tableName))
                    }}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="intake-description">Description</FieldLabel>
                <Textarea
                  id="intake-description"
                  rows={2}
                  value={description}
                  placeholder="Résumé affiché dans la liste des collectes et transmis à l’encyclopédie."
                  onChange={(event) => setDescription(event.target.value)}
                />
              </Field>

              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Field orientation="horizontal" className="w-fit">
                    <Checkbox
                      id="intake-knowledge"
                      checked={publishToKnowledge}
                      onCheckedChange={(checked) => setPublishToKnowledge(checked === true)}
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

          <IntakeAccessSection
            url={url}
            ownerLogin={intake?.owner ?? userLogin}
            mentions={mentions}
            onMentionsChange={setMentions}
            notifications={notifications}
            onNotificationsChange={setNotifications}
            passwords={passwords}
            onPasswordsChange={setPasswords}
            sessionMinutes={sessionMinutes}
            onSessionMinutesChange={setSessionMinutes}
          />

          <Separator />

          <FieldSet>
            <FieldLegend>Formulaire</FieldLegend>
            <FieldGroup>
              <IntakeLogoField
                previewUrl={logoPreviewUrl}
                hasLogo={hasCurrentLogo}
                onReplace={(base64) => setLogoEdit({ kind: 'replaced', base64 })}
                onRemove={() => setLogoEdit({ kind: 'removed' })}
              />

              <Field>
                <FieldLabel htmlFor="intake-form-description">
                  Description d’en-tête (optionnel)
                </FieldLabel>
                <Textarea
                  id="intake-form-description"
                  rows={2}
                  value={formDescription}
                  placeholder="Courte présentation affichée en haut du formulaire public."
                  onChange={(event) => setFormDescription(event.target.value)}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="intake-notice">Mentions libres (optionnel)</FieldLabel>
                <Textarea
                  id="intake-notice"
                  rows={2}
                  value={notice}
                  placeholder="Mentions RGPD, consignes ou coordonnées affichées en bas du formulaire."
                  onChange={(event) => setNotice(event.target.value)}
                />
              </Field>

              <IntakeFieldEditor
                entries={draftFields}
                onChange={setDraftFields}
                isPublished={isPublished}
              />
            </FieldGroup>
          </FieldSet>

          {validationError ? <FieldError>{validationError}</FieldError> : null}

          <DialogFooter className="flex-col items-stretch sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                onPreview({
                  logo: previewLogo,
                  name: name.trim() || 'Collecte sans titre',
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
