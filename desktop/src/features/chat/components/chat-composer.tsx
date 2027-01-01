import { type FormEvent, type KeyboardEvent, type Ref, useImperativeHandle, useState } from 'react'

import {
  AttachButton,
  ATTACHMENT_ERRORS_ID,
  AttachmentTray,
  MorseButton,
  SendButton
} from '@/features/chat/components/chat-composer-controls'
import { type ChatStatus, isChatGenerating } from '@/features/chat/lib/chat-session-types'
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/shared/components/ui/input-group'
import { cn } from '@/shared/lib/utils'

export const CHAT_COMPOSER_PLACEHOLDER = "Comment puis-je vous aider aujourd'hui ?"
export type ChatComposerHandle = { focus: () => void }

export function ChatComposer({
  ref,
  ...p
}: {
  status: ChatStatus
  files: File[]
  previewUrls: Array<string | undefined>
  fileErrors: string[]
  dropActive: boolean
  allowAttachments?: boolean
  autoFocus?: boolean
  appearance?: 'paper' | 'form'
  placeholder?: string
  onSend: (text: string, files?: File[]) => void
  onAddFiles?: (files: File[]) => void
  onRemoveFile: (index: number) => void
  onFilesSent: () => void
  onStop: () => void
  ref?: Ref<ChatComposerHandle>
}) {
  const appearance = p.appearance ?? 'paper'
  const placeholder = p.placeholder ?? CHAT_COMPOSER_PLACEHOLDER
  const [draft, setDraft] = useState('')
  const [composing, setComposing] = useState(false)
  const [field, setField] = useState<HTMLTextAreaElement | null>(null)

  useImperativeHandle(ref, () => ({ focus: () => field?.focus() }), [field])

  const generating = isChatGenerating(p.status)
  const canSend = (draft.trim().length > 0 || p.files.length > 0) && !generating

  function submit(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault()
    const text = draft.trim()
    if ((!text && !p.files.length) || generating) return
    p.onSend(text, p.files)
    setDraft('')
    p.onFilesSent()
    field?.focus()
  }
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !composing && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <form className="flex w-full flex-col" aria-busy={generating} onSubmit={submit}>
      <InputGroup
        appearance={appearance}
        data-drop-active={p.dropActive}
        className="h-auto flex-1 flex-col items-stretch justify-between"
      >
        {(p.files.length > 0 || p.fileErrors.length > 0) && (
          <InputGroupAddon align="block-start" density="narrow" className="flex-col items-stretch">
            <AttachmentTray
              files={p.files}
              previewUrls={p.previewUrls}
              errors={p.fileErrors}
              onRemove={p.onRemoveFile}
            />
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          ref={setField}
          composer
          autoFocus={p.autoFocus ?? false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          aria-label="Message"
          aria-describedby={p.fileErrors.length ? ATTACHMENT_ERRORS_ID : undefined}
          placeholder={placeholder}
          data-example-preview={placeholder !== CHAT_COMPOSER_PLACEHOLDER ? '' : undefined}
          rows={2}
          className={cn(
            'block w-full flex-none text-start',
            appearance === 'paper' ? 'max-h-36 min-h-0' : 'max-h-56 min-h-12'
          )}
        />
        <InputGroupAddon align="block-end" density={appearance === 'paper' ? 'tall' : 'compact'}>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <MorseButton field={field} disabled={generating} />
            {p.allowAttachments && <AttachButton disabled={generating} onAdd={p.onAddFiles} />}
            <SendButton isGenerating={generating} canSend={canSend} onStop={p.onStop} />
          </div>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
