import type { Capability } from '@pierre/shared/access'
import {
  DEFAULT_INSURANCE_CONFIG,
  DEFAULT_INSURANCE_MESSAGES,
  type InsuranceWorkflowStep,
  parseInsuranceConfig
} from '@pierre/shared/insurance'
import type { KnowledgeSource } from '@pierre/shared/knowledge'
import type { MessageModule } from '@pierre/shared/module-messages'
import { BUSINESS_MODULES } from '@pierre/shared/modules'
import type { PromptId } from '@pierre/shared/prompts'
import type { AdminUserProfile } from '@pierre/shared/users'
import { Plus } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'

import defaultIconUrl from '@/assets/icons/icon.svg'
import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { PromptMarkdownEditor } from '@/features/automations/components/prompt-markdown-editor'
import { serverApi } from '@/shared/api'
import { CapabilitiesEditor } from '@/shared/components/capabilities-editor'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { SettingsSection } from '@/shared/components/document-layout'
import { FileDrop } from '@/shared/components/file-drop'
import { CheckboxGroupField, SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Switch } from '@/shared/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { useBinaryPreviewUrl } from '@/shared/hooks/use-binary-preview-url'
import { hydrateCustomizationFromServer } from '@/shared/lib/instance-customization'

import {
  AdminDocumentShell,
  AdminRow,
  AdminRows,
  AdminSaveBar,
  AdminSection
} from './admin-document-layout'
import { ModuleMessagesFieldSet } from './module-messages-field-set'
import {
  AI_CAPABILITIES_KEY,
  capabilitiesEqual,
  capabilitiesForModule,
  type ChatbotAccessDraft,
  type ChatbotAccessKind,
  chatbotAccessToDraft,
  extractChatbotAccess,
  extractChatbotAttachments,
  extractChatbotCapabilities,
  insuranceConfigOrDefault,
  insuranceDocumentsFromWorkflow,
  jsonSyntaxError,
  type ModuleDocumentSpec,
  parseModuleCapabilitiesMap,
  patchChatbotJson,
  recordedPhrase,
  REPAYMENT_DOCUMENTS,
  setupPieces,
  TICKETS_DOCUMENTS,
  TICKETS_JSON_EXAMPLE,
  ticketsConfigOrExample,
  validateChatbotAccessDraft
} from './setup-pieces'
import { StoredMark } from './stored-mark'

type EntrySpec = {
  id:
    | 'chatbots/default'
    | 'tickets'
    | 'repayment'
    | 'insurance'
    | 'relocation'
    | 'about/AGENTS.md'
    | 'report/AGENTS.md'
  label: string
  hint: string
  prose: string
  json?: string
  promptId?: PromptId
  messagesModule?: MessageModule
  optionalConfig?: boolean
  jsonDesc?: string
  proseHelp?: string
  docs?: readonly ModuleDocumentSpec[]
}

export const ENTRIES: readonly EntrySpec[] = [
  {
    id: 'chatbots/default',
    label: 'Agents conversationnels',
    hint: 'Configurer l’agent conversationnel destiné au public, ainsi que les agents spécialisés réservés aux collaborateurs de votre organisme.',
    json: 'chatbots/default',
    prose: 'chatbots/default/AGENTS.md'
  },
  {
    id: 'tickets',
    label: 'Réclamations',
    hint: 'Paniers, actions, consignes métier, capacités IA et courrier des réclamations.',
    json: 'tickets',
    prose: 'tickets/AGENTS.md',
    promptId: 'replies',
    jsonDesc:
      'Paniers, actions et étiquettes du tableau des réclamations. Le prompt système est le champ suivant.',
    proseHelp:
      'Ton, procédures internes et règles de rédaction propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
    docs: TICKETS_DOCUMENTS
  },
  {
    id: 'repayment',
    label: 'Impayés',
    hint: 'Phases, actions, consignes métier, capacités IA, documents Word et messages.',
    json: 'repayment',
    prose: 'repayment/AGENTS.md',
    promptId: 'repayment',
    messagesModule: 'repayment',
    jsonDesc:
      'Définissez le fonctionnement du module, notamment les phases, actions, tags et modalités de l’échéancier.',
    proseHelp:
      'Ton, procédures de recouvrement et règles de rédaction propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.',
    docs: REPAYMENT_DOCUMENTS
  },
  {
    id: 'insurance',
    label: 'Assurances',
    hint: 'Séquence de relances, messages Email/RCS, modèles Word courrier/LRAR, consignes et capacités IA.',
    json: 'insurance',
    prose: 'insurance/AGENTS.md',
    promptId: 'insurance',
    messagesModule: 'insurance',
    optionalConfig: true,
    jsonDesc:
      'Fenêtre d’échéance, mode d’autonomie, séquence de relances (email, rcs, courrier, lrar), actions et étiquettes. Les étapes courrier et lrar génèrent automatiquement leur dépôt Word ci-dessous.',
    proseHelp:
      'Ton, procédures de relance et règles d’arbitrage des attestations d’assurance propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.'
  },
  {
    id: 'relocation',
    label: 'Relocation',
    hint: 'Sources de dates, actions, tags, motifs d’écartement, consignes métier, capacités IA et messages.',
    json: 'relocation',
    prose: 'relocation/AGENTS.md',
    promptId: 'relocation',
    messagesModule: 'relocation',
    optionalConfig: true,
    jsonDesc:
      'Sources de dates (ERP ou PIERRE), actions, étiquettes, motifs d’écartement et adresse d’expédition. Facultatif : les valeurs par défaut s’appliquent sinon.',
    proseHelp:
      'Ton, règles de travaux, candidatures et suivi de vacance propres à votre organisme. Facultatif — utilisé pour les générations et les mentions @.'
  },
  {
    id: 'about/AGENTS.md',
    label: 'Synthèses',
    hint: 'Consignes métier et capacités IA pour les synthèses de dossiers.',
    prose: 'about/AGENTS.md',
    promptId: 'about',
    proseHelp:
      'Consignes métier propres à votre organisme pour les synthèses de dossiers. Facultatif.'
  },
  {
    id: 'report/AGENTS.md',
    label: 'Automatisations',
    hint: 'Consignes métier globales pour les rapports d’automatisations.',
    prose: 'report/AGENTS.md',
    proseHelp:
      'Consignes métier propres à votre organisme pour les rapports d’automatisations. Les capacités de chaque automatisation se règlent directement dans le module Automatisations. Facultatif.'
  }
]

export type EntryId = EntrySpec['id']

const CHATBOT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CHATBOT_KEY = /^chatbots\/([a-z0-9][a-z0-9_-]{0,63})(?:\/AGENTS\.md)?$/
const DRAFT = '__draft__'

const CHATBOT_ACCESS_OPTIONS: readonly SelectOption<ChatbotAccessKind>[] = [
  {
    value: 'all',
    label: 'Tous les collaborateurs',
    description: 'Accessible à l’ensemble des comptes collaborateurs connectés.'
  },
  {
    value: 'admin',
    label: 'Administrateurs uniquement',
    description: 'Réservé aux comptes disposant du statut administrateur.'
  },
  {
    value: 'modules',
    label: 'Par modules métier',
    description: 'Accessible aux collaborateurs habilités sur au moins un des modules cochés.'
  },
  {
    value: 'profiles',
    label: 'Par profils utilisateurs',
    description: 'Accessible aux collaborateurs affectés à l’un des profils cochés.'
  }
]

function DocLink() {
  return (
    <a href="https://charnould.github.io/pierre/manuel/" target="_blank" rel="noreferrer">
      documentation
    </a>
  )
}
const AGENT_PROMPT_HELP = (
  <>
    Saisissez un prompt système conforme à la <DocLink /> pour définir le comportement de l’agent.
    Il est recommandé de partir du prompt proposé et de ne supprimer aucune rubrique dont vous ne
    comprenez pas l’utilité.
  </>
)
const AGENT_JSON_HELP = (
  <>
    Collez ci-dessous un JSON valide, conforme à la <DocLink />.
  </>
)

function storedText(texts: Record<string, string | null>, id: string) {
  return typeof texts[id] === 'string' && texts[id].trim() ? texts[id] : ''
}
function omitKeys<T>(obj: Record<string, T>, ...keys: string[]): Record<string, T> {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)))
}
function agentKnown(texts: Record<string, string | null>, id: string) {
  return Boolean(
    storedText(texts, `chatbots/${id}`) || storedText(texts, `chatbots/${id}/AGENTS.md`)
  )
}

function draftAgentId(json: string, taken: readonly string[]): { id: string } | { error: string } {
  try {
    const root = JSON.parse(json) as { id?: unknown } | null
    const id = root && typeof root === 'object' && !Array.isArray(root) ? root.id : undefined
    if (typeof id !== 'string' || !CHATBOT_ID.test(id) || id === 'default' || id === 'icons')
      return { error: 'Identifiant invalide' }
    return taken.includes(id) ? { error: 'Identifiant déjà utilisé.' } : { id }
  } catch {
    return { error: 'JSON invalide.' }
  }
}

function shownAgentName(id: string, draft: string | undefined, stored: string): string {
  for (const raw of [draft, stored]) {
    if (raw === undefined) continue
    try {
      const root = JSON.parse(raw) as { display?: unknown } | null
      return root &&
        typeof root === 'object' &&
        !Array.isArray(root) &&
        typeof root.display === 'string' &&
        root.display.trim()
        ? root.display.trim()
        : id
    } catch {
      // fall through
    }
  }
  return id
}

function parseWorkflowOr(raw: string, fallback: readonly InsuranceWorkflowStep[]) {
  try {
    return parseInsuranceConfig(JSON.parse(raw)).workflow
  } catch {
    return fallback
  }
}

async function saveSetupBatch(url: string, jobs: ReadonlyArray<readonly [string, string]>) {
  const written: Record<string, string> = {}
  const errors: Record<string, string> = {}
  for (const [id, body] of jobs) {
    const res = await serverApi.putAdminSetup({ url, id, body })
    if (res && 'data' in res) written[id] = body
    else errors[id] = res?.error.message ?? 'Enregistrement refusé'
  }
  return { written, errors }
}

function fetchAdminSetup(url: string) {
  return Promise.all([
    serverApi.getAdminSetup({ url }) ?? Promise.resolve(null),
    serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)
  ])
}

function useAdminSetup(url: string) {
  const [texts, setTexts] = useState<Record<string, string | null>>({})
  const [binaries, setBinaries] = useState<string[]>([])
  const [sources, setSources] = useState<KnowledgeSource[]>([])
  const [status, setStatus] = useState('Aucune modification')
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const apply = useCallback(([setupRes, knowRes]: Awaited<ReturnType<typeof fetchAdminSetup>>) => {
    if (setupRes) {
      setTexts(setupRes.texts)
      setBinaries(setupRes.binaries)
    }
    if (knowRes && 'data' in knowRes) setSources(knowRes.data.sources)
  }, [])
  const load = useCallback(async () => apply(await fetchAdminSetup(url)), [apply, url])

  useEffect(() => {
    if (!url) return
    let cancelled = false
    void fetchAdminSetup(url).then((res) => {
      if (!cancelled) apply(res)
    })
    return () => {
      cancelled = true
    }
  }, [apply, url])

  async function upload(file: File, id: string): Promise<boolean> {
    const res = await serverApi.putAdminSetup({
      url,
      id,
      bytes: new Uint8Array(await file.arrayBuffer())
    })
    if (!res || 'error' in res) {
      toast.add({
        title: res?.error.message ?? 'Téléversement refusé',
        type: 'error'
      })
      return false
    }
    setStatus('Téléversé')
    await load()
    await hydrateCustomizationFromServer(url)
    return true
  }

  async function finishSave(
    errors: Record<string, string>,
    written: Record<string, string>,
    onOk: () => void,
    onPartial?: () => void
  ) {
    setFieldErrors(errors)
    setSaving(false)
    const messages = Object.values(errors)
    if (messages.length === 0) {
      onOk()
      setStatus('Enregistré')
      await load()
      await hydrateCustomizationFromServer(url)
      return
    }
    for (const msg of messages) toast.add({ title: msg, type: 'error' })
    if (Object.keys(written).length > 0) setTexts((cur) => ({ ...cur, ...written }))
    onPartial?.()
  }

  return {
    texts,
    binaries,
    sources,
    status,
    setStatus,
    saving,
    setSaving,
    fieldErrors,
    setFieldErrors,
    load,
    upload,
    finishSave
  }
}

export function TemplateOptionLabel({ name, stored }: { name: string; stored: boolean }) {
  return (
    <span className="flex items-center gap-2">
      {stored ? <StoredMark name={`Modèle ${name}, enregistré`} /> : null}
      <span aria-hidden={stored || undefined}>{name}</span>
    </span>
  )
}

function SetupField(p: {
  id: string
  label?: string
  description: ReactNode
  error?: string
  children: ReactNode
}) {
  return (
    <Field data-invalid={p.error ? true : undefined}>
      {p.label ? <FieldLabel htmlFor={p.id}>{p.label}</FieldLabel> : null}
      <FieldDescription>{p.description}</FieldDescription>
      {p.children}
      {p.error ? <FieldError errors={[{ message: p.error }]} /> : null}
    </Field>
  )
}

export function ModuleDocumentsCard(p: {
  documents: readonly ModuleDocumentSpec[]
  stored: ReadonlySet<string>
  onFile: (file: File, id: string) => void
}) {
  if (p.documents.length === 0) return null
  return (
    <AdminSection id="setup-documents" title="Documents">
      <AdminRows>
        {p.documents.map((d) => (
          <AdminRow
            key={d.id}
            title={d.label}
            description={d.description}
            htmlFor={d.fieldId}
            mark={p.stored.has(d.id) ? recordedPhrase(d.label) : false}
          >
            <FileDrop
              id={d.fieldId}
              accept=".docx"
              placeholder="Déposer le DOCX"
              onFiles={([file]) => {
                if (!file) return
                if (!file.name.toLowerCase().endsWith('.docx'))
                  return void toast.add({
                    title: 'Le document doit être un DOCX',
                    type: 'error'
                  })
                p.onFile(file, d.id)
              }}
            />
          </AdminRow>
        ))}
      </AdminRows>
    </AdminSection>
  )
}

function ChatbotAccessFieldSet({
  id,
  access,
  profiles,
  error,
  onChange
}: {
  id: string
  access: ChatbotAccessDraft
  profiles: readonly AdminUserProfile[]
  error?: string
  onChange: (next: ChatbotAccessDraft) => void
}) {
  const fieldId = useId()
  return (
    <FieldSet>
      <FieldLegend>Accès</FieldLegend>
      <FieldGroup>
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor={`${fieldId}-${id}-access`}>Qui peut utiliser cet agent</FieldLabel>
          <FieldDescription>
            Les administrateurs gardent toujours accès aux agents internes.
          </FieldDescription>
          <SelectField
            id={`${fieldId}-${id}-access`}
            items={CHATBOT_ACCESS_OPTIONS}
            value={access.kind}
            onValueChange={(kind) => onChange({ ...access, kind })}
          />
        </Field>
        {access.kind === 'modules' ? (
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel>Modules autorisés</FieldLabel>
            <CheckboxGroupField
              options={BUSINESS_MODULES.map((m) => ({ value: m.id, label: m.label }))}
              selected={access.modules}
              columnsClass="grid-cols-1 sm:grid-cols-2"
              onChange={(modules) => onChange({ ...access, kind: 'modules', modules })}
            />
          </Field>
        ) : null}
        {access.kind === 'profiles' ? (
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel>Profils autorisés</FieldLabel>
            {profiles.length === 0 ? (
              <FieldDescription>
                Aucun profil défini. Créez des profils dans Administration → Utilisateurs.
              </FieldDescription>
            ) : (
              <CheckboxGroupField
                options={profiles.map((profile) => ({ value: profile.id, label: profile.name }))}
                selected={access.profiles}
                columnsClass="grid-cols-1 sm:grid-cols-2"
                onChange={(nextProfiles) =>
                  onChange({ ...access, kind: 'profiles', profiles: nextProfiles })
                }
              />
            )}
          </Field>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </FieldGroup>
    </FieldSet>
  )
}

function AgentTabPanel({
  id,
  cardId,
  title,
  phrase,
  ready,
  action,
  before,
  jsonValue,
  proseValue,
  jsonError,
  proseError,
  accessError,
  sources,
  profiles,
  capabilities,
  access,
  attachments,
  onEdit,
  onCapabilitiesChange,
  onAccessChange,
  onAttachmentsChange
}: {
  id: string
  cardId: string
  title: string
  phrase: string
  ready?: boolean
  action?: ReactNode
  before?: ReactNode
  jsonValue: string
  proseValue: string
  jsonError?: string
  proseError?: string
  accessError?: string
  sources: readonly KnowledgeSource[]
  profiles: readonly AdminUserProfile[]
  capabilities: readonly Capability[]
  access: ChatbotAccessDraft
  attachments: boolean
  onEdit: (patch: { json?: string; prose?: string }) => void
  onCapabilitiesChange: (next: Capability[]) => void
  onAccessChange: (next: ChatbotAccessDraft) => void
  onAttachmentsChange: (checked: boolean) => void
}) {
  const isDefault = id === 'default'
  const [jsonId, proseId] = [`chatbots/${id}`, `chatbots/${id}/AGENTS.md`]
  const attachmentsId = useId()
  const headerAction =
    ready !== undefined || action ? (
      <div className="flex items-center gap-2">
        {ready !== undefined ? (
          <StoredMark
            stored={ready}
            name={ready ? `${title}, enregistré` : `${title}, à paramétrer`}
          />
        ) : null}
        {action}
      </div>
    ) : undefined
  return (
    <TabsContent key={id} value={id} keepMounted>
      <div id={cardId}>
        <SettingsSection id={`${cardId}-title`} title={title} action={headerAction}>
          <FieldGroup>
            <FieldDescription>{phrase}</FieldDescription>
            {before}
            <SetupField
              id={jsonId}
              label="Configuration"
              description={AGENT_JSON_HELP}
              error={jsonError}
            >
              <Textarea
                id={jsonId}
                mono
                rows={3}
                spellCheck={false}
                aria-invalid={jsonError ? true : undefined}
                className="min-h-0 resize-none overflow-hidden"
                value={jsonValue}
                onChange={(e) => onEdit({ json: e.target.value })}
              />
            </SetupField>
            <SetupField
              id={proseId}
              label="Prompt système"
              description={AGENT_PROMPT_HELP}
              error={proseError}
            >
              <PromptMarkdownEditor
                id={proseId}
                value={proseValue}
                placeholder="AGENTS.md"
                lines={{ min: 3 }}
                onChange={(prose) => onEdit({ prose })}
              />
            </SetupField>
            {!isDefault ? (
              <ChatbotAccessFieldSet
                id={id}
                access={access}
                profiles={profiles}
                error={accessError}
                onChange={onAccessChange}
              />
            ) : null}
            {!isDefault ? (
              <FieldSet>
                <FieldLegend>Pièces jointes</FieldLegend>
                <Field orientation="horizontal">
                  <Switch
                    id={attachmentsId}
                    checked={attachments}
                    onCheckedChange={onAttachmentsChange}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={attachmentsId}>Autoriser les pièces jointes</FieldLabel>
                    <FieldDescription>
                      Permet aux collaborateurs de joindre des fichiers temporaires (PDF,
                      bureautique, images) dans la conversation.
                    </FieldDescription>
                  </FieldContent>
                </Field>
              </FieldSet>
            ) : null}
            <CapabilitiesEditor
              embedded
              scope={isDefault ? 'public' : 'internal'}
              value={capabilities}
              sources={sources}
              description={
                isDefault
                  ? 'L’agent public n’accède jamais aux données métier, aux sources internes ni aux pièces jointes.'
                  : 'Capacités et sources de l’Encyclopédie autorisées pour cet agent (toujours atténuées par les droits du collaborateur).'
              }
              onChange={onCapabilitiesChange}
            />
          </FieldGroup>
        </SettingsSection>
      </div>
    </TabsContent>
  )
}

function ChatbotsSetup({ url, onBack }: { url: string; onBack: () => void }) {
  const agentName = useAgentIdentity().name
  const iconFieldId = useId()
  const setup = useAdminSetup(url)
  const [profiles, setProfiles] = useState<AdminUserProfile[]>([])
  const [drafts, setDrafts] = useState<Record<string, { json?: string; prose?: string }>>({})
  const [accessDrafts, setAccessDrafts] = useState<Record<string, ChatbotAccessDraft>>({})
  const [tab, setTab] = useState('default')
  const [iconVersion, setIconVersion] = useState(0)
  const [confirmTarget, setConfirmTarget] = useState<string | null>(null)

  useEffect(() => {
    if (!url) return
    let cancelled = false
    void (serverApi.getAdminUsers?.({ url }) ?? Promise.resolve(null)).then((res) => {
      if (!cancelled && res && 'data' in res) setProfiles(res.data.profiles)
    })
    return () => {
      cancelled = true
    }
  }, [url])

  const others = [
    ...new Set(
      Object.keys(setup.texts)
        .filter((k) => storedText(setup.texts, k))
        .map((k) => CHATBOT_KEY.exec(k)?.[1])
        .filter((id): id is string => Boolean(id) && id !== 'default')
    )
  ].toSorted((a, b) => a.localeCompare(b, 'fr'))
  const activeTab = tab === 'default' || tab === DRAFT || others.includes(tab) ? tab : 'default'
  const iconUrl = useBinaryPreviewUrl({
    enabled:
      Boolean(url) &&
      setup.binaries.includes('chatbots/icons/icon.svg') &&
      Boolean(serverApi.getSetupFile),
    cacheKey: `${url}:${iconVersion}`,
    mime: 'image/svg+xml',
    fetcher: () =>
      serverApi.getSetupFile?.({ url, id: 'chatbots/icons/icon.svg' }) ?? Promise.resolve(null)
  })

  function agentJson(id: string) {
    return drafts[id]?.json ?? (id === DRAFT ? '' : storedText(setup.texts, `chatbots/${id}`))
  }
  function agentProse(id: string) {
    return (
      drafts[id]?.prose ?? (id === DRAFT ? '' : storedText(setup.texts, `chatbots/${id}/AGENTS.md`))
    )
  }
  function agentAccessDraft(id: string): ChatbotAccessDraft {
    return accessDrafts[id] ?? chatbotAccessToDraft(extractChatbotAccess(agentJson(id)))
  }
  function nameFor(id: string) {
    return shownAgentName(id, drafts[id]?.json, storedText(setup.texts, `chatbots/${id}`))
  }
  function isReady(id: string) {
    return setupPieces('chatbots/default', setup.texts, setup.binaries, id).every((p) => p.done)
  }
  function editAgent(id: string, patch: { json?: string; prose?: string }) {
    setDrafts((cur) => ({ ...cur, [id]: { ...cur[id], ...patch } }))
    if (patch.json !== undefined) {
      setAccessDrafts((cur) => omitKeys(cur, id))
      setup.setFieldErrors((cur) => omitKeys(cur, `access:${id}`, `chatbots/${id}`))
    }
    setup.setStatus('Modifications à enregistrer')
  }
  function patchAgentStructured(
    id: string,
    patch: { capabilities?: Capability[]; access?: ChatbotAccessDraft; attachments?: boolean }
  ) {
    const isDefault = id === 'default'
    let jsonPatch: Parameters<typeof patchChatbotJson>[1] = {
      ...(patch.capabilities !== undefined ? { capabilities: patch.capabilities } : {}),
      ...(patch.attachments !== undefined ? { attachments: patch.attachments } : {})
    }
    if (patch.access !== undefined && !isDefault) {
      setAccessDrafts((cur) => ({ ...cur, [id]: patch.access! }))
      setup.setFieldErrors((cur) => omitKeys(cur, `access:${id}`))
      const validated = validateChatbotAccessDraft(patch.access)
      if (validated.ok) jsonPatch = { ...jsonPatch, access: validated.access }
    }
    setDrafts((cur) => {
      const currentJson =
        cur[id]?.json ?? (id === DRAFT ? '' : storedText(setup.texts, `chatbots/${id}`))
      const nextJson = patchChatbotJson(currentJson, jsonPatch, isDefault)
      return nextJson !== null ? { ...cur, [id]: { ...cur[id], json: nextJson } } : cur
    })
    setup.setStatus('Modifications à enregistrer')
  }
  function clearAgent(id: string) {
    setDrafts((cur) => omitKeys(cur, id))
    setAccessDrafts((cur) => omitKeys(cur, id))
    setup.setFieldErrors((cur) =>
      omitKeys(cur, `chatbots/${id}`, `chatbots/${id}/AGENTS.md`, `access:${id}`)
    )
  }

  async function save() {
    setup.setSaving(true)
    const preErrors: Record<string, string> = {}
    const jobs: Array<[string, string]> = []
    for (const id of ['default', ...others]) {
      const [rawJson, prose] = [agentJson(id), agentProse(id)]
      if (!agentKnown(setup.texts, id) && !rawJson.trim() && !prose.trim()) continue
      if (id !== 'default' && accessDrafts[id]) {
        const checked = validateChatbotAccessDraft(accessDrafts[id])
        if (!checked.ok) {
          preErrors[`access:${id}`] = checked.error
          continue
        }
      }
      const syntax = jsonSyntaxError(rawJson)
      if (syntax) preErrors[`chatbots/${id}`] = syntax
      else {
        const json = id === 'default' ? (patchChatbotJson(rawJson, {}, true) ?? rawJson) : rawJson
        jobs.push([`chatbots/${id}`, json])
      }
      jobs.push([`chatbots/${id}/AGENTS.md`, prose])
    }
    let createdId: string | null = null
    const [draftJson, draftProse] = [agentJson(DRAFT), agentProse(DRAFT)]
    if (draftJson.trim() || draftProse.trim()) {
      const accessCheck = accessDrafts[DRAFT]
        ? validateChatbotAccessDraft(accessDrafts[DRAFT])
        : null
      if (accessCheck && !accessCheck.ok) {
        preErrors[`access:${DRAFT}`] = accessCheck.error
      } else {
        const syntax = jsonSyntaxError(draftJson)
        const parsed = syntax ? { error: syntax } : draftAgentId(draftJson, others)
        if ('error' in parsed) preErrors[`chatbots/${DRAFT}`] = parsed.error
        else {
          createdId = parsed.id
          const finalDraftJson = accessCheck?.ok
            ? (patchChatbotJson(draftJson, { access: accessCheck.access }, false) ?? draftJson)
            : draftJson
          jobs.push(
            [`chatbots/${parsed.id}`, finalDraftJson],
            [`chatbots/${parsed.id}/AGENTS.md`, draftProse]
          )
        }
      }
    }

    const first = await saveSetupBatch(url, jobs)
    const errors = { ...preErrors, ...first.errors }
    const written = { ...first.written }
    const draftReady =
      createdId != null &&
      written[`chatbots/${createdId}`] != null &&
      written[`chatbots/${createdId}/AGENTS.md`] != null
    if (createdId && !draftReady) {
      for (const s of ['', '/AGENTS.md']) {
        const key = `chatbots/${createdId}${s}`
        if (errors[key]) errors[`chatbots/${DRAFT}${s}`] = errors[key]
        delete errors[key]
        delete written[key]
      }
    }
    if (draftReady) clearAgent(DRAFT)

    await setup.finishSave(
      errors,
      written,
      () => {
        setDrafts({})
        setAccessDrafts({})
        if (createdId) setTab(createdId)
      },
      () => {
        if (Object.keys(written).length > 0) {
          setDrafts((cur) => {
            const next = { ...cur }
            for (const key of Object.keys(written)) {
              const id = CHATBOT_KEY.exec(key)?.[1]
              if (id && next[id])
                next[id] = key.endsWith('/AGENTS.md')
                  ? { ...next[id], prose: undefined }
                  : { ...next[id], json: undefined }
            }
            return next
          })
        }
        if (draftReady && createdId) setTab(createdId)
      }
    )
  }

  async function deleteOrDeactivate(id: string) {
    const isPublic = id === 'default'
    const known = isPublic || agentKnown(setup.texts, id)
    setConfirmTarget(null)
    if (known && !(await serverApi.deleteAdminChatbot({ url, id }))) {
      return void toast.add({
        title: isPublic ? 'Désactivation refusée' : 'Suppression refusée',
        type: 'error'
      })
    }
    clearAgent(id)
    setup.setStatus(isPublic ? 'Agent public désactivé' : 'Agent supprimé')
    if (!isPublic) setTab((cur) => (cur === id ? 'default' : cur))
    if (known) {
      await setup.load()
      setIconVersion((v) => v + 1)
      await hydrateCustomizationFromServer(url)
    }
  }

  const publicReady = isReady('default')
  const confirmingPublic = confirmTarget === 'default'

  return (
    <AdminDocumentShell
      title="Agents conversationnels"
      onBack={onBack}
      afterMain={
        <ConfirmDialog
          open={confirmTarget !== null}
          title={confirmingPublic ? 'Désactiver l’agent public' : 'Supprimer l’agent'}
          description={
            confirmingPublic
              ? 'Le site et Discuter ne proposeront plus cet agent. Le JSON, le prompt système et l’icône seront retirés.'
              : `L’agent ${confirmTarget ?? ''} et son prompt système seront supprimés.`
          }
          confirmLabel={confirmingPublic ? 'Désactiver' : 'Supprimer'}
          confirmVariant="destructive"
          onCancel={() => setConfirmTarget(null)}
          onConfirm={() => confirmTarget && void deleteOrDeactivate(confirmTarget)}
        />
      }
    >
      <Tabs value={activeTab} onValueChange={(v) => typeof v === 'string' && setTab(v)}>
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
        <AgentTabPanel
          id="default"
          cardId="agent-public"
          title="Agent public"
          phrase={`Important — Le paramétrage de cet agent le rend immédiatement accessible aux visiteurs du site internet de votre organisme, via l’adresse publique (${url}) de votre instance ${agentName}, ainsi qu'aux collaborateurs depuis l’application Desktop.`}
          ready={publicReady}
          action={
            publicReady ? (
              <Button type="button" variant="outline" onClick={() => setConfirmTarget('default')}>
                Désactiver
              </Button>
            ) : undefined
          }
          before={
            <AdminRow
              title="Icône"
              htmlFor={iconFieldId}
              description={`Icône de l’agent conversationnel public, utilisée sur ${url}, ainsi que lors de l’installation de ${agentName} en tant qu’application web progressive (PWA) sur smartphone. Par défaut, l’icône PIERRE est utilisée ; déposer un SVG pour la remplacer.`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={iconUrl ?? defaultIconUrl}
                  alt={iconUrl ? 'Icône enregistrée' : 'Icône par défaut'}
                  className="border-input bg-background h-8 w-auto max-w-48 shrink-0 rounded-md border object-contain p-0.5"
                />
                <FileDrop
                  id={iconFieldId}
                  className="min-w-0 flex-1"
                  accept=".svg"
                  placeholder="Déposer votre icône ici"
                  onFiles={([file]) => {
                    if (!file) return
                    if (file.type !== 'image/svg+xml' && !file.name.toLowerCase().endsWith('.svg'))
                      return void toast.add({
                        title: 'L’icône doit être un SVG',
                        type: 'error'
                      })
                    void setup
                      .upload(file, 'chatbots/icons/icon.svg')
                      .then((ok) => ok && setIconVersion((v) => v + 1))
                  }}
                />
              </div>
            </AdminRow>
          }
          jsonValue={agentJson('default')}
          proseValue={agentProse('default')}
          jsonError={setup.fieldErrors['chatbots/default']}
          proseError={setup.fieldErrors['chatbots/default/AGENTS.md']}
          sources={setup.sources}
          profiles={profiles}
          capabilities={extractChatbotCapabilities(agentJson('default'), 'public')}
          access={{ kind: 'all', modules: [], profiles: [] }}
          attachments={false}
          onEdit={(patch) => editAgent('default', patch)}
          onCapabilitiesChange={(capabilities) => patchAgentStructured('default', { capabilities })}
          onAccessChange={() => {}}
          onAttachmentsChange={() => {}}
        />
        {others.map((id) => (
          <AgentTabPanel
            key={id}
            id={id}
            cardId={`agent-${id}`}
            title={`Agent « ${nameFor(id)} »`}
            phrase="Agent interne disponible dans l’application Desktop selon la règle d’accès et les capacités configurées ci-dessous."
            ready={isReady(id)}
            action={
              <Button
                type="button"
                variant="outline"
                aria-label={`Supprimer Agent « ${nameFor(id)} »`}
                onClick={() => setConfirmTarget(id)}
              >
                Supprimer
              </Button>
            }
            jsonValue={agentJson(id)}
            proseValue={agentProse(id)}
            jsonError={setup.fieldErrors[`chatbots/${id}`]}
            proseError={setup.fieldErrors[`chatbots/${id}/AGENTS.md`]}
            accessError={setup.fieldErrors[`access:${id}`]}
            sources={setup.sources}
            profiles={profiles}
            capabilities={extractChatbotCapabilities(agentJson(id), 'internal')}
            access={agentAccessDraft(id)}
            attachments={extractChatbotAttachments(agentJson(id))}
            onEdit={(patch) => editAgent(id, patch)}
            onCapabilitiesChange={(capabilities) => patchAgentStructured(id, { capabilities })}
            onAccessChange={(access) => patchAgentStructured(id, { access })}
            onAttachmentsChange={(attachments) => patchAgentStructured(id, { attachments })}
          />
        ))}
        <AgentTabPanel
          id={DRAFT}
          cardId="nouvel-agent"
          title="Nouvel agent spécialisé"
          phrase="Indiquez un identifiant unique dans la clé « id » du JSON (il ne se renomme pas ensuite), puis réglez le prompt système, l’accès et les capacités ci-dessous."
          jsonValue={agentJson(DRAFT)}
          proseValue={agentProse(DRAFT)}
          jsonError={setup.fieldErrors[`chatbots/${DRAFT}`]}
          proseError={setup.fieldErrors[`chatbots/${DRAFT}/AGENTS.md`]}
          accessError={setup.fieldErrors[`access:${DRAFT}`]}
          sources={setup.sources}
          profiles={profiles}
          capabilities={extractChatbotCapabilities(agentJson(DRAFT), 'internal')}
          access={agentAccessDraft(DRAFT)}
          attachments={extractChatbotAttachments(agentJson(DRAFT))}
          onEdit={(patch) => editAgent(DRAFT, patch)}
          onCapabilitiesChange={(capabilities) => patchAgentStructured(DRAFT, { capabilities })}
          onAccessChange={(access) => patchAgentStructured(DRAFT, { access })}
          onAttachmentsChange={(attachments) => patchAgentStructured(DRAFT, { attachments })}
        />
      </Tabs>
      <AdminSaveBar
        asFooter
        disabled={setup.saving}
        status={setup.status}
        onSave={() => void save()}
      />
    </AdminDocumentShell>
  )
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
  const setup = useAdminSetup(url)
  const [draft, setDraft] = useState<{
    json?: string
    prose?: string
    capabilities?: Capability[]
    workflow?: readonly InsuranceWorkflowStep[]
  }>({})
  const messageDrafts = useRef<string[] | null>(null)

  const entry = ENTRIES.find((item) => item.id === entryId) ?? ENTRIES[1]!
  const storedJson = entry.json ? storedText(setup.texts, entry.json) : ''
  const serverJson =
    entry.json === 'tickets'
      ? ticketsConfigOrExample(storedJson)
      : entry.json === 'insurance'
        ? insuranceConfigOrDefault(storedJson)
        : storedJson
  const jsonDraft = draft.json ?? serverJson
  const proseValue = draft.prose ?? storedText(setup.texts, entry.prose)
  const serverCapabilities = entry.promptId
    ? capabilitiesForModule(setup.texts[AI_CAPABILITIES_KEY], entry.promptId)
    : []
  const selectedCapabilities = draft.capabilities ?? serverCapabilities
  const documents =
    entryId === 'insurance'
      ? insuranceDocumentsFromWorkflow(
          parseWorkflowOr(
            jsonDraft,
            draft.workflow ?? parseWorkflowOr(serverJson, DEFAULT_INSURANCE_CONFIG.workflow)
          )
        )
      : (entry.docs ?? [])

  async function save() {
    setup.setSaving(true)
    const preErrors: Record<string, string> = {}
    const jobs: Array<[string, string]> = []
    if (entry.json === 'tickets') {
      const next = ticketsConfigOrExample(jsonDraft)
      if (next !== jsonDraft) setDraft((d) => ({ ...d, json: next }))
      jobs.push([entry.json, next])
    } else if (entry.json && (entry.json !== 'relocation' || jsonDraft.trim())) {
      const syntax = jsonSyntaxError(jsonDraft)
      if (syntax) preErrors[entry.json] = syntax
      else jobs.push([entry.json, jsonDraft])
    }
    jobs.push([entry.prose, proseValue])
    if (entry.messagesModule && messageDrafts.current !== null) {
      const nonEmpty = messageDrafts.current.filter((t) => t.trim())
      if (
        entryId === 'repayment'
          ? nonEmpty.length > 0
          : nonEmpty.length > 0 || storedText(setup.texts, `${entryId}/messages`)
      ) {
        jobs.push([`${entryId}/messages`, JSON.stringify(nonEmpty)])
      }
    }
    if (
      entry.promptId &&
      draft.capabilities &&
      !capabilitiesEqual(draft.capabilities, serverCapabilities)
    ) {
      const nextMap = {
        ...parseModuleCapabilitiesMap(setup.texts[AI_CAPABILITIES_KEY]),
        [entry.promptId]: draft.capabilities
      }
      jobs.push([AI_CAPABILITIES_KEY, JSON.stringify(nextMap, null, 2)])
    }
    const { written, errors: batchErrors } = await saveSetupBatch(url, jobs)
    const errors = { ...preErrors, ...batchErrors }
    await setup.finishSave(
      errors,
      written,
      () => setDraft({}),
      () =>
        entry.json &&
        written[entry.json] !== undefined &&
        setDraft((d) => ({ ...d, json: undefined }))
    )
  }

  const pieces = setupPieces(entryId, setup.texts, setup.binaries)
  const configMark =
    entry.json && pieces.some((p) => p.id === entry.json && p.done)
      ? recordedPhrase('Configuration')
      : undefined
  const jsonFieldId = entry.messagesModule ? 'setup-configuration-json' : 'setup-configuration'
  const jsonField = entry.json ? (
    <SetupField id={jsonFieldId} description={entry.jsonDesc} error={setup.fieldErrors[entry.json]}>
      {entryId === 'tickets' ? (
        <pre className="font-mono text-xs whitespace-pre-wrap">{TICKETS_JSON_EXAMPLE}</pre>
      ) : null}
      <Textarea
        id={jsonFieldId}
        mono
        rows={3}
        spellCheck={false}
        aria-invalid={setup.fieldErrors[entry.json] ? true : undefined}
        className="min-h-0 resize-none overflow-hidden"
        value={jsonDraft}
        onChange={(e) => {
          const val = e.target.value
          setDraft((d) => {
            if (entryId !== 'insurance') return { ...d, json: val }
            try {
              return {
                ...d,
                json: val,
                workflow: parseInsuranceConfig(JSON.parse(val)).workflow
              }
            } catch {
              return { ...d, json: val }
            }
          })
          setup.setStatus('Modifications à enregistrer')
        }}
      />
    </SetupField>
  ) : null

  return (
    <AdminDocumentShell title={entry.label} onBack={onBack}>
      {entry.messagesModule && jsonField ? (
        <ModuleMessagesFieldSet
          module={entry.messagesModule}
          url={url}
          stored={setup.texts[`${entryId}/messages`] ?? null}
          defaultTexts={entryId === 'insurance' ? DEFAULT_INSURANCE_MESSAGES : undefined}
          mark={configMark}
          optionalConfig={entry.optionalConfig}
          onDrafts={(next) => {
            messageDrafts.current = next
          }}
          onTouch={() => setup.setStatus('Modifications à enregistrer')}
        >
          {jsonField}
        </ModuleMessagesFieldSet>
      ) : jsonField ? (
        <AdminSection id="setup-configuration" title="Configuration" mark={configMark} pending>
          {jsonField}
        </AdminSection>
      ) : null}
      <ModuleDocumentsCard
        documents={documents}
        stored={new Set(setup.binaries)}
        onFile={(file, id) => void setup.upload(file, id)}
      />
      <AdminSection id="setup-consigne" title="Consignes métier">
        <SetupField
          id={entry.prose}
          description={entry.proseHelp ?? AGENT_PROMPT_HELP}
          error={setup.fieldErrors[entry.prose]}
        >
          <PromptMarkdownEditor
            className="h-96 max-h-96"
            id={entry.prose}
            value={proseValue}
            placeholder="AGENTS.md"
            onChange={(prose) => {
              setDraft((d) => ({ ...d, prose }))
              setup.setStatus('Modifications à enregistrer')
            }}
          />
        </SetupField>
      </AdminSection>
      {entry.promptId ? (
        <AdminSection id="setup-capabilities" title="Capacités et connaissances">
          <CapabilitiesEditor
            scope="internal"
            value={selectedCapabilities}
            sources={setup.sources}
            description="Capacités et sources de l’Encyclopédie accessibles aux générations IA et aux mentions @ de ce module (toujours atténuées par les droits du collaborateur)."
            error={setup.fieldErrors[AI_CAPABILITIES_KEY]}
            onChange={(capabilities) => {
              setDraft((d) => ({ ...d, capabilities }))
              setup.setStatus('Modifications à enregistrer')
            }}
          />
        </AdminSection>
      ) : null}
      <AdminSaveBar
        asFooter
        disabled={setup.saving}
        status={setup.status}
        onSave={() => void save()}
      />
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
  return entryId === 'chatbots/default' ? (
    <ChatbotsSetup url={url} onBack={onBack} />
  ) : (
    <ModuleSetup key={entryId} url={url} entryId={entryId} onBack={onBack} />
  )
}
