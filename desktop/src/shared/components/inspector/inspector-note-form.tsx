import { useId } from 'react'

import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { Button } from '@/shared/components/ui/button'

export function InspectorNoteSubmitBlock(p: {
  label?: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  rows?: number
  textareaClassName?: string
  onCancel: () => void
  onSave: () => void
  canSave: boolean
  saveLabel?: string
  saving?: boolean
}) {
  const noteId = useId()
  return (
    <>
      <InspectorComposeField htmlFor={noteId} label={p.label ?? 'Note (optionnel)'}>
        <MentionTextarea
          id={noteId}
          value={p.value}
          onChange={p.onChange}
          placeholder={p.placeholder}
          rows={p.rows}
          className={p.textareaClassName}
          disabled={p.saving}
        />
      </InspectorComposeField>
      <InspectorComposeFooter onCancel={p.onCancel} pending={p.saving}>
        <Button type="button" size="sm" disabled={!p.canSave || p.saving} onClick={p.onSave}>
          {p.saveLabel ?? 'Enregistrer'}
        </Button>
      </InspectorComposeFooter>
    </>
  )
}

export function InspectorNoteForm(p: {
  value: string
  onChange: (value: string) => void
  onCancel: () => void
  onSave: (comment?: string) => void
  saveLabel?: string
  placeholder?: string
  rows?: number
  textareaClassName?: string
  saving?: boolean
}) {
  return (
    <InspectorNoteSubmitBlock
      label="Note"
      value={p.value}
      onChange={p.onChange}
      placeholder={p.placeholder ?? 'Ajouter une note… Tapez @ pour mentionner un collègue'}
      rows={p.rows}
      textareaClassName={p.textareaClassName}
      onCancel={p.onCancel}
      onSave={() => p.onSave(p.value)}
      canSave={Boolean(p.value.trim())}
      saveLabel={p.saveLabel}
      saving={p.saving}
    />
  )
}
