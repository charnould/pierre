import {
  DEFAULT_INSURANCE_CONFIG,
  DEFAULT_INSURANCE_MESSAGES,
  type InsuranceWorkflowStep,
  parseInsuranceConfig
} from '@pierre/shared/insurance'
import { Plus } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react'

import defaultIconUrl from '@/assets/icons/icon.svg'
import { useAgentIdentity } from '@/contexts/agent-identity-context'
import {
  type MarkdownReader,
  PromptMarkdownEditor
} from '@/features/automations/components/prompt-markdown-editor'
import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { FileDrop } from '@/shared/components/file-drop'
import { Button } from '@/shared/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel
} from '@/shared/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { hydrateCustomizationFromServer } from '@/shared/lib/instance-customization'
import type { KnowledgeSource } from '@/shared/types/knowledge'

import {
  AdminDocumentShell,
  AdminRow,
  AdminRows,
  AdminSaveBar,
  AdminSection
} from './admin-document-layout'
import { ModuleKnowledgeCard } from './module-knowledge-card'
import { ModuleMessagesFieldSet } from './module-messages-field-set'
import {
  insuranceConfigOrDefault,
  jsonSyntaxError,
  TICKETS_JSON_EXAMPLE,
  ticketsConfigOrExample
} from './setup-json'
import {
  insuranceDocumentsFromWorkflow,
  type ModuleDocumentSpec,
  recordedPhrase,
  REPAYMENT_DOCUMENTS,
  type SetupPiece,
  setupPieces
} from './setup-pieces'
import { StoredMark } from './stored-mark'

export const ENTRIES = [
  {
    id: 'chatbots/default',
    label: 'Agents conversationnels',
    json: 'chatbots/default',
    prose: 'chatbots/default/AGENTS.md',
    file: null
  },
  {
    id: 'tickets',
    label: 'Réclamations',
    json: 'tickets',
    prose: 'tickets/AGENTS.md',
    file: 'tickets/letter.docx'
  },
  {
    id: 'repayment',
    label: 'Impayés',
    json: 'repayment',
    prose: 'repayment/AGENTS.md',
    file: null
  },
  {
    id: 'insurance',
    label: 'Assurances',
    json: 'insurance',
    prose: 'insurance/AGENTS.md',
    file: null
  },
  {
    id: 'relocation',
    label: 'Relocation',
    json: 'relocation',
    prose: 'relocation/AGENTS.md',
    file: null
  },
  {
    id: 'about/AGENTS.md',
    label: 'Synthèses',
    json: null,
    prose: 'about/AGENTS.md',
    file: null
  },
  {
    id: 'report/AGENTS.md',
    label: 'Automatisations',
    json: null,
    prose: 'report/AGENTS.md',
    file: null
  }
] as const

export type EntryId = (typeof ENTRIES)[number]['id']

function knowledgeProfileIdFor(entryId: EntryId): string | null {
  if (entryId === 'tickets') return 'replies'
  if (entryId === 'repayment') return 'repayment'
  if (entryId === 'insurance') return 'insurance'
  if (entryId === 'relocation') return 'relocation'
  if (entryId === 'about/AGENTS.md') return 'about'
  if (entryId === 'report/AGENTS.md') return 'report'
  return null
}

function sourceIdsForProfile(sources: readonly KnowledgeSource[], profileId: string): Set<string> {
  return new Set(
    sources.filter((source) => source.profileIds.includes(profileId)).map((source) => source.id)
  )
}

function sameStringSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false
  for (const item of left) {
    if (!right.has(item)) return false
  }
  return true
}

const CHATBOT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CHATBOT_KEY = /^chatbots\/([a-z0-9][a-z0-9_-]{0,63})$/
const CHATBOT_PROSE = /^chatbots\/([a-z0-9][a-z0-9_-]{0,63})\/AGENTS\.md$/
const AGENT_CONSIGNE_LINES = { min: 3 }
const DRAFT = '__draft__'
const USER_MANUAL_URL = 'https://charnould.github.io/pierre/manuel/'
const SPECIALIZED_AGENT_PHRASE =
  'Important — Aucun agent n’est créé tant que sa configuration n’a pas été correctement renseignée et enregistrée. Sa création ne le rend pas automatiquement accessible aux collaborateurs. Pour cela, vous devez ensuite l’affecter aux utilisateurs (rubrique « Utilisateurs ») et choisir ses connaissances ci-dessous.'

function DocumentationLink() {
  return (
    <a href={USER_MANUAL_URL} target="_blank" rel="noreferrer">
      documentation
    </a>
  )
}

function AgentPromptHelp() {
  return (
    <>
      Saisissez un prompt système conforme à la <DocumentationLink /> pour définir le comportement
      de l’agent. Il est recommandé de partir du prompt proposé et de ne supprimer aucune rubrique
      dont vous ne comprenez pas l’utilité.
    </>
  )
}

const AGENT_JSON_HELP = (
  <>
    Collez ci-dessous un JSON valide, conforme à la <DocumentationLink />.
  </>
)

function draftAgentId(json: string, taken: readonly string[]): { id: string } | { error: string } {
  let root: unknown
  try {
    root = JSON.parse(json)
  } catch {
    return { error: 'JSON invalide.' }
  }
  const id =
    root != null && typeof root === 'object' && !Array.isArray(root)
      ? (root as { id?: unknown }).id
      : undefined
  if (typeof id !== 'string' || !CHATBOT_ID.test(id) || id === 'default' || id === 'icons') {
    return { error: 'Identifiant invalide' }
  }
  if (taken.includes(id)) return { error: 'Identifiant déjà utilisé.' }
  return { id }
}

function knownChatbotIds(texts: Record<string, string | null>): string[] {
  const ids = new Set<string>()
  for (const key of Object.keys(texts)) {
    if (!storedText(texts, key)) continue
    const id = CHATBOT_KEY.exec(key)?.[1] ?? CHATBOT_PROSE.exec(key)?.[1]
    if (id) ids.add(id)
  }
  return [...ids]
}

function agentKnown(texts: Record<string, string | null>, id: string): boolean {
  return Boolean(
    storedText(texts, `chatbots/${id}`) || storedText(texts, `chatbots/${id}/AGENTS.md`)
  )
}

function storedText(texts: Record<string, string | null>, id: string): string {
  const stored = texts[id]
  return stored && stored.trim() ? stored : ''
}

function syncChatbotDrafts(
  current: Record<string, string>,
  texts: Record<string, string | null>,
  dirty: ReadonlySet<string>
): Record<string, string> {
  const next = { ...current }
  for (const id of new Set(['default', ...knownChatbotIds(texts)])) {
    if (!dirty.has(id)) next[id] = storedText(texts, `chatbots/${id}`)
  }
  return next
}

function readDisplay(json: string): { parsed: true; display?: string } | { parsed: false } {
  try {
    const root = JSON.parse(json) as { display?: unknown }
    if (root == null || typeof root !== 'object' || Array.isArray(root)) return { parsed: true }
    const display = root.display
    return typeof display === 'string' && display.trim()
      ? { parsed: true, display: display.trim() }
      : { parsed: true }
  } catch {
    return { parsed: false }
  }
}

function shownAgentName(id: string, draft: string | undefined, stored: string): string {
  const current = draft === undefined ? { parsed: false as const } : readDisplay(draft)
  const resolved = current.parsed ? current : readDisplay(stored)
  return resolved.parsed && resolved.display ? resolved.display : id
}

function isSvg(file: File): boolean {
  return file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
}

function isDocx(file: File): boolean {
  return file.name.toLowerCase().endsWith('.docx')
}

function acceptFile(
  files: File[],
  matches: (file: File) => boolean,
  rejectTitle: string,
  onFile: (file: File) => void
) {
  const file = files[0]
  if (!file) return
  if (!matches(file)) {
    toast.add({ title: rejectTitle, type: 'error' })
    return
  }
  onFile(file)
}

export function TemplateOptionLabel({ name, stored }: { name: string; stored: boolean }) {
  return (
    <span className="flex items-center gap-2">
      {stored ? <StoredMark name={`Modèle ${name}, enregistré`} /> : null}
      <span aria-hidden={stored || undefined}>{name}</span>
    </span>
  )
}

function storedName(
  pieces: readonly SetupPiece[],
  id: string | null,
  label: string
): string | undefined {
  if (!id || !pieces.some((item) => item.id === id && item.done)) return undefined
  return recordedPhrase(label)
}

function agentConfigured(pieces: readonly SetupPiece[], id: string): boolean {
  return (
    storedName(pieces, `chatbots/${id}`, 'Configuration') !== undefined &&
    storedName(pieces, `chatbots/${id}/AGENTS.md`, 'Prompt système') !== undefined
  )
}

async function putSetupText(url: string, id: string, body: string): Promise<string | null> {
  const response = await serverApi.putAdminSetup({ url, id, body })
  return response?.data ? null : (response?.error?.message ?? 'Enregistrement refusé')
}

function LabeledFieldFrame({
  id,
  label,
  mark,
  description,
  error,
  children
}: {
  id: string
  label?: string
  mark?: string
  description: ReactNode
  error?: string
  children: ReactNode
}) {
  return (
    <Field data-invalid={error ? true : undefined}>
      {label ? (
        <div className="flex items-center gap-2">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {mark ? <StoredMark name={mark} /> : null}
        </div>
      ) : null}
      <FieldDescription>{description}</FieldDescription>
      {children}
      {error ? <FieldError errors={[{ message: error }]} /> : null}
    </Field>
  )
}

function JsonCard({
  id,
  mark,
  description,
  example,
  value,
  error,
  embedded = false,
  label,
  onChange
}: {
  id: string
  mark?: string
  description: ReactNode
  example?: string
  value: string
  error?: string
  embedded?: boolean
  label?: string
  onChange: (value: string) => void
}) {
  const field = (
    <LabeledFieldFrame
      id={id}
      label={label}
      mark={embedded ? mark : undefined}
      description={description}
      error={error}
    >
      {example ? <pre className="font-mono text-xs whitespace-pre-wrap">{example}</pre> : null}
      <Textarea
        id={id}
        mono
        rows={3}
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        className="min-h-0 resize-none overflow-hidden"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </LabeledFieldFrame>
  )
  return embedded ? (
    field
  ) : (
    <AdminSection id={id} title="Configuration" mark={mark} pending>
      {field}
    </AdminSection>
  )
}

function ConsigneCard({
  id,
  title = 'Prompt système',
  mark,
  description,
  value,
  error,
  embedded = false,
  label,
  readerRef,
  lines,
  onEdit,
  onChange
}: {
  id: string
  title?: string
  mark?: string
  description: ReactNode
  value: string
  error?: string
  embedded?: boolean
  label?: string
  readerRef?: RefObject<MarkdownReader | null>
  lines?: { min: number }
  onEdit?: () => void
  onChange?: (markdown: string) => void
}) {
  const field = (
    <LabeledFieldFrame
      id={id}
      label={label ?? (embedded ? title : undefined)}
      mark={embedded ? mark : undefined}
      description={description}
      error={error}
    >
      <PromptMarkdownEditor
        className={lines ? undefined : 'h-96 max-h-96'}
        key={`${id}:${value.length}`}
        id={id}
        value={value}
        placeholder="AGENTS.md"
        lines={lines}
        readerRef={readerRef}
        onChange={onChange ?? onEdit}
      />
    </LabeledFieldFrame>
  )
  return embedded ? (
    field
  ) : (
    <AdminSection id="setup-consigne" title={title} mark={mark} pending={mark !== undefined}>
      {field}
    </AdminSection>
  )
}

export function ModuleDocumentsCard({
  documents,
  stored,
  onFile
}: {
  documents: readonly ModuleDocumentSpec[]
  stored: ReadonlySet<string>
  onFile: (file: File, id: string) => void
}) {
  if (documents.length === 0) return null
  return (
    <AdminSection id="setup-documents" title="Documents">
      <AdminRows>
        {documents.map((document) => (
          <AdminRow
            key={document.id}
            title={document.label}
            description={document.description}
            htmlFor={document.fieldId}
            mark={stored.has(document.id) ? recordedPhrase(document.label) : false}
          >
            <FileDrop
              id={document.fieldId}
              accept=".docx"
              placeholder="Déposer le DOCX"
              onFiles={(files) =>
                acceptFile(files, isDocx, 'Le document doit être un DOCX', (file) =>
                  onFile(file, document.id)
                )
              }
            />
          </AdminRow>
        ))}
      </AdminRows>
    </AdminSection>
  )
}

function AgentCard({
  id,
  title,
  phrase,
  ready,
  onDeactivate,
  onDelete,
  children
}: {
  id: string
  title: string
  phrase: string
  ready?: boolean
  onDeactivate?: () => void
  onDelete?: () => void
  children: ReactNode
}) {
  const titleId = `${id}-title`
  return (
    <section id={id} aria-labelledby={titleId}>
      <Card>
        <CardHeader>
          <CardTitle id={titleId}>{title}</CardTitle>
          {ready !== undefined || onDeactivate || onDelete ? (
            <CardAction>
              <div className="flex items-center gap-2">
                {ready !== undefined ? (
                  <StoredMark
                    stored={ready}
                    name={ready ? `${title}, enregistré` : `${title}, à paramétrer`}
                  />
                ) : null}
                {onDeactivate ? (
                  <Button type="button" variant="outline" onClick={onDeactivate}>
                    Désactiver
                  </Button>
                ) : null}
                {onDelete ? (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Supprimer ${title}`}
                    onClick={onDelete}
                  >
                    Supprimer
                  </Button>
                ) : null}
              </div>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <FieldDescription>{phrase}</FieldDescription>
            {children}
          </FieldGroup>
        </CardContent>
      </Card>
    </section>
  )
}

function ChatbotsSetup({ url, onBack }: { url: string; onBack: () => void }) {
  const agentName = useAgentIdentity().name
  const newAgentFieldId = useId()
  const [texts, setTexts] = useState<Record<string, string | null>>({})
  const [binaries, setBinaries] = useState<string[]>([])
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([])
  const [knowledgeDrafts, setKnowledgeDrafts] = useState<Record<string, Set<string>>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [tab, setTab] = useState('default')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('Aucune modification')
  const [saving, setSaving] = useState(false)
  const [iconUrl, setIconUrl] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deactivateOpen, setDeactivateOpen] = useState(false)
  const proseDrafts = useRef<Record<string, string>>({})
  const seenProse = useRef<Record<string, string>>({})
  const dirtyJson = useRef(new Set<string>())
  const textsRef = useRef(texts)
  const others = useMemo(
    () =>
      knownChatbotIds(texts)
        .filter((id) => id !== 'default')
        .sort((a, b) => a.localeCompare(b, 'fr')),
    [texts]
  )
  const activeTab = tab === 'default' || tab === DRAFT || others.includes(tab) ? tab : 'default'
  const nameFor = (id: string) =>
    shownAgentName(id, drafts[id], storedText(texts, `chatbots/${id}`))
  const showIcon = Boolean(url) && binaries.includes('chatbots/icons/icon.svg')
  const visibleIconUrl = showIcon ? iconUrl : null

  function applyTexts(nextTexts: Record<string, string | null>, nextBinaries?: string[]) {
    textsRef.current = nextTexts
    setTexts(nextTexts)
    if (nextBinaries) setBinaries(nextBinaries)
    setDrafts((current) => syncChatbotDrafts(current, nextTexts, dirtyJson.current))
  }

  async function load() {
    const [setupResponse, knowledgeResponse] = await Promise.all([
      serverApi.getAdminSetup({ url }),
      serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)
    ])
    if (setupResponse) applyTexts(setupResponse.texts, setupResponse.binaries)
    if (knowledgeResponse && 'data' in knowledgeResponse) {
      setKnowledgeSources(knowledgeResponse.data.sources)
    }
  }

  useEffect(() => {
    if (!url) return
    let cancelled = false
    void Promise.all([
      serverApi.getAdminSetup({ url }) ?? Promise.resolve(null),
      serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)
    ]).then(([setupResponse, knowledgeResponse]) => {
      if (cancelled) return
      if (setupResponse) applyTexts(setupResponse.texts, setupResponse.binaries)
      if (knowledgeResponse && 'data' in knowledgeResponse) {
        setKnowledgeSources(knowledgeResponse.data.sources)
      }
    })
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(() => {
    const read = serverApi.getSetupFile
    if (!showIcon || !read) return
    let active = true
    let objectUrl: string | null = null
    void read({ url, id: 'chatbots/icons/icon.svg' }).then((buffer) => {
      if (!active || !buffer) return
      objectUrl = URL.createObjectURL(new Blob([buffer], { type: 'image/svg+xml' }))
      setIconUrl(objectUrl)
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [binaries, showIcon, url])

  function clearAgentState(id: string) {
    dirtyJson.current.delete(id)
    delete proseDrafts.current[id]
    delete seenProse.current[id]
    setDrafts((current) => {
      if (!Object.hasOwn(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    setKnowledgeDrafts((current) => {
      if (!Object.hasOwn(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[`chatbots/${id}`]
      delete next[`chatbots/${id}/AGENTS.md`]
      delete next[`knowledge:${id}`]
      return next
    })
  }

  function selectedSourcesFor(id: string): Set<string> {
    return knowledgeDrafts[id] ?? sourceIdsForProfile(knowledgeSources, id)
  }

  function toggleChatbotKnowledge(id: string, sourceId: string, checked: boolean) {
    setKnowledgeDrafts((current) => {
      const next = new Set(current[id] ?? sourceIdsForProfile(knowledgeSources, id))
      if (checked) next.add(sourceId)
      else next.delete(sourceId)
      return { ...current, [id]: next }
    })
    setStatus('Modifications à enregistrer')
  }

  function editJson(id: string, value: string) {
    dirtyJson.current.add(id)
    setDrafts((current) => ({ ...current, [id]: value }))
    setStatus('Modifications à enregistrer')
  }

  async function save() {
    setSaving(true)
    const errors: Record<string, string> = {}
    const written: Record<string, string> = {}
    const jobs: Array<[string, string]> = []
    for (const id of ['default', ...others]) {
      const jsonId = `chatbots/${id}`
      const proseId = `${jsonId}/AGENTS.md`
      const json = drafts[id] ?? ''
      const prose = proseDrafts.current[id] ?? storedText(texts, proseId)
      if (!agentKnown(texts, id) && !json.trim() && !prose.trim()) continue
      const syntax = jsonSyntaxError(json)
      if (syntax) errors[jsonId] = syntax
      else jobs.push([jsonId, json])
      jobs.push([proseId, prose])
    }
    let createdId: string | null = null
    const draftJson = drafts[DRAFT] ?? ''
    const draftProse = proseDrafts.current[DRAFT] ?? ''
    if (draftJson.trim() || draftProse.trim()) {
      const syntax = jsonSyntaxError(draftJson)
      const parsed = syntax ? { error: syntax } : draftAgentId(draftJson, others)
      if ('error' in parsed) errors[`chatbots/${DRAFT}`] = parsed.error
      else {
        createdId = parsed.id
        jobs.push(
          [`chatbots/${parsed.id}`, draftJson],
          [`chatbots/${parsed.id}/AGENTS.md`, draftProse]
        )
      }
    }
    for (const [id, body] of jobs) {
      const message = await putSetupText(url, id, body)
      if (message) errors[id] = message
      else {
        written[id] = body
        const agentId = CHATBOT_KEY.exec(id)?.[1]
        if (agentId) dirtyJson.current.delete(agentId)
        const proseAgent = CHATBOT_PROSE.exec(id)?.[1]
        if (proseAgent) delete proseDrafts.current[proseAgent]
      }
    }
    const draftReady =
      createdId != null &&
      written[`chatbots/${createdId}`] != null &&
      written[`chatbots/${createdId}/AGENTS.md`] != null
    if (createdId && !draftReady) {
      const jsonError = errors[`chatbots/${createdId}`]
      const proseError = errors[`chatbots/${createdId}/AGENTS.md`]
      if (jsonError) errors[`chatbots/${DRAFT}`] = jsonError
      if (proseError) errors[`chatbots/${DRAFT}/AGENTS.md`] = proseError
      delete errors[`chatbots/${createdId}`]
      delete errors[`chatbots/${createdId}/AGENTS.md`]
      delete written[`chatbots/${createdId}`]
      delete written[`chatbots/${createdId}/AGENTS.md`]
    }
    const knowledgeTargets = ['default', ...others, ...(draftReady && createdId ? [createdId] : [])]
    for (const id of knowledgeTargets) {
      const draftKey = draftReady && id === createdId ? DRAFT : id
      const nextSelection = knowledgeDrafts[draftKey]
      if (!nextSelection) continue
      const baseline = sourceIdsForProfile(knowledgeSources, id)
      if (sameStringSet(nextSelection, baseline)) continue
      const res = await serverApi.putKnowledgeProfile?.({
        url,
        profileId: id,
        sourceIds: [...nextSelection]
      })
      if (!res || 'error' in res) {
        errors[`knowledge:${id}`] =
          res && 'error' in res ? res.error.message : 'Impossible d’enregistrer les connaissances.'
      }
    }
    setFieldErrors(errors)
    setSaving(false)
    if (draftReady) clearAgentState(DRAFT)
    const messages = Object.values(errors)
    if (messages.length === 0) {
      dirtyJson.current.clear()
      proseDrafts.current = {}
      setKnowledgeDrafts({})
      setStatus('Enregistré')
      await load()
      if (createdId) setTab(createdId)
      await hydrateCustomizationFromServer(url)
      return
    }
    for (const message of messages) toast.add({ title: message, type: 'error' })
    if (Object.keys(written).length > 0) applyTexts({ ...textsRef.current, ...written })
    if (draftReady && createdId) setTab(createdId)
  }

  async function upload(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const response = await serverApi.putAdminSetup({ url, id: 'chatbots/icons/icon.svg', bytes })
    if (!response?.data) {
      toast.add({ title: response?.error?.message ?? 'Téléversement refusé', type: 'error' })
      return
    }
    setStatus('Téléversé')
    await load()
    await hydrateCustomizationFromServer(url)
  }

  async function deleteOrDeactivate(id: string) {
    const isPublic = id === 'default'
    const known = isPublic || agentKnown(texts, id)
    if (isPublic) setDeactivateOpen(false)
    else setDeleteId(null)
    if (known) {
      const response = await serverApi.deleteAdminChatbot({ url, id })
      if (!response) {
        toast.add({
          title: isPublic ? 'Désactivation refusée' : 'Suppression refusée',
          type: 'error'
        })
        return
      }
    }
    clearAgentState(id)
    setStatus(isPublic ? 'Agent public désactivé' : 'Agent supprimé')
    if (!isPublic) setTab((current) => (current === id ? 'default' : current))
    if (known) {
      await load()
      await hydrateCustomizationFromServer(url)
    }
  }

  function noteProse(id: string, markdown: string) {
    proseDrafts.current[id] = markdown
    const key = String(storedText(texts, `chatbots/${id}/AGENTS.md`).length)
    if (seenProse.current[id] !== key) {
      seenProse.current[id] = key
      return
    }
    setStatus('Modifications à enregistrer')
  }

  function agentFields(id: string) {
    const jsonId = `chatbots/${id}`
    const proseId = `${jsonId}/AGENTS.md`
    return (
      <>
        <JsonCard
          embedded
          label="Configuration"
          id={jsonId}
          description={AGENT_JSON_HELP}
          value={drafts[id] ?? ''}
          error={fieldErrors[jsonId]}
          onChange={(value) => editJson(id, value)}
        />
        <ConsigneCard
          embedded
          label="Prompt système"
          id={proseId}
          description={<AgentPromptHelp />}
          value={storedText(texts, proseId)}
          error={fieldErrors[proseId]}
          lines={AGENT_CONSIGNE_LINES}
          onChange={(markdown) => noteProse(id, markdown)}
        />
        {id !== DRAFT ? (
          <ModuleKnowledgeCard
            embedded
            sources={knowledgeSources}
            selectedIds={selectedSourcesFor(id)}
            isPublicChatbot={id === 'default'}
            error={fieldErrors[`knowledge:${id}`]}
            onToggle={(sourceId, checked) => toggleChatbotKnowledge(id, sourceId, checked)}
          />
        ) : null}
      </>
    )
  }

  const publicReady = agentConfigured(
    setupPieces('chatbots/default', texts, binaries, 'default'),
    'default'
  )

  return (
    <AdminDocumentShell
      title="Agents conversationnels"
      onBack={onBack}
      afterMain={
        <>
          <ConfirmDialog
            open={deactivateOpen}
            title="Désactiver l’agent public"
            description="Le site et Discuter ne proposeront plus cet agent. Le JSON, le prompt système et l’icône seront retirés."
            confirmLabel="Désactiver"
            confirmVariant="destructive"
            onCancel={() => setDeactivateOpen(false)}
            onConfirm={() => void deleteOrDeactivate('default')}
          />
          <ConfirmDialog
            open={deleteId !== null}
            title="Supprimer l’agent"
            description={`L’agent ${deleteId ?? ''} et son prompt système seront supprimés.`}
            confirmLabel="Supprimer"
            confirmVariant="destructive"
            onCancel={() => setDeleteId(null)}
            onConfirm={() => {
              if (deleteId) void deleteOrDeactivate(deleteId)
            }}
          />
        </>
      }
    >
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (typeof value === 'string') setTab(value)
        }}
      >
        <TabsList aria-label="Agents">
          <TabsTrigger value="default">Agent public</TabsTrigger>
          {others.map((id) => (
            <TabsTrigger key={id} value={id}>
              {nameFor(id)}
            </TabsTrigger>
          ))}
          <TabsTrigger value={DRAFT} aria-label="Nouvel agent">
            <Plus aria-hidden />
          </TabsTrigger>
        </TabsList>
        <TabsContent value="default" keepMounted>
          <AgentCard
            id="agent-public"
            title="Agent public"
            ready={publicReady}
            onDeactivate={publicReady ? () => setDeactivateOpen(true) : undefined}
            phrase={`Important — Le paramétrage de cet agent le rend immédiatement accessible aux visiteurs du site internet de votre organisme, via l’adresse publique (${url}) de votre instance ${agentName}, ainsi qu'aux collaborateurs depuis l’application Desktop.`}
          >
            <AdminRow
              title="Icône"
              htmlFor={`${newAgentFieldId}-icon`}
              description={
                <>
                  Icône de l’agent conversationnel public, utilisée sur {url}, ainsi que lors de
                  l’installation de {agentName} en tant qu’application web progressive (PWA) sur
                  smartphone. Par défaut, l’icône PIERRE est utilisée ; déposer un SVG pour la
                  remplacer.
                </>
              }
            >
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={visibleIconUrl ?? defaultIconUrl}
                  alt={visibleIconUrl ? 'Icône enregistrée' : 'Icône par défaut'}
                  className="border-input bg-background h-8 w-auto max-w-48 shrink-0 rounded-md border object-contain p-0.5"
                />
                <FileDrop
                  id={`${newAgentFieldId}-icon`}
                  className="min-w-0 flex-1"
                  accept=".svg"
                  placeholder="Déposer votre icône ici"
                  onFiles={(files) =>
                    acceptFile(
                      files,
                      isSvg,
                      'L’icône doit être un SVG',
                      (file) => void upload(file)
                    )
                  }
                />
              </div>
            </AdminRow>
            {agentFields('default')}
          </AgentCard>
        </TabsContent>
        {others.map((id) => (
          <TabsContent key={id} value={id} keepMounted>
            <AgentCard
              id={`agent-${id}`}
              title={`Agent « ${nameFor(id)} »`}
              ready={agentConfigured(setupPieces('chatbots/default', texts, binaries, id), id)}
              phrase={SPECIALIZED_AGENT_PHRASE}
              onDelete={() => setDeleteId(id)}
            >
              {agentFields(id)}
            </AgentCard>
          </TabsContent>
        ))}
        <TabsContent value={DRAFT} keepMounted>
          <AgentCard
            id="nouvel-agent"
            title="Nouvel agent spécialisé"
            phrase={SPECIALIZED_AGENT_PHRASE}
          >
            {agentFields(DRAFT)}
          </AgentCard>
        </TabsContent>
      </Tabs>
      <AdminSaveBar asFooter disabled={saving} status={status} onSave={() => void save()} />
    </AdminDocumentShell>
  )
}

export function SetupPanel({
  url,
  entryId,
  onBack
}: {
  url: string
  entryId: EntryId
  onBack: () => void
}) {
  if (entryId === 'chatbots/default') return <ChatbotsSetup url={url} onBack={onBack} />
  return <ModuleSetup key={entryId} url={url} entryId={entryId} onBack={onBack} />
}

const MODULE_PROSE_HELP: Record<string, ReactNode> = {
  tickets:
    'Ton, procédures internes et règles de rédaction propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
  repayment:
    'Ton, procédures de recouvrement et règles de rédaction propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
  insurance:
    'Ton, procédures de relance et règles d’arbitrage des attestations d’assurance propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
  relocation:
    'Ton, règles de travaux, candidatures et suivi de vacance propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
  'about/AGENTS.md':
    'Consignes métier propres à votre organisme pour les synthèses de dossiers. Facultatif.',
  'report/AGENTS.md':
    'Consignes métier propres à votre organisme pour les rapports d’automatisations et les mentions @. Facultatif.'
}

function parseInsuranceWorkflowOr(
  raw: string,
  fallback: readonly InsuranceWorkflowStep[]
): readonly InsuranceWorkflowStep[] {
  try {
    return parseInsuranceConfig(JSON.parse(raw)).workflow
  } catch {
    return fallback
  }
}

function ModuleSetup({
  url,
  entryId,
  onBack
}: {
  url: string
  entryId: EntryId
  onBack: () => void
}) {
  const [texts, setTexts] = useState<Record<string, string | null>>({})
  const [binaries, setBinaries] = useState<string[]>([])
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([])
  const [knowledgeOverride, setKnowledgeOverride] = useState<Set<string> | null>(null)
  const [jsonOverride, setJsonOverride] = useState<{ entryId: EntryId; value: string } | null>(null)
  const [lastValidWorkflow, setLastValidWorkflow] = useState<
    readonly InsuranceWorkflowStep[] | null
  >(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const proseReader = useRef<MarkdownReader | null>(null)
  const seenProseKey = useRef('')
  const messageDrafts = useRef<string[] | null>(null)
  const [status, setStatus] = useState('Aucune modification')
  const [saving, setSaving] = useState(false)
  const entry = ENTRIES.find((item) => item.id === entryId) ?? ENTRIES[1]
  const profileId = knowledgeProfileIdFor(entryId)
  const jsonId = entry.json
  const proseId = entry.prose
  const storedJson = jsonId ? storedText(texts, jsonId) : ''
  const serverJson =
    jsonId === 'tickets'
      ? ticketsConfigOrExample(storedJson)
      : jsonId === 'insurance'
        ? insuranceConfigOrDefault(storedJson)
        : storedJson
  const jsonDraft = jsonOverride?.entryId === entryId ? jsonOverride.value : serverJson
  const serverInsuranceWorkflow =
    entryId === 'insurance'
      ? parseInsuranceWorkflowOr(serverJson, DEFAULT_INSURANCE_CONFIG.workflow)
      : DEFAULT_INSURANCE_CONFIG.workflow
  const insuranceDocuments =
    entryId === 'insurance'
      ? insuranceDocumentsFromWorkflow(
          parseInsuranceWorkflowOr(jsonDraft, lastValidWorkflow ?? serverInsuranceWorkflow)
        )
      : []
  const serverKnowledgeIds = useMemo(
    () => (profileId ? sourceIdsForProfile(knowledgeSources, profileId) : new Set<string>()),
    [knowledgeSources, profileId]
  )
  const selectedKnowledgeIds = knowledgeOverride ?? serverKnowledgeIds

  function editJson(value: string) {
    setJsonOverride({ entryId, value })
    if (entryId === 'insurance') {
      try {
        setLastValidWorkflow(parseInsuranceConfig(JSON.parse(value)).workflow)
      } catch {
        // keep last valid workflow while editing JSON
      }
    }
    setStatus('Modifications à enregistrer')
  }

  function toggleKnowledge(sourceId: string, checked: boolean) {
    const next = new Set(selectedKnowledgeIds)
    if (checked) next.add(sourceId)
    else next.delete(sourceId)
    setKnowledgeOverride(next)
    setStatus('Modifications à enregistrer')
  }

  function noteProseEdit() {
    const key = `${proseId ?? ''}:${proseId ? storedText(texts, proseId).length : 0}`
    if (seenProseKey.current !== key) {
      seenProseKey.current = key
      return
    }
    setStatus('Modifications à enregistrer')
  }

  async function load() {
    const [setupResponse, knowledgeResponse] = await Promise.all([
      serverApi.getAdminSetup({ url }),
      serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)
    ])
    if (setupResponse) {
      setTexts(setupResponse.texts)
      setBinaries(setupResponse.binaries)
    }
    if (knowledgeResponse && 'data' in knowledgeResponse) {
      setKnowledgeSources(knowledgeResponse.data.sources)
    }
  }

  useEffect(() => {
    if (!url) return
    let cancelled = false
    void Promise.all([
      serverApi.getAdminSetup({ url }) ?? Promise.resolve(null),
      serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)
    ]).then(([setupResponse, knowledgeResponse]) => {
      if (cancelled) return
      if (setupResponse) {
        setTexts(setupResponse.texts)
        setBinaries(setupResponse.binaries)
      }
      if (knowledgeResponse && 'data' in knowledgeResponse) {
        setKnowledgeSources(knowledgeResponse.data.sources)
      }
    })
    return () => {
      cancelled = true
    }
  }, [url])

  async function save() {
    setSaving(true)
    const errors: Record<string, string> = {}
    const written: Record<string, string> = {}
    const jobs: Array<[string, string]> = []
    if (jsonId === 'tickets') {
      const next = ticketsConfigOrExample(jsonDraft)
      if (next !== jsonDraft) setJsonOverride({ entryId, value: next })
      jobs.push([jsonId, next])
    } else if (jsonId === 'relocation') {
      if (jsonDraft.trim()) {
        const syntax = jsonSyntaxError(jsonDraft)
        if (syntax) errors[jsonId] = syntax
        else jobs.push([jsonId, jsonDraft])
      }
    } else if (jsonId) {
      const syntax = jsonSyntaxError(jsonDraft)
      if (syntax) errors[jsonId] = syntax
      else jobs.push([jsonId, jsonDraft])
    }
    if (proseId) jobs.push([proseId, proseReader.current?.read() ?? ''])
    if (entryId === 'repayment' && messageDrafts.current?.some((text) => text.trim())) {
      jobs.push([
        'repayment/messages',
        JSON.stringify(messageDrafts.current.filter((text) => text.trim()))
      ])
    }
    if ((entryId === 'relocation' || entryId === 'insurance') && messageDrafts.current !== null) {
      const nonEmpty = messageDrafts.current.filter((text) => text.trim())
      if (nonEmpty.length > 0 || storedText(texts, `${entryId}/messages`)) {
        jobs.push([`${entryId}/messages`, JSON.stringify(nonEmpty)])
      }
    }
    for (const [id, body] of jobs) {
      const message = await putSetupText(url, id, body)
      if (message) errors[id] = message
      else written[id] = body
    }
    if (
      profileId &&
      knowledgeOverride &&
      !sameStringSet(knowledgeOverride, serverKnowledgeIds) &&
      Object.keys(errors).length === 0
    ) {
      const res = await serverApi.putKnowledgeProfile?.({
        url,
        profileId,
        sourceIds: [...knowledgeOverride]
      })
      if (!res || 'error' in res) {
        errors['knowledge'] =
          res && 'error' in res ? res.error.message : 'Impossible d’enregistrer les connaissances.'
      }
    }
    setFieldErrors(errors)
    setSaving(false)
    const messages = Object.values(errors)
    if (messages.length === 0) {
      setJsonOverride(null)
      setKnowledgeOverride(null)
      setStatus('Enregistré')
      await load()
      await hydrateCustomizationFromServer(url)
      return
    }
    for (const message of messages) toast.add({ title: message, type: 'error' })
    if (jsonId && written[jsonId] !== undefined) setJsonOverride(null)
    if (Object.keys(written).length > 0) setTexts((current) => ({ ...current, ...written }))
  }

  async function upload(file: File, id: string) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const response = await serverApi.putAdminSetup({ url, id, bytes })
    if (!response?.data) {
      toast.add({ title: response?.error?.message ?? 'Téléversement refusé', type: 'error' })
      return
    }
    setStatus('Téléversé')
    await load()
    await hydrateCustomizationFromServer(url)
  }

  const pieces = setupPieces(entryId, texts, binaries)
  const proseValue = proseId ? storedText(texts, proseId) : ''
  const proseError = proseId ? fieldErrors[proseId] : undefined

  const hasModuleMessages =
    entryId === 'repayment' || entryId === 'relocation' || entryId === 'insurance'

  return (
    <AdminDocumentShell title={entry.label} onBack={onBack}>
      {hasModuleMessages && jsonId && proseId ? (
        <ModuleMessagesFieldSet
          module={entryId}
          url={url}
          stored={texts[`${entryId}/messages`] ?? null}
          defaultTexts={entryId === 'insurance' ? DEFAULT_INSURANCE_MESSAGES : undefined}
          mark={storedName(pieces, jsonId, 'Configuration')}
          optionalConfig={entryId === 'relocation' || entryId === 'insurance'}
          onDrafts={(next) => {
            messageDrafts.current = next
          }}
          onTouch={() => setStatus('Modifications à enregistrer')}
        >
          <JsonCard
            embedded
            id="setup-configuration-json"
            description={
              entryId === 'relocation'
                ? 'Sources de dates (ERP ou PIERRE), actions, étiquettes, motifs d’écartement et adresse d’expédition. Facultatif : les valeurs par défaut s’appliquent sinon.'
                : entryId === 'insurance'
                  ? 'Fenêtre d’échéance, mode d’autonomie, séquence de relances (email, rcs, courrier, lrar), actions et étiquettes. Les étapes courrier et lrar génèrent automatiquement leur dépôt Word ci-dessous.'
                  : 'Définisser le fonctionnement du module, notamment les phases, actions, tags, et modalités de l’échéancier.'
            }
            value={jsonDraft}
            error={fieldErrors[jsonId]}
            onChange={editJson}
          />
        </ModuleMessagesFieldSet>
      ) : null}
      {entryId === 'repayment' ? (
        <ModuleDocumentsCard
          documents={REPAYMENT_DOCUMENTS}
          stored={new Set(binaries)}
          onFile={(file, id) => void upload(file, id)}
        />
      ) : null}
      {entryId === 'insurance' ? (
        <ModuleDocumentsCard
          documents={insuranceDocuments}
          stored={new Set(binaries)}
          onFile={(file, id) => void upload(file, id)}
        />
      ) : null}
      {!hasModuleMessages && jsonId ? (
        <JsonCard
          id="setup-configuration"
          mark={storedName(pieces, jsonId, 'Configuration')}
          description="Paniers, actions et étiquettes du tableau des réclamations. Le prompt système est le champ suivant."
          example={entryId === 'tickets' ? TICKETS_JSON_EXAMPLE : undefined}
          value={jsonDraft}
          error={fieldErrors[jsonId]}
          onChange={editJson}
        />
      ) : null}
      {proseId ? (
        <ConsigneCard
          id={proseId}
          title="Consignes métier"
          description={MODULE_PROSE_HELP[entryId] ?? <AgentPromptHelp />}
          value={proseValue}
          error={proseError}
          readerRef={proseReader}
          onEdit={noteProseEdit}
        />
      ) : null}
      {profileId ? (
        <ModuleKnowledgeCard
          sources={knowledgeSources}
          selectedIds={selectedKnowledgeIds}
          error={fieldErrors['knowledge']}
          onToggle={toggleKnowledge}
        />
      ) : null}
      {entryId === 'tickets' ? (
        <AdminSection
          id="setup-letter"
          title="Courrier"
          mark={storedName(pieces, 'tickets/letter.docx', 'Courrier')}
          pending
        >
          <Field>
            <FieldDescription>Modèle Word des courriers de réclamation.</FieldDescription>
            <div className="flex items-center gap-3">
              <FileDrop
                className="min-w-0 flex-1"
                accept=".docx"
                placeholder="Déposer votre courrier ici"
                onFiles={(files) =>
                  acceptFile(
                    files,
                    isDocx,
                    'Le document doit être un DOCX',
                    (file) => void upload(file, 'tickets/letter.docx')
                  )
                }
              />
            </div>
          </Field>
        </AdminSection>
      ) : null}
      <AdminSaveBar asFooter disabled={saving} status={status} onSave={() => void save()} />
    </AdminDocumentShell>
  )
}
