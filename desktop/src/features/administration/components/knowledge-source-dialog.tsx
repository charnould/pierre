import { intakeTableNameFromOriginalName } from '@pierre/shared/intakes'
import { normalizeKnowledgeName } from '@pierre/shared/knowledge'
import { useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { Button } from '@/shared/components/ui/button'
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
import { Spinner } from '@/shared/components/ui/spinner'
import type { KnowledgeSource } from '@/shared/types/knowledge'

type KnowledgeSourceDialogProps = {
  url: string
  source: KnowledgeSource
  onClose: () => void
  onSaved: (source: KnowledgeSource) => void
}

export const officialEncyclopediaTitle = (
  source: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'sheetName'>
): string =>
  source.fileType === 'xlsx'
    ? (source.sheetName ?? source.originalName.replace(/\.[^.]+$/, ''))
    : source.originalName.replace(/\.[^.]+$/, '')

export const encyclopediaTitleForSave = (
  title: string,
  source: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'sheetName'>
): string => title.trim() || officialEncyclopediaTitle(source)

export function KnowledgeSourceDialog({
  url,
  source,
  onClose,
  onSaved
}: KnowledgeSourceDialogProps) {
  const fieldId = useId()
  const [title, setTitle] = useState(source.title)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setSaving(true)
    setError('')
    const response = await serverApi.patchKnowledgeSource({
      url,
      id: source.id,
      title: encyclopediaTitleForSave(title, source),
      updatedAt: source.updatedAt
    })
    setSaving(false)
    if (!response) {
      setError('Impossible de joindre le serveur.')
      return
    }
    if ('error' in response) {
      setError(response.error.message)
      return
    }
    onSaved(response.data.source)
    onClose()
  }

  const intakeTableName =
    source.fileType === 'intake'
      ? (intakeTableNameFromOriginalName(source.originalName) ?? source.originalName)
      : null
  const isIntake = intakeTableName !== null
  const officialTitle = officialEncyclopediaTitle(source)
  const tableName = intakeTableName ?? normalizeKnowledgeName(title.trim() || officialTitle)
  const identity =
    source.fileType === 'xlsx'
      ? `${source.sheetName} · ${source.originalName}`
      : (intakeTableName ?? source.originalName)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            Configurer {isIntake ? source.title : (source.sheetName ?? source.originalName)}
          </DialogTitle>
        </DialogHeader>

        <FieldGroup>
          <FieldSet>
            <FieldLegend>
              {source.fileType === 'xlsx' ? 'Onglet' : isIntake ? 'Collecte' : 'Document'}
            </FieldLegend>
            <FieldDescription>
              {identity}
              {source.headerRow !== null ? ` · En-têtes ligne ${source.headerRow}` : null}
            </FieldDescription>
          </FieldSet>

          <FieldSet>
            <FieldLegend>Contenu</FieldLegend>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${fieldId}-title`}>Titre dans l’encyclopédie</FieldLabel>
                <Input
                  id={`${fieldId}-title`}
                  value={title}
                  placeholder={officialTitle}
                  disabled={source.coreDataTable !== null || isIntake}
                  onChange={(event) => setTitle(event.target.value)}
                />
                <FieldDescription>
                  {isIntake
                    ? 'Le nom et la suppression d’une collecte se gèrent depuis le module Collectes.'
                    : 'Nom sous lequel les assistants citent cette source. Les accès par module ou agent se règlent dans chaque page de paramétrage.'}
                  {tableName ? ` Table pour l’agent : ${tableName}.` : null}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </FieldSet>

          {error ? <FieldError>{error}</FieldError> : null}
        </FieldGroup>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="button" disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : null}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
