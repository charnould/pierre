import { UNIT_SUMMARY_COLUMNS, type UnitRow } from '@pierre/shared/units'
import { ChevronDown, Maximize2, Minimize2, SquarePen } from 'lucide-react'
import {
  type ComponentProps,
  type KeyboardEvent,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react'

import iconUrl from '@/assets/icons/icon.svg'
import {
  AttachButton,
  ATTACHMENT_ERRORS_ID,
  AttachmentTray,
  MorseButton,
  SendButton
} from '@/features/chat/components/chat-composer-controls'
import { ProfileSelector } from '@/features/chat/components/profile-selector'
import { QuestionCard } from '@/features/chat/components/question-card'
import { useChatAttachments } from '@/features/chat/hooks/use-chat-attachments'
import { useChatSession } from '@/features/chat/hooks/use-chat-session'
import { useDesktopChat } from '@/features/chat/hooks/use-desktop-chat'
import { isChatGenerating } from '@/features/chat/lib/chat-session-types'
import { moveWithArrows, resetOffset, startDrag } from '@/features/chat/lib/drag-offset'
import { createIpcChatTransport } from '@/features/chat/lib/ipc-chat-transport'
import { serverApi } from '@/shared/api'
import { Button } from '@/shared/components/ui/button'
import {
  Autocomplete,
  ComboboxItem,
  ComboboxList,
  ComboboxTextarea
} from '@/shared/components/ui/combobox'
import { InputGroup, InputGroupButton } from '@/shared/components/ui/input-group'
import { Spinner } from '@/shared/components/ui/spinner'
import { toast } from '@/shared/components/ui/toast'
import { tooManyUnits, UnitOption } from '@/shared/components/unit-search'
import { useMorseOptional } from '@/shared/hooks/use-morse'
import { useUnitSearch } from '@/shared/hooks/use-unit-search'
import { isComposingEnter } from '@/shared/lib/dom-utils'
import { preloadTab } from '@/shared/lib/tab-registry'
import { cn } from '@/shared/lib/utils'

const FloatingComposerThread = lazy(() =>
  import('@/features/chat/components/floating-composer-thread').then((m) => ({
    default: m.FloatingComposerThread
  }))
)

const ASK = 'ask'
type Option = UnitRow | typeof ASK
type FieldKeyDown = NonNullable<ComponentProps<typeof ComboboxTextarea>['onKeyDown']>

function EnterHint() {
  return (
    <kbd
      aria-hidden
      className="text-muted-foreground invisible font-sans text-xs in-data-highlighted:visible"
    >
      Entrée
    </kbd>
  )
}

/**
 * La barre unique : un nom ou une adresse ouvre un dossier, le reste part à l’assistant et la barre
 * s’allonge en conversation. Toujours affichée sur l’Accueil, à la demande ailleurs. Une fois
 * montée, elle garde sa discussion et sa VM jusqu’à la déconnexion.
 */
export function FloatingComposer(p: {
  url: string
  agentName: string
  accessSignature: string
  canSearch: boolean
  isHome: boolean
  isOpen: boolean
  hasUnread: boolean
  onOpenChange: (isOpen: boolean) => void
  onUnreadChange: (hasUnread: boolean) => void
  onOpenDossier: (unit: UnitRow) => void
}) {
  const [transport] = useState(() => createIpcChatTransport(p.url))
  const chat = useDesktopChat(p.url, p.accessSignature)
  const { boot } = chat
  const session = useChatSession(
    { convId: boot?.convId ?? '', configId: boot?.configId ?? '' },
    transport
  )
  const isGenerating = isChatGenerating(session.status)
  const attachments = useChatAttachments({
    isEnabled: boot?.attachments ?? false,
    isGenerating,
    usage: session.attachmentUsage
  })
  const { answer, search } = useUnitSearch((query) => serverApi.searchUnits({ url: p.url, query }))

  const [draft, setDraft] = useState('')
  const draftRef = useRef('')
  const [field, setField] = useState<HTMLTextAreaElement | null>(null)
  const [isDismissed, setIsDismissed] = useState(false)
  const [isEnlarged, setIsEnlarged] = useState(false)
  const [isChanging, setIsChanging] = useState(false)

  const isVisible = p.isHome || p.isOpen
  const isUnfolded = p.isOpen && session.messages.length > 0
  const isWaiting = isGenerating && !session.pendingQuestionnaire
  const canAsk = boot !== null && !isChanging && !isGenerating
  const canSend = canAsk && (draft.trim().length > 0 || attachments.files.length > 0)
  const isDictating = useMorseOptional()?.target === field && field !== null
  const canResume = !isUnfolded && session.messages.length > 0 && !draft && !isDictating

  const units = isDismissed ? [] : (answer?.result?.units ?? [])
  const isListOpen = units.length > 0
  const options: Option[] = isListOpen && canAsk && !isUnfolded ? [...units, ASK] : units
  const overflow = isDismissed || isUnfolded ? null : tooManyUnits(answer?.result)
  const questionnaire = isUnfolded ? session.pendingQuestionnaire : null
  const hasTray = attachments.files.length > 0 || attachments.errors.length > 0
  const hasContentAbove = isUnfolded || isListOpen || overflow !== null || chat.hasFailed || hasTray

  function changeDraft(next: string) {
    draftRef.current = next
    setDraft(next)
    setIsDismissed(false)
    if (p.canSearch) void search(next)
  }
  function send() {
    if (!canSend) return
    const text = draftRef.current
    const { files } = attachments
    changeDraft('')
    attachments.clear()
    void session.sendMessage(text, { files })
    p.onOpenChange(true)
    field?.focus()
  }
  /** `Entrée` n’envoie jamais un texte qui correspond à un dossier, sauf pour répondre. */
  async function submit() {
    if (isUnfolded || !p.canSearch) return send()
    const text = draftRef.current
    const found = await search(text)
    if (draftRef.current !== text) return
    if (found?.result?.total) setIsDismissed(false)
    else send()
  }
  function openDossier(unit: UnitRow) {
    changeDraft('')
    p.onOpenDossier(unit)
    p.onOpenChange(false)
  }
  async function startDiscussion(configId: string) {
    if (isChanging) return
    setIsChanging(true)
    const next = await chat.prepare(configId)
    setIsChanging(false)
    if (!next) {
      toast.add({ title: 'La nouvelle discussion n’a pas pu s’ouvrir.', type: 'error' })
      return
    }
    session.clearMessages()
    chat.replace(next)
    p.onUnreadChange(false)
    field?.focus()
  }

  const handleFieldKeyDown: FieldKeyDown = (e) => {
    const isSubmit = e.key === 'Enter' && !e.shiftKey && !isComposingEnter(e.nativeEvent)
    const canChoose =
      isSubmit &&
      answer?.query === draft.trim() &&
      e.currentTarget.hasAttribute('aria-activedescendant')
    // Sans dossier affiché, flèches, Échap et Début restent ceux d’un texte normal.
    const usesList = isListOpen && e.key !== 'Escape' && (e.key !== 'Enter' || canChoose)
    if (!usesList) e.preventBaseUIHandler()
    if (!isSubmit) return
    e.preventDefault()
    if (!usesList) void submit()
  }
  function handleKeyDown(e: KeyboardEvent<HTMLElement>) {
    // Échap ne ferme que les menus de la barre, qui remontent ici par React, et n’arrête que la dictée.
    const isInside = e.target instanceof Node && e.currentTarget.contains(e.target)
    if (e.key !== 'Escape' || e.defaultPrevented || !isInside) return
    // Rien à fermer ici : Échap revient au tiroir ouvert par-dessus l’Accueil.
    if (!p.isOpen && !draft) return
    e.stopPropagation()
    if (isListOpen || overflow) return setIsDismissed(true)
    if (p.isHome && !isUnfolded) changeDraft('')
    p.onOpenChange(false)
  }

  useEffect(() => {
    if (p.isOpen) field?.focus({ preventScroll: true })
  }, [p.isOpen, field])

  const insideEventRef = useRef<Event | null>(null)
  const closeOutside = useEffectEvent((e: PointerEvent) => {
    const isTrigger = e.target instanceof Element && e.target.closest('[data-composer-trigger]')
    if (insideEventRef.current !== e && !isTrigger) p.onOpenChange(false)
  })
  useEffect(() => {
    if (!p.isOpen || isUnfolded) return undefined
    function handlePointerDown(e: PointerEvent) {
      closeOutside(e)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [p.isOpen, isUnfolded])

  const wasWaitingRef = useRef(false)
  const reportAnswer = useEffectEvent(() => {
    if (!p.isOpen && session.messages.length > 0 && session.status !== 'stopped')
      p.onUnreadChange(true)
  })
  useEffect(() => {
    if (wasWaitingRef.current && !isWaiting) reportAnswer()
    wasWaitingRef.current = isWaiting
  }, [isWaiting])

  return (
    <section
      aria-label="Rechercher ou demander"
      data-floating-composer=""
      data-home={p.isHome || undefined}
      data-unfolded={isUnfolded || undefined}
      data-enlarged={(isUnfolded && isEnlarged) || undefined}
      hidden={!isVisible}
      inert={!isVisible}
      className={cn(
        'group/composer bg-background text-foreground shadow-float flex flex-col overflow-hidden rounded-xl',
        p.isOpen ? 'z-60' : 'z-40',
        attachments.isDropActive && 'ring-ring/20 ring-2'
      )}
      onKeyDown={handleKeyDown}
      onPointerDownCapture={(e) => {
        insideEventRef.current = e.nativeEvent
      }}
      {...attachments.dropHandlers}
    >
      {session.statusLiveRegion}
      {isUnfolded && boot ? (
        <div
          className="border-border flex h-12 flex-none cursor-grab touch-none items-center justify-between border-b px-4 select-none in-data-enlarged:cursor-default"
          onPointerDown={startDrag}
          onDoubleClick={(e) => {
            if (!(e.target instanceof Element && e.target.closest('button')))
              resetOffset(e.currentTarget)
          }}
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-new-discussion=""
            disabled={isChanging}
            onClick={() => void startDiscussion(boot.configId)}
          >
            <SquarePen data-icon="inline-start" />
            Nouvelle discussion
          </Button>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={isEnlarged ? 'Réduire' : 'Agrandir'}
              onClick={() => setIsEnlarged(!isEnlarged)}
            >
              {isEnlarged ? <Minimize2 /> : <Maximize2 />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Replier"
              onClick={() => p.onOpenChange(false)}
            >
              <ChevronDown />
            </Button>
          </div>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Déplacer la barre avec les flèches"
          tabIndex={0}
          className="group/handle absolute inset-x-0 top-0 z-10 mx-auto flex h-3.5 w-24 cursor-grab touch-none items-center justify-center outline-none"
          onPointerDown={(e) => startDrag(e, () => field?.focus())}
          onDoubleClick={(e) => resetOffset(e.currentTarget)}
          onKeyDown={moveWithArrows}
        >
          <span className="bg-input ease-pierre-out group-focus-visible/handle:bg-ring h-1 w-8 rounded-full opacity-0 transition-opacity duration-140 group-hover/composer:opacity-100 group-focus-visible/handle:opacity-100" />
        </div>
      )}
      {boot && session.messages.length > 0 && (
        <div
          hidden={!isUnfolded}
          className={cn('flex min-h-0 flex-auto flex-col', isListOpen && 'border-border border-b')}
        >
          <Suspense fallback={null}>
            <FloatingComposerThread
              boot={boot}
              messages={session.messages}
              status={session.status}
              onRegenerate={session.regenerate}
            />
          </Suspense>
        </div>
      )}
      <Autocomplete
        inline
        open
        items={options}
        filter={null}
        keepHighlight
        // Déplié, `Entrée` répond : un dossier ne se choisit qu’aux flèches ou au clic.
        autoHighlight={isUnfolded ? false : 'always'}
        highlightItemOnHover={!isUnfolded}
        value={draft}
        onValueChange={(next, { reason }) => {
          if (reason === 'input-change') changeDraft(next)
        }}
      >
        {isListOpen && (
          <ComboboxList className="flex-none">
            {(option: Option) =>
              option === ASK ? (
                <ComboboxItem key={ASK} value={ASK} onClick={send}>
                  <span className="min-w-0 flex-1 truncate">
                    Demander à {p.agentName} : « {draft.trim()} »
                  </span>
                  <EnterHint />
                </ComboboxItem>
              ) : (
                <UnitOption
                  key={option.id_bail ?? option.id_lot}
                  unit={option}
                  columns={UNIT_SUMMARY_COLUMNS}
                  onChoose={openDossier}
                >
                  <EnterHint />
                </UnitOption>
              )
            }
          </ComboboxList>
        )}
        {overflow && (
          <p role="status" className="text-muted-foreground py-3 pr-4 pl-15 text-xs">
            {overflow}
          </p>
        )}
        {questionnaire && (
          <div className="max-h-80 flex-none overflow-y-auto pr-4 pb-4 pl-15">
            <QuestionCard
              pending={questionnaire}
              error={session.questionnaireError}
              onAnswer={session.submitQuestionnaire}
            />
          </div>
        )}
        {chat.hasFailed && (
          <p role="status" className="text-muted-foreground py-3 pr-4 pl-15 text-xs">
            L’assistant est indisponible.{' '}
            <Button type="button" variant="inline-link" onClick={chat.retry}>
              Réessayer
            </Button>
          </p>
        )}
        {hasTray && (
          <div className="flex flex-none flex-col gap-2 py-3 pr-4 pl-15">
            <AttachmentTray
              files={attachments.files}
              previewUrls={attachments.previewUrls}
              errors={attachments.errors}
              onRemove={attachments.remove}
            />
          </div>
        )}
        <form
          aria-busy={isGenerating}
          className={cn('flex-none', hasContentAbove && 'border-border border-t')}
          onFocusCapture={() => p.canSearch && preloadTab('about')}
          onPointerDown={(e) => startDrag(e, () => field?.focus())}
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <InputGroup appearance="embedded" className="items-end">
            <img
              src={iconUrl}
              alt=""
              draggable={false}
              className="my-4 ml-4 size-8 cursor-grab touch-none"
              onDoubleClick={(e) => resetOffset(e.currentTarget)}
            />
            <ComboboxTextarea
              ref={setField}
              aria-label="Rechercher ou demander"
              aria-expanded={isListOpen}
              aria-describedby={attachments.errors.length ? ATTACHMENT_ERRORS_ID : undefined}
              placeholder={
                isUnfolded
                  ? 'Répondre…'
                  : !p.canSearch
                    ? 'Comment puis-je vous aider ?'
                    : chat.isConfigured
                      ? 'Un nom, une adresse, une question…'
                      : 'Un nom, une adresse…'
              }
              onKeyDown={handleFieldKeyDown}
            />
            <div className="flex h-16 shrink-0 items-center gap-1 pr-4 pl-3">
              {canResume ? (
                <InputGroupButton
                  size="sm"
                  variant={p.hasUnread ? 'default' : 'ghost'}
                  tone={p.hasUnread ? 'default' : 'muted'}
                  onClick={() => p.onOpenChange(true)}
                >
                  {isWaiting && <Spinner data-icon="inline-start" aria-hidden />}
                  {isWaiting
                    ? 'Réponse en cours'
                    : p.hasUnread
                      ? 'Lire la réponse'
                      : 'Reprendre la discussion'}
                </InputGroupButton>
              ) : (
                boot && (
                  <ProfileSelector
                    configs={boot.displayableConfigs}
                    activeId={boot.configId}
                    agentName={p.agentName}
                    disabled={isChanging}
                    onSelect={(configId) => void startDiscussion(configId)}
                  />
                )
              )}
              {!canResume && <MorseButton field={field} />}
              {boot?.attachments && !canResume && (
                <AttachButton disabled={isGenerating} onAdd={attachments.add} />
              )}
              {chat.isConfigured && (
                <SendButton isGenerating={isGenerating} canSend={canSend} onStop={session.stop} />
              )}
            </div>
          </InputGroup>
        </form>
      </Autocomplete>
    </section>
  )
}
