import { ATTACHMENT_SUPPORTED_EXTENSIONS } from '@pierre/shared/attachment-extensions'
import { ArrowUpIcon, PaperclipIcon, SquareIcon } from 'lucide-react'
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useRef,
  useState
} from 'react'

import { type ChatStatus, isChatGenerating } from '@/features/chat/lib/chat-session-types'
import { AttachmentItems } from '@/shared/components/attachment-items'
import { DictationLive } from '@/shared/components/dictation-live'
import { DictationMark } from '@/shared/components/dictation-mark'
import { FieldError } from '@/shared/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea
} from '@/shared/components/ui/input-group'
import { cn } from '@/shared/lib/utils'
import { useVoiceDictationOptional } from '@/shared/lib/voice-dictation-context'

const ACCEPT = [...ATTACHMENT_SUPPORTED_EXTENSIONS].map((ext) => `.${ext}`).join(',')
export const CHAT_COMPOSER_PLACEHOLDER = "Comment puis-je vous aider aujourd'hui ?"
export const DESKTOP_CHAT_PLACEHOLDER = 'Comment puis-je vous aider ?'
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
  appearance?: 'paper' | 'form' | 'embedded'
  composerAccessory?: ReactNode
  placeholder?: string
  rows?: number
  className?: string
  onSend: (text: string, files?: File[]) => void
  onAddFiles?: (files: File[]) => void
  onRemoveFile: (index: number) => void
  onFilesSent: () => void
  onStop: () => void
  ref?: Ref<ChatComposerHandle>
}) {
  const allowAttachments = p.allowAttachments ?? false
  const appearance = p.appearance ?? 'paper'
  const placeholder = p.placeholder ?? CHAT_COMPOSER_PLACEHOLDER
  const [draft, setDraft] = useState('')
  const [composing, setComposing] = useState(false)
  const [field, setField] = useState<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const voice = useVoiceDictationOptional()
  const dictating = voice !== null && voice.phase !== 'idle' && voice.target === field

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
    <form
      className={cn('flex w-full flex-col', p.className)}
      aria-busy={generating}
      onSubmit={submit}
    >
      <InputGroup
        appearance={appearance}
        data-drop-active={p.dropActive}
        className="h-auto flex-1 flex-col items-stretch justify-between"
      >
        {(p.files.length > 0 || p.fileErrors.length > 0) && (
          <InputGroupAddon align="block-start" density="narrow" className="flex-col items-stretch">
            <AttachmentItems
              attachments={p.files}
              previewUrls={p.previewUrls}
              layout="chip"
              onRemove={p.onRemoveFile}
            />
            <FieldError
              id="chat-attachment-errors"
              errors={p.fileErrors.map((message) => ({ message }))}
            />
          </InputGroupAddon>
        )}
        {allowAttachments && (
          // eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md sr-only file input
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            multiple
            className="sr-only"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? [])
              if (picked.length) p.onAddFiles?.(picked)
              e.target.value = ''
            }}
          />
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
          aria-describedby={p.fileErrors.length ? 'chat-attachment-errors' : undefined}
          placeholder={placeholder}
          data-example-preview={
            placeholder !== CHAT_COMPOSER_PLACEHOLDER && placeholder !== DESKTOP_CHAT_PLACEHOLDER
              ? ''
              : undefined
          }
          rows={p.rows ?? (appearance === 'paper' ? 3 : 2)}
          className={cn(
            'block w-full flex-none text-start',
            appearance === 'paper'
              ? 'max-h-36 min-h-0'
              : appearance === 'embedded' && !p.className
                ? 'max-h-40 min-h-12'
                : 'max-h-56 min-h-12'
          )}
        />
        <InputGroupAddon align="block-end" density={appearance === 'paper' ? 'tall' : 'compact'}>
          {p.composerAccessory && (
            <div
              className={cn(
                'flex min-w-0 items-center',
                generating && 'pointer-events-none opacity-50'
              )}
            >
              {p.composerAccessory}
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {voice?.enabled &&
              (dictating && voice.phase === 'recording' ? (
                <DictationLive onStop={() => voice.toggle(field)} />
              ) : (
                <InputGroupButton
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  tone="muted"
                  aria-label={dictating ? 'Transcription' : 'Dicter'}
                  disabled={generating || voice.phase === 'transcribing'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => voice.toggle(field)}
                >
                  <DictationMark phase={dictating ? voice.phase : 'idle'} />
                </InputGroupButton>
              ))}
            {allowAttachments && (
              <InputGroupButton
                type="button"
                variant="ghost"
                size="icon-sm"
                tone="muted"
                aria-label="Joindre un fichier"
                disabled={generating}
                onClick={() => fileInputRef.current?.click()}
              >
                <PaperclipIcon />
              </InputGroupButton>
            )}
            <InputGroupButton
              type={generating ? 'button' : 'submit'}
              variant={generating || !canSend ? 'outline' : 'default'}
              size="icon-sm"
              tone={!generating && !canSend ? 'muted-solid' : 'default'}
              aria-label={generating ? 'Arrêter' : 'Envoyer'}
              disabled={!generating && !canSend}
              onClick={generating ? p.onStop : undefined}
            >
              {generating ? <SquareIcon /> : <ArrowUpIcon />}
            </InputGroupButton>
          </div>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
