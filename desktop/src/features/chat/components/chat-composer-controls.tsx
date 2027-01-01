import { ATTACHMENT_SUPPORTED_EXTENSIONS } from '@pierre/shared/attachment-extensions'
import { ArrowUpIcon, PaperclipIcon, SquareIcon } from 'lucide-react'
import { useRef } from 'react'

import { AttachmentItems } from '@/shared/components/attachment-items'
import { MorseLive, MorseMark } from '@/shared/components/morse-mark'
import { FieldError } from '@/shared/components/ui/field'
import { InputGroupButton } from '@/shared/components/ui/input-group'
import { useMorseOptional } from '@/shared/hooks/use-morse'

const ACCEPT = [...ATTACHMENT_SUPPORTED_EXTENSIONS].map((ext) => `.${ext}`).join(',')
export const ATTACHMENT_ERRORS_ID = 'chat-attachment-errors'

export function MorseButton(p: { field: HTMLTextAreaElement | null; disabled?: boolean }) {
  const morse = useMorseOptional()
  if (!morse?.enabled) return null
  const active = morse.phase !== 'idle' && morse.target === p.field
  if (active && morse.phase === 'recording')
    return <MorseLive onStop={() => morse.toggle(p.field)} />
  return (
    <InputGroupButton
      variant="ghost"
      size="icon-sm"
      tone="muted"
      aria-label={active ? 'Transcription' : 'MORSE'}
      disabled={p.disabled || morse.phase === 'transcribing'}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => morse.toggle(p.field)}
    >
      <MorseMark phase={active ? morse.phase : 'idle'} />
    </InputGroupButton>
  )
}

/** Fichiers en attente d’envoi, puis les refus. */
export function AttachmentTray(p: {
  files: File[]
  previewUrls: Array<string | undefined>
  errors: string[]
  onRemove: (index: number) => void
}) {
  return (
    <>
      <AttachmentItems
        attachments={p.files}
        previewUrls={p.previewUrls}
        layout="chip"
        onRemove={p.onRemove}
      />
      <FieldError id={ATTACHMENT_ERRORS_ID} errors={p.errors.map((message) => ({ message }))} />
    </>
  )
}

export function AttachButton(p: { disabled: boolean; onAdd?: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      {/* eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md sr-only file input */}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])
          if (picked.length) p.onAdd?.(picked)
          e.target.value = ''
        }}
      />
      <InputGroupButton
        variant="ghost"
        size="icon-sm"
        tone="muted"
        aria-label="Joindre un fichier"
        disabled={p.disabled}
        onClick={() => inputRef.current?.click()}
      >
        <PaperclipIcon />
      </InputGroupButton>
    </>
  )
}

/** Envoie le formulaire, ou arrête la réponse en cours. */
export function SendButton(p: { isGenerating: boolean; canSend: boolean; onStop: () => void }) {
  return (
    <InputGroupButton
      type={p.isGenerating ? 'button' : 'submit'}
      variant={p.canSend ? 'default' : 'outline'}
      size="icon-sm"
      tone={!p.isGenerating && !p.canSend ? 'muted-solid' : 'default'}
      aria-label={p.isGenerating ? 'Arrêter' : 'Envoyer'}
      disabled={!p.isGenerating && !p.canSend}
      onClick={p.isGenerating ? p.onStop : undefined}
    >
      {p.isGenerating ? <SquareIcon /> : <ArrowUpIcon />}
    </InputGroupButton>
  )
}
