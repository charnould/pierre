import {
  type ConversationDetail,
  type ConversationSummary,
  REVIEW_CATEGORIES,
  REVIEW_CATEGORY_LABELS,
  REVIEW_STATUS_LABELS,
  REVIEW_STATUSES,
  type ReviewCategory,
  type ReviewStatus
} from '@pierre/shared/admin-conversations'
import { ArrowLeft, CircleAlert, MessagesSquare } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { GeneratedMarkdown } from '@/shared/components/agent-work-trace'
import { DirectoryList, DirectoryRow } from '@/shared/components/directory-list'
import {
  DocumentPageShell,
  SaveBar,
  SettingsRow,
  SettingsSection
} from '@/shared/components/document-layout'
import { CheckboxGroupField, SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/components/ui/input-group'
import { Bubble, BubbleContent, Message, MessageContent } from '@/shared/components/ui/message'
import { Spinner } from '@/shared/components/ui/spinner'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'

import { AdminEmpty, KeyValueList, SectionHeader, useAdminFetch } from './admin-document-layout'

const REVIEW_STATUS_OPTIONS: SelectOption[] = REVIEW_STATUSES.map((value) => ({
  value,
  label: REVIEW_STATUS_LABELS[value]
}))
const STATUS_FILTERS: SelectOption[] = [
  { value: 'all', label: 'Toutes les revues' },
  { value: 'unreviewed', label: REVIEW_STATUS_LABELS.unreviewed },
  ...REVIEW_STATUS_OPTIONS
]
const AUDIENCES: SelectOption[] = [
  { value: 'all', label: 'Tous les publics' },
  { value: 'collaborator', label: 'Collaborateurs' },
  { value: 'public', label: 'Public' }
]
const SCORES: SelectOption[] = [
  { value: 'none', label: 'Sans note' },
  ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))
]
const CATEGORY_OPTIONS = REVIEW_CATEGORIES.map((value) => ({
  value,
  label: REVIEW_CATEGORY_LABELS[value]
}))

function ConversationList({
  url,
  onBack,
  onOpen
}: {
  url: string
  onBack: () => void
  onOpen: (convId: string) => void
}) {
  const [filters, setFilters] = useState({
    q: '',
    reviewStatus: 'all',
    audience: 'all',
    chatbot: 'all'
  })
  const [chatbots, setChatbots] = useState<string[]>([])
  const [items, setItems] = useState<ConversationSummary[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const seqRef = useRef(0)

  const load = useCallback(
    async (offset: number, seq: number) => {
      try {
        const res = await serverApi.getAdminConversations({
          url,
          q: filters.q,
          reviewStatus:
            filters.reviewStatus === 'all'
              ? undefined
              : (filters.reviewStatus as ReviewStatus | 'unreviewed'),
          audience:
            filters.audience === 'all'
              ? undefined
              : (filters.audience as 'public' | 'collaborator'),
          chatbot: filters.chatbot === 'all' ? undefined : filters.chatbot,
          offset
        })
        if (seq !== seqRef.current) return null
        const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
        if (err || !isIpcData(res)) {
          setError(err ?? 'Impossible de joindre le serveur.')
          return null
        }
        setError('')
        setTotal(res.data.total)
        setChatbots(res.data.chatbots)
        return res.data.conversations
      } catch {
        if (seq === seqRef.current) setError('Impossible de joindre le serveur.')
        return null
      }
    },
    [filters, url]
  )

  useEffect(() => {
    const seq = ++seqRef.current
    const timer = setTimeout(
      () =>
        void load(0, seq).then((rows) => {
          if (seq === seqRef.current && rows) setItems(rows)
        }),
      250
    )
    return () => {
      seqRef.current += 1
      clearTimeout(timer)
    }
  }, [load])

  const filterSelects: ReadonlyArray<
    readonly ['reviewStatus' | 'audience' | 'chatbot', SelectOption[]]
  > = [
    ['reviewStatus', STATUS_FILTERS],
    ['audience', AUDIENCES],
    [
      'chatbot',
      [
        { value: 'all', label: 'Tous les assistants' },
        ...chatbots.map((id) => ({ value: id, label: id }))
      ]
    ]
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <SectionHeader title="Conversations" count={total} onBack={onBack}>
        <InputGroup className="w-56">
          <InputGroupAddon>Recherche</InputGroupAddon>
          <InputGroupInput
            aria-label="Rechercher une conversation"
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
          />
        </InputGroup>
        {filterSelects.map(([key, options]) => (
          <SelectField
            key={key}
            value={filters[key]}
            items={options}
            size="sm"
            className="w-auto"
            onValueChange={(v) => setFilters((f) => ({ ...f, [key]: v }))}
          />
        ))}
      </SectionHeader>
      {error ? (
        <AdminEmpty icon={CircleAlert} title="Conversations indisponibles" description={error}>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const seq = ++seqRef.current
              void load(0, seq).then((r) => seq === seqRef.current && r && setItems(r))
            }}
          >
            Réessayer
          </Button>
        </AdminEmpty>
      ) : !items ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <AdminEmpty
          icon={MessagesSquare}
          title="Aucune conversation"
          description="Aucune conversation ne correspond à cette recherche."
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <DirectoryList>
            {items.map((item) => (
              <DirectoryRow key={item.convId} onSelect={() => onOpen(item.convId)}>
                <div className="min-w-0">
                  <div className="truncate text-sm leading-5 font-medium">
                    {item.preview || 'Sans question'}
                  </div>
                  <FieldDescription>{item.userEmail ?? 'Public'}</FieldDescription>
                </div>
                <div className="text-muted-foreground truncate text-start text-xs">
                  {item.configId}
                </div>
                <div className="text-start text-xs tabular-nums">
                  {formatInspectorTimelineDateline(item.updatedAt)}
                </div>
                <div className="text-start text-xs">
                  {REVIEW_STATUS_LABELS[item.reviewStatus ?? 'unreviewed']}
                  {item.reviewScore ? ` · ${item.reviewScore}` : ''}
                </div>
              </DirectoryRow>
            ))}
          </DirectoryList>
          {items.length < total ? (
            <div className="px-4 py-4">
              <Button
                type="button"
                variant="outline"
                disabled={loadingMore}
                onClick={() => {
                  const seq = ++seqRef.current
                  setLoadingMore(true)
                  void load(items.length, seq)
                    .then((rows) => {
                      if (seq === seqRef.current && rows)
                        setItems((cur) => [...(cur ?? []), ...rows])
                    })
                    .finally(() => {
                      if (seq === seqRef.current) setLoadingMore(false)
                    })
                }}
              >
                Afficher la suite
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

function Qualification({
  url,
  conversation,
  onChange
}: {
  url: string
  conversation: ConversationDetail
  onChange: (c: ConversationDetail) => void
}) {
  const review = conversation.review
  const [draft, setDraft] = useState<{
    status: ReviewStatus
    score: string
    categories: ReviewCategory[]
    comment: string
  }>({
    status: review?.status ?? 'reviewed',
    score: review?.score ? String(review.score) : 'none',
    categories: review?.categories ?? [],
    comment: ''
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')

  async function save() {
    setSaving(true)
    setSaved('')
    const res = await serverApi.saveAdminConversationReview({
      url,
      convId: conversation.convId,
      expectedUpdatedAt: review?.updatedAt ?? null,
      status: draft.status,
      score: draft.score === 'none' ? null : Number(draft.score),
      categories: draft.categories,
      comment: draft.comment
    })
    setSaving(false)
    const err = ipcErrorMessage(res, 'Impossible de joindre le serveur.')
    if (err || !isIpcData(res)) {
      toast.add({
        title: err ?? 'Impossible de joindre le serveur.',
        type: 'error'
      })
      if (res && 'error' in res && res.error.code === 'review_conflict') {
        const fresh = await serverApi.getAdminConversation({
          url,
          convId: conversation.convId
        })
        if (isIpcData(fresh)) onChange(fresh.data)
      }
      return
    }
    onChange(res.data)
    setSaved('Qualification enregistrée.')
  }

  return (
    <SettingsSection id="conversation-qualification" title="Qualification">
      <FieldGroup>
        <SettingsRow
          title="Statut"
          description="Revue si l’échange est clos. Action requise s’il faut corriger une connaissance ou un prompt système. Résolue quand la correction est faite."
        >
          <SelectField
            value={draft.status}
            items={REVIEW_STATUS_OPTIONS}
            className="w-auto"
            onValueChange={(status) => setDraft((d) => ({ ...d, status }))}
          />
        </SettingsRow>
        <SettingsRow
          title="Appréciation"
          description="1 pour un échange mal abouti, 5 pour un échange clair et utile. Sans note si vous ne le jugez pas."
        >
          <SelectField
            value={draft.score}
            items={SCORES}
            className="w-auto"
            onValueChange={(score) => setDraft((d) => ({ ...d, score }))}
          />
        </SettingsRow>
        <Field>
          <FieldLabel>Catégories</FieldLabel>
          <FieldDescription>
            Ce qui n’allait pas, pour retrouver ensuite les mêmes défauts.
          </FieldDescription>
          <CheckboxGroupField
            options={CATEGORY_OPTIONS}
            selected={draft.categories}
            columnsClass="grid-cols-1"
            onChange={(categories) => setDraft((d) => ({ ...d, categories }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="conversation-comment">Commentaire</FieldLabel>
          <FieldDescription>Suite à donner, lisible par un autre administrateur.</FieldDescription>
          <Textarea
            id="conversation-comment"
            value={draft.comment}
            onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))}
          />
        </Field>
        {review && review.comments.length > 0 ? (
          <ul className="flex flex-col gap-4">
            {review.comments.map((entry) => (
              <li key={entry.id}>
                <div className="text-muted-foreground text-xs tabular-nums">
                  {entry.author} · {formatInspectorTimelineDateline(entry.createdAt)}
                </div>
                <p className="text-sm leading-5 whitespace-pre-wrap">{entry.body}</p>
              </li>
            ))}
          </ul>
        ) : null}
        <SaveBar disabled={saving} status={saved} onSave={() => void save()} />
      </FieldGroup>
    </SettingsSection>
  )
}

export function ConversationsPanel({
  url,
  conversationId,
  onBack,
  onOpen
}: {
  url: string
  conversationId: string | null
  onBack: () => void
  onOpen: (convId: string) => void
}) {
  const {
    data: conversation,
    error,
    setData: setConversation
  } = useAdminFetch(
    () =>
      conversationId ? serverApi.getAdminConversation({ url, convId: conversationId }) : undefined,
    conversationId ? `${url}:${conversationId}` : null
  )

  if (!conversationId) return <ConversationList url={url} onBack={onBack} onOpen={onOpen} />
  if (error) {
    return (
      <AdminEmpty icon={CircleAlert} title="Conversation indisponible" description={error}>
        <Button type="button" variant="outline" size="icon-sm" aria-label="Retour" onClick={onBack}>
          <ArrowLeft />
        </Button>
      </AdminEmpty>
    )
  }
  if (!conversation || conversation.convId !== conversationId) {
    return (
      <div className="flex h-48 flex-col items-center justify-center gap-3">
        <Button type="button" variant="outline" size="icon-sm" aria-label="Retour" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <Spinner />
      </div>
    )
  }

  return (
    <DocumentPageShell
      title="Conversation"
      onBack={onBack}
      afterMain={
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pb-4">
          {conversation.messages.map((entry) =>
            entry.role === 'user' ? (
              <Message key={entry.id} align="end">
                <MessageContent>
                  <Bubble variant="muted" align="end">
                    <BubbleContent>{entry.content}</BubbleContent>
                  </Bubble>
                </MessageContent>
              </Message>
            ) : (
              <Message key={entry.id} align="start">
                <MessageContent>
                  <GeneratedMarkdown className="typeset-reply">{entry.content}</GeneratedMarkdown>
                </MessageContent>
              </Message>
            )
          )}
        </div>
      }
    >
      <SettingsSection id="conversation-context" title="Contexte">
        <KeyValueList
          rows={[
            ['Personne', conversation.userEmail ?? 'Public'],
            ['Assistant', conversation.configId],
            ['Début', formatInspectorTimelineDateline(conversation.startedAt)],
            ['Dernière activité', formatInspectorTimelineDateline(conversation.updatedAt)],
            ['Messages', String(conversation.messages.length)]
          ]}
        />
      </SettingsSection>
      <Qualification
        key={`${conversation.convId}:${conversation.review?.updatedAt ?? 'new'}`}
        url={url}
        conversation={conversation}
        onChange={setConversation}
      />
    </DocumentPageShell>
  )
}
