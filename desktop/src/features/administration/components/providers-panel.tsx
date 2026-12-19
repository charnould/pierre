import { Copy, RefreshCw, Send } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { FileDrop } from '@/shared/components/file-drop'
import { SelectItems, type SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/shared/components/ui/input-group'
import { Kbd } from '@/shared/components/ui/kbd'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

import { followRcsTest } from '../lib/rcs-test'
import {
  AdminDocumentShell,
  AdminRow,
  AdminRows,
  AdminSaveBar,
  AdminSection
} from './admin-document-layout'
import { StoredMark } from './stored-mark'

type LlmType = 'anthropic' | 'openai' | 'openai-compatible'
type SectionKey = 'organism' | 'ai' | 'rcs' | 'email' | 'maileva'

const ANTHROPIC_URL = 'https://api.anthropic.com'
const OPENAI_URL = 'https://api.openai.com/v1'
const SUGGESTED_MODEL = 'claude-sonnet-5-5'
const SUGGESTED_EFFORT = 'medium'
const TYPES: SelectOption<LlmType>[] = [
  { value: 'anthropic', label: 'Anthropic', description: ANTHROPIC_URL },
  { value: 'openai', label: 'OpenAI', description: OPENAI_URL },
  {
    value: 'openai-compatible',
    label: 'OpenAI-compatible',
    description: 'Mistral, Ollama, llama.cpp, vLLM…'
  }
]

const RCS_TEST_TEXT = 'Avez-vous bien reçu ce RCS ?'
const RCS_SEND_CONTEXTS = [
  ['tickets', 'reclamations'],
  ['repayment', 'impayes']
] as const satisfies ReadonlyArray<readonly [string, 'reclamations' | 'impayes']>
const EMAIL_FIELDS = ['logo_inline_cid', 'message'] as const

type ProvidersView = {
  ai: {
    configured: boolean
    hasKey?: boolean
    type: string
    baseUrl: string
    model: string
    effort: string
  }
  rcs: { configured: boolean; from: string; secret: string }
  email: { configured: boolean; domain: string; account: string }
  maileva: {
    configured: boolean
    clientId: string
    username: string
    senderId: string
    address: string
    target: '' | 'sandbox' | 'production'
    postalReady: boolean
    electronicReady: boolean
  }
  webhooks: { rcs: string; email: string }
}

type ProvidersForm = {
  orgName: string
  timezone: string
  llmType: LlmType
  llmBaseUrl: string
  llmModel: string
  llmEffort: string
  llmApiKey: string
  rcsToken: string
  rcsFrom: string
  rcsSecret: string
  emailDomain: string
  emailToken: string
  emailAccount: string
  emailSecret: string
  emailHtml: string
  mailevaClientId: string
  mailevaUsername: string
  mailevaClientSecret: string
  mailevaPassword: string
  mailevaSenderId: string
  mailevaTotp: string
  mailevaName: string
  mailevaStreet: string
  mailevaPostal: string
  mailevaCity: string
}

type StringFormKey = Exclude<keyof ProvidersForm, 'llmType'>

type MarkedRowSpec = {
  key: StringFormKey
  idSuffix: string
  title: string
  description?: ReactNode
  secret?: boolean
  maxLength?: number
  marked: (form: ProvidersForm, view: ProvidersView | null) => boolean
}

function proposeSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function rcsSendContext(moduleIds: readonly string[]): 'reclamations' | 'impayes' | null {
  return RCS_SEND_CONTEXTS.find(([id]) => moduleIds.includes(id))?.[1] ?? null
}

function isLlmType(value: string): value is LlmType {
  return value === 'anthropic' || value === 'openai' || value === 'openai-compatible'
}

function defaultUrl(type: LlmType): string {
  if (type === 'anthropic') return ANTHROPIC_URL
  if (type === 'openai') return OPENAI_URL
  return ''
}

function saved(current: string, stored: string | undefined): boolean {
  return Boolean(stored) && current === stored
}

function isPng(file: File): boolean {
  return file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')
}

function senderAddress(address: string) {
  const lines = address.split('\n')
  const match = /^(\d{5})\s+(.+)$/.exec((lines[5] ?? '').trim())
  return {
    name: (lines[1] ?? '').trim(),
    street: (lines[3] ?? '').trim(),
    postal: match?.[1] ?? '',
    city: match?.[2]?.trim() ?? ''
  }
}

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ title: 'Copié', type: 'success' })
  } catch {
    toast.add({ title: 'Copie impossible', type: 'error' })
  }
}

function CopyField({
  label,
  value,
  description
}: {
  label: string
  value: string
  description?: string
}) {
  return (
    <AdminRow title={label} description={description}>
      <InputGroup>
        <InputGroupInput mono readOnly value={value} aria-label={label} />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="button"
            size="icon-xs"
            aria-label={`Copier ${label}`}
            disabled={!value}
            onClick={() => void copy(value)}
          >
            <Copy />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </AdminRow>
  )
}

function MarkedInput({
  id,
  value,
  onChange,
  marked,
  maxLength,
  secret = false
}: {
  id: string
  value: string
  onChange: (value: string) => void
  marked: boolean
  maxLength?: number
  secret?: boolean
}) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        mono
        type={secret ? 'password' : 'text'}
        value={value}
        maxLength={maxLength}
        placeholder={secret && marked ? '••••••••' : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
      {marked ? (
        <InputGroupAddon align="inline-end">
          <StoredMark name="Enregistré" />
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}

const LLM_PRICING_DESCRIPTION = (
  <>
    Nom exact du modèle de langage qui sera utilisé à travers l'ensemble de l'application. Exemples
    et tarifications de modèles :{' '}
    <a
      href="https://platform.claude.com/docs/en/about-claude/pricing"
      target="_blank"
      rel="noreferrer"
    >
      Anthropic
    </a>
    {', '}
    <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">
      OpenAI
    </a>
    {', '}
    <a href="https://docs.mistral.ai/inference/pricing" target="_blank" rel="noreferrer">
      Mistral
    </a>
    .
  </>
)

const AI_ROWS: readonly MarkedRowSpec[] = [
  {
    key: 'llmModel',
    idSuffix: 'model',
    title: 'Modèle de langage',
    description: LLM_PRICING_DESCRIPTION,
    marked: (f, v) => saved(f.llmModel, v?.ai.model)
  },
  {
    key: 'llmEffort',
    idSuffix: 'effort',
    title: 'Effort de raisonnement',
    description:
      "Combien de temps le modèle de langage réfléchit-il avant de répondre à une question. Un effort de raisonnement plus important consomme davantage de tokens. Tous les modèles n’acceptent pas tous les niveaux. Se référer à la documentation de votre fournisseur d'inférence.",
    marked: (f, v) => saved(f.llmEffort, v?.ai.effort)
  },
  {
    key: 'llmBaseUrl',
    idSuffix: 'url',
    title: 'Adresse de l’API',
    description:
      "Point d’accès du fournisseur d'inférence. Pour Anthropic et OpenAI la complétion est automatique. En local ou sur réseau interne (Ollama, llama.cpp, vLLM), http:// est autorisé (ex. http://127.0.0.1:11434/v1).",
    marked: (f, v) => saved(f.llmBaseUrl, v?.ai.baseUrl)
  },
  {
    key: 'llmApiKey',
    idSuffix: 'key',
    title: 'Clé de l’API',
    description:
      "Clé d'API du fournisseur d'inférence (facultative pour un serveur OpenAI-compatible local sans authentification). Un champ vide conserve la clé déjà enregistrée.",
    secret: true,
    marked: (f, v) =>
      v?.ai.hasKey === true &&
      v.ai.type === f.llmType &&
      v.ai.baseUrl === f.llmBaseUrl &&
      f.llmApiKey === ''
  }
]

const RCS_ROWS: readonly MarkedRowSpec[] = [
  {
    key: 'rcsFrom',
    idSuffix: 'rcs-from',
    title: 'Expéditeur RCS/SMS',
    description:
      "Nom de l'expéditeurqui s'affichera dans vos RCS/SMS adreessés aux locataires et candidats. Il s'agit du nom de votre organisme déclaré chez CM.com, pas celui de l’agent.",
    marked: (f, v) => saved(f.rcsFrom, v?.rcs.from)
  },
  {
    key: 'rcsToken',
    idSuffix: 'rcs-token',
    title: 'Product token',
    description:
      "Identifiant disponible sous ce nom de « product token » dans l'interface d'administration de CM.com. Un champ vide conserve le token déjà enregistré.",
    secret: true,
    marked: (f, v) => v?.rcs.configured === true && f.rcsToken === ''
  }
]

const EMAIL_IDENTITY_ROWS: readonly MarkedRowSpec[] = [
  {
    key: 'emailDomain',
    idSuffix: 'email-domain',
    title: 'Domaine d’envoi',
    description: 'Domaine des adresses depuis lesquelles partent les e-mails.',
    marked: (f, v) => saved(f.emailDomain, v?.email.domain)
  },
  {
    key: 'emailAccount',
    idSuffix: 'email-account',
    title: 'Compte CM.com',
    description: 'Compte e-mail ouvert chez CM.com. L’identifiant est un UUID.',
    marked: (f, v) => saved(f.emailAccount, v?.email.account)
  }
]

const EMAIL_SECRET_ROWS: readonly MarkedRowSpec[] = [
  {
    key: 'emailToken',
    idSuffix: 'email-token',
    title: 'Jeton produit',
    description:
      'Jeton remis par CM.com pour le canal e-mail. Un champ vide conserve le jeton déjà enregistré.',
    secret: true,
    marked: (f, v) => v?.email.configured === true && f.emailToken === ''
  },
  {
    key: 'emailSecret',
    idSuffix: 'email-secret',
    title: 'Secret du webhook',
    description:
      'Secret fourni par CM.com, pour vérifier que l’appel vient bien de chez eux. Un champ vide conserve le secret déjà enregistré.',
    secret: true,
    marked: (f, v) => v?.email.configured === true && f.emailSecret === ''
  }
]

const MAILEVA_ROWS: readonly MarkedRowSpec[] = [
  {
    key: 'mailevaClientId',
    idSuffix: 'maileva-client',
    title: 'Client ID',
    description: 'Identifiant de l’application fourni par Maileva.',
    marked: (f, v) => saved(f.mailevaClientId, v?.maileva.clientId)
  },
  {
    key: 'mailevaClientSecret',
    idSuffix: 'maileva-secret',
    title: 'Client Secret',
    description: 'Secret de l’application. Un champ vide conserve le secret du même compte.',
    secret: true,
    marked: (f, v) => v?.maileva.configured === true && f.mailevaClientSecret === ''
  },
  {
    key: 'mailevaUsername',
    idSuffix: 'maileva-user',
    title: 'Username',
    description: 'S’il commence par sandbox., Pierre sélectionne la sandbox. Sinon, la production.',
    marked: (f, v) => saved(f.mailevaUsername, v?.maileva.username)
  },
  {
    key: 'mailevaPassword',
    idSuffix: 'maileva-password',
    title: 'Password',
    description:
      'Mot de passe du Username, distinct du Client Secret. Un champ vide conserve celui du même compte.',
    secret: true,
    marked: (f, v) => v?.maileva.configured === true && f.mailevaPassword === ''
  },
  {
    key: 'mailevaName',
    idSuffix: 'maileva-name',
    title: 'Nom / Société',
    description: '38 caractères maximum.',
    maxLength: 38,
    marked: (f, v) => saved(f.mailevaName, senderAddress(v?.maileva.address ?? '').name)
  },
  {
    key: 'mailevaStreet',
    idSuffix: 'maileva-street',
    title: 'Adresse',
    description: 'Facultative. 38 caractères maximum.',
    maxLength: 38,
    marked: (f, v) => saved(f.mailevaStreet, senderAddress(v?.maileva.address ?? '').street)
  },
  {
    key: 'mailevaPostal',
    idSuffix: 'maileva-postal',
    title: 'Code postal',
    maxLength: 5,
    marked: (f, v) => saved(f.mailevaPostal, senderAddress(v?.maileva.address ?? '').postal)
  },
  {
    key: 'mailevaCity',
    idSuffix: 'maileva-city',
    title: 'Ville',
    maxLength: 32,
    marked: (f, v) => saved(f.mailevaCity, senderAddress(v?.maileva.address ?? '').city)
  },
  {
    key: 'mailevaSenderId',
    idSuffix: 'maileva-sender',
    title: 'Sender ID',
    description:
      'UUID renvoyé à la création de l’expéditeur. Inutile pour le courrier et le LRAR. Requis pour l’ERE et la LREQ.',
    marked: (f, v) => saved(f.mailevaSenderId, v?.maileva.senderId)
  },
  {
    key: 'mailevaTotp',
    idSuffix: 'maileva-totp',
    title: 'Clé OTP',
    description:
      'Clé Base32 permanente reçue de Maileva, pas le code à 6 chiffres. Utile seulement pour la LREQ. Un champ vide conserve la clé du même compte.',
    secret: true,
    marked: (f, v) => v?.maileva.electronicReady === true && f.mailevaTotp === ''
  }
]

function initialForm(): ProvidersForm {
  return {
    orgName: 'PIERRE',
    timezone: 'Europe/Paris',
    llmType: 'anthropic',
    llmBaseUrl: ANTHROPIC_URL,
    llmModel: SUGGESTED_MODEL,
    llmEffort: SUGGESTED_EFFORT,
    llmApiKey: '',
    rcsToken: '',
    rcsFrom: '',
    rcsSecret: proposeSecret(),
    emailDomain: '',
    emailToken: '',
    emailAccount: '',
    emailSecret: '',
    emailHtml: '',
    mailevaClientId: '',
    mailevaUsername: '',
    mailevaClientSecret: '',
    mailevaPassword: '',
    mailevaSenderId: '',
    mailevaTotp: '',
    mailevaName: '',
    mailevaStreet: '',
    mailevaPostal: '',
    mailevaCity: ''
  }
}

export function ProvidersPanel({
  url,
  moduleIds,
  onBack
}: {
  url: string
  moduleIds: readonly string[]
  onBack: () => void
}) {
  const fieldId = useId()
  const [view, setView] = useState<ProvidersView | null>(null)
  const [form, setForm] = useState<ProvidersForm>(initialForm)
  const [logoStored, setLogoStored] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [sendingTest, setSendingTest] = useState(false)
  const [sendingRcsTest, setSendingRcsTest] = useState(false)
  const [rcsTestPhone, setRcsTestPhone] = useState('')
  const [rcsTestStatus, setRcsTestStatus] = useState('')
  const rcsPoll = useRef(0)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState<Record<SectionKey, string>>({
    organism: 'Aucune modification',
    ai: 'Aucune modification',
    rcs: 'Aucune modification',
    email: 'Aucune modification',
    maileva: 'Aucune modification'
  })

  function setSectionStatus(target: SectionKey, message: string) {
    setStatus((current) => ({ ...current, [target]: message }))
  }

  function touch(target: SectionKey) {
    setSectionStatus(target, 'Modifications à enregistrer')
  }

  function updateField<K extends keyof ProvidersForm>(
    key: K,
    value: ProvidersForm[K],
    target: SectionKey
  ) {
    setForm((current) => ({ ...current, [key]: value }))
    touch(target)
  }

  function applyView(next: ProvidersView) {
    const type = isLlmType(next.ai.type) ? next.ai.type : 'anthropic'
    const address = senderAddress(next.maileva.address)
    setView(next)
    setForm((current) => ({
      ...current,
      llmType: type,
      llmBaseUrl: next.ai.baseUrl || defaultUrl(type),
      llmModel: next.ai.model || SUGGESTED_MODEL,
      llmEffort: next.ai.effort || SUGGESTED_EFFORT,
      rcsFrom: next.rcs.from,
      rcsSecret: next.rcs.secret || current.rcsSecret,
      emailDomain: next.email.domain,
      emailAccount: next.email.account,
      mailevaClientId: next.maileva.clientId,
      mailevaUsername: next.maileva.username,
      mailevaSenderId: next.maileva.senderId,
      mailevaName: address.name,
      mailevaStreet: address.street,
      mailevaPostal: address.postal,
      mailevaCity: address.city
    }))
  }

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [providers, setup] = await Promise.all([
        serverApi.getAdminProviders({ url }),
        serverApi.getAdminSetup({ url })
      ])
      if (cancelled) return
      if (providers?.data) applyView(providers.data)
      if (setup) {
        setLogoStored(setup.binaries.includes('email/logo.png'))
        const updates: Partial<ProvidersForm> = { emailHtml: setup.texts['email/html'] ?? '' }
        const raw = setup.texts?.global
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { name?: unknown; timezone?: unknown }
            if (typeof parsed.name === 'string' && parsed.name.trim()) updates.orgName = parsed.name
            if (typeof parsed.timezone === 'string' && parsed.timezone.trim()) {
              updates.timezone = parsed.timezone
            }
          } catch {
            // Keep default organism values when global setup JSON is malformed.
          }
        }
        setForm((current) => ({ ...current, ...updates }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(() => {
    const read = serverApi.getSetupFile
    if (!logoStored || !read) return
    let active = true
    let objectUrl: string | null = null
    void read({ url, id: 'email/logo.png' }).then((buffer) => {
      if (!active || !buffer) return
      objectUrl = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }))
      setLogoUrl(objectUrl)
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [logoStored, url])

  useEffect(
    () => () => {
      rcsPoll.current += 1
    },
    []
  )

  async function reload() {
    const fresh = await serverApi.getAdminProviders({ url })
    if (fresh?.data) applyView(fresh.data)
  }

  async function runSave(
    target: SectionKey,
    work: () => Promise<{ error?: string; clear?: Partial<ProvidersForm>; message?: string }>,
    reloadAfter = true
  ) {
    setPending(true)
    const outcome = await work()
    if (outcome.error) {
      setPending(false)
      setSectionStatus(target, outcome.error)
      return
    }
    if (outcome.clear) setForm((current) => ({ ...current, ...outcome.clear }))
    if (reloadAfter) await reload()
    setPending(false)
    setSectionStatus(target, outcome.message ?? 'Enregistré')
    toast.add({ title: 'Enregistré', type: 'success' })
  }

  async function saveOrganism() {
    await runSave(
      'organism',
      async () => {
        const res = await serverApi.putAdminSetup({
          url,
          id: 'global',
          body: JSON.stringify({ name: form.orgName.trim(), timezone: form.timezone.trim() })
        })
        return !res || res.error
          ? { error: res?.error?.message ?? 'Enregistrement impossible' }
          : {}
      },
      false
    )
  }

  async function saveAi() {
    await runSave('ai', async () => {
      const res = await serverApi.putAdminProviders({
        url,
        body: {
          group: 'ai',
          llmType: form.llmType,
          llmBaseUrl: form.llmBaseUrl,
          llmApiKey: form.llmApiKey,
          llmModel: form.llmModel,
          llmEffort: form.llmEffort
        }
      })
      return !res || res.error
        ? { error: res?.error?.message ?? 'Enregistrement impossible' }
        : { clear: { llmApiKey: '' } }
    })
  }

  async function saveRcs() {
    await runSave('rcs', async () => {
      const res = await serverApi.putAdminProviders({
        url,
        body: {
          group: 'rcs',
          rcsToken: form.rcsToken,
          rcsFrom: form.rcsFrom,
          rcsSecret: form.rcsSecret
        }
      })
      if (!res || res.error) return { error: res?.error?.message ?? 'Enregistrement impossible' }
      return {
        clear: {
          rcsToken: '',
          ...(res.data?.rcsSecret ? { rcsSecret: res.data.rcsSecret } : {})
        }
      }
    })
  }

  async function saveEmail() {
    await runSave('email', async () => {
      const html = await serverApi.putAdminSetup({ url, id: 'email/html', body: form.emailHtml })
      if (!html || html.error) return { error: html?.error?.message ?? 'Enregistrement impossible' }
      if (
        form.emailDomain &&
        form.emailAccount &&
        (view?.email.configured || (form.emailToken && form.emailSecret))
      ) {
        const email = await serverApi.putAdminProviders({
          url,
          body: {
            group: 'email',
            emailDomain: form.emailDomain,
            emailToken: form.emailToken,
            emailAccount: form.emailAccount,
            emailSecret: form.emailSecret
          }
        })
        if (!email || email.error) {
          return { error: email?.error?.message ?? 'Enregistrement impossible' }
        }
        return { clear: { emailToken: '', emailSecret: '' } }
      }
      return {}
    })
  }

  async function saveMaileva() {
    const name = form.mailevaName.trim()
    const street = form.mailevaStreet.trim()
    const postal = form.mailevaPostal.trim()
    const city = form.mailevaCity.trim()
    const locality = `${postal} ${city}`.trim()
    if ((name || street || postal || city) && (!name || !/^\d{5}$/.test(postal) || !city)) {
      setSectionStatus('maileva', 'L’adresse exige un nom, un code postal et une ville.')
      return
    }
    if (locality.length > 38) {
      setSectionStatus('maileva', 'Le code postal et la ville font 38 caractères maximum.')
      return
    }
    await runSave('maileva', async () => {
      const res = await serverApi.putAdminProviders({
        url,
        body: {
          group: 'maileva',
          clientId: form.mailevaClientId,
          username: form.mailevaUsername,
          clientSecret: form.mailevaClientSecret,
          password: form.mailevaPassword,
          senderId: form.mailevaSenderId,
          totpSecret: form.mailevaTotp,
          address: name || street || locality ? `${name}\n${street}\n${locality}` : ''
        }
      })
      if (!res || res.error) return { error: res?.error?.message ?? 'Enregistrement impossible' }
      return {
        clear: { mailevaClientSecret: '', mailevaPassword: '', mailevaTotp: '' },
        message: res.data?.warning ?? 'Enregistré'
      }
    })
  }

  async function uploadLogo(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const response = await serverApi.putAdminSetup({ url, id: 'email/logo.png', bytes })
    if (!response?.data) {
      setSectionStatus('email', response?.error?.message ?? 'Téléversement refusé')
      return
    }
    setLogoStored(true)
    setLogoUrl((current) => {
      if (current) URL.revokeObjectURL(current)
      return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
    })
    toast.add({ title: 'Téléversé', type: 'success' })
  }

  async function sendRcsTest() {
    const module = rcsSendContext(moduleIds)
    if (!module) return
    const generation = ++rcsPoll.current
    const ref = `rcs-test-${crypto.randomUUID()}`
    setSendingRcsTest(true)
    setRcsTestStatus('')
    const response = await serverApi.sendCommunication({
      url,
      idempotencyKey: crypto.randomUUID(),
      channel: 'rcs',
      module,
      targetRef: ref,
      recipient: rcsTestPhone.trim(),
      content: {
        body: RCS_TEST_TEXT,
        sms_fallback: RCS_TEST_TEXT,
        choices: [
          { type: 'reply', label: 'Oui' },
          { type: 'reply', label: 'Non' }
        ]
      }
    })
    if (generation !== rcsPoll.current) return
    if (!response || 'error' in response) {
      setSendingRcsTest(false)
      setRcsTestStatus(response?.error.message ?? 'Envoi impossible')
      return
    }
    await followRcsTest({
      url,
      module,
      ref,
      isCurrent: () => generation === rcsPoll.current,
      onStatus: (text) => {
        if (generation !== rcsPoll.current) return
        setRcsTestStatus((current) =>
          text === 'Aucune réponse reçue' && current ? `${current} · ${text}` : text
        )
      }
    })
    if (generation !== rcsPoll.current) return
    setSendingRcsTest(false)
  }

  async function sendTestEmail() {
    setSendingTest(true)
    const response = await serverApi.postEmailTest({ url })
    setSendingTest(false)
    if (!response || response.error) {
      setSectionStatus('email', response?.error?.message ?? 'Envoi impossible')
      return
    }
    toast.add({ title: 'Email de test envoyé', type: 'success' })
  }

  function renderMarkedRows(rows: readonly MarkedRowSpec[], target: SectionKey) {
    return rows.map((row) => (
      <AdminRow
        key={row.key}
        title={row.title}
        description={row.description}
        htmlFor={`${fieldId}-${row.idSuffix}`}
      >
        <MarkedInput
          id={`${fieldId}-${row.idSuffix}`}
          value={form[row.key]}
          secret={row.secret}
          maxLength={row.maxLength}
          marked={row.marked(form, view)}
          onChange={(value) => updateField(row.key, value, target)}
        />
      </AdminRow>
    ))
  }

  const emailTestReady =
    EMAIL_FIELDS.every((field) => form.emailHtml.includes(`{{ ${field} }}`)) && logoStored

  return (
    <AdminDocumentShell title="Paramètres généraux + Services" onBack={onBack}>
      <AdminSection id="organisme" title="Organisme" spaced>
        <AdminRows>
          <AdminRow
            title="Nom de l’agent"
            description={
              <>
                Nom de l'agent à travers l'ensemble de l’application. On sollicite son intervention
                ou son aide dans un dossier, ou sur un sujet, en saisissant{' '}
                <Kbd>@{form.orgName.trim() || 'nom'}</Kbd> dans l'interface.
              </>
            }
            htmlFor={`${fieldId}-name`}
          >
            <Input
              id={`${fieldId}-name`}
              mono
              value={form.orgName}
              spellCheck={false}
              onChange={(event) => updateField('orgName', event.target.value, 'organism')}
            />
          </AdminRow>
          <AdminRow
            title="Fuseau horaire"
            description={
              <>
                Fuseau horaire utilisé à travers l'ensemble de l’instance. Indiquer{' '}
                <Kbd>Europe/Paris</Kbd> pour la métropole. Consulter{' '}
                <a
                  href="https://en.wikipedia.org/wiki/List_of_tz_database_time_zones"
                  target="_blank"
                  rel="noreferrer"
                >
                  la liste complète
                </a>{' '}
                pour d'autres localisations.
              </>
            }
            htmlFor={`${fieldId}-zone`}
          >
            <Input
              id={`${fieldId}-zone`}
              mono
              value={form.timezone}
              spellCheck={false}
              onChange={(event) => updateField('timezone', event.target.value, 'organism')}
            />
          </AdminRow>
        </AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status.organism}
          onSave={() => void saveOrganism()}
        />
      </AdminSection>

      <AdminSection id="langage" title="Intelligence artificielle (LLM)" spaced>
        <AdminRows>
          <AdminRow
            title="Type d'API utilisée"
            description="Format de l'API du fournisseur d'inférence : Anthropic, OpenAI, ou OpenAI-compatible (Mistral, Ollama, llama.cpp, vLLM, serveur GPU interne…)."
            htmlFor={`${fieldId}-kind`}
          >
            <Select
              items={TYPES}
              value={form.llmType}
              onValueChange={(next) => {
                if (!next || !isLlmType(next)) return
                setForm((current) => ({
                  ...current,
                  llmType: next,
                  llmBaseUrl: defaultUrl(next)
                }))
                touch('ai')
              }}
            >
              <SelectTrigger id={`${fieldId}-kind`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItems items={TYPES} />
              </SelectContent>
            </Select>
          </AdminRow>
          {renderMarkedRows(AI_ROWS, 'ai')}
        </AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status.ai}
          onSave={() => void saveAi()}
        />
      </AdminSection>

      <AdminSection
        id="rcs"
        title="RCS/SMS (via CM.com)"
        mark={view?.rcs.configured ? 'RCS paramétré' : undefined}
        pending={view != null}
        spaced
      >
        <AdminRows>
          {renderMarkedRows(RCS_ROWS, 'rcs')}
          <CopyField
            label="Webhook RCS"
            description="Adresse que CM.com appelle quand un message RCS arrive. À coller dans leur console."
            value={view?.webhooks.rcs ?? ''}
          />
          <AdminRow
            title="Secret à recopier dans CM.com"
            description="Affiché une seule fois. À recopier dans CM.com pour qu’il signe ses appels."
          >
            <InputGroup>
              <InputGroupInput
                mono
                readOnly
                value={form.rcsSecret}
                aria-label="Secret à recopier dans CM.com"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="button"
                  size="icon-xs"
                  aria-label="Copier Secret à recopier dans CM.com"
                  disabled={!form.rcsSecret}
                  onClick={() => void copy(form.rcsSecret)}
                >
                  <Copy />
                </InputGroupButton>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label="Nouveau secret"
                        disabled={pending}
                        onClick={() => updateField('rcsSecret', proposeSecret(), 'rcs')}
                      />
                    }
                  >
                    <RefreshCw />
                  </TooltipTrigger>
                  <TooltipContent>Nouveau secret</TooltipContent>
                </Tooltip>
              </InputGroupAddon>
            </InputGroup>
          </AdminRow>
          <AdminRow
            title="Test d'envoi RCS/SMS"
            description="Adresse un RCS/SMS au numéro de téléphone spécifié."
            htmlFor={`${fieldId}-rcs-test`}
          >
            <div className="flex flex-col gap-2">
              <InputGroup>
                <InputGroupInput
                  id={`${fieldId}-rcs-test`}
                  value={rcsTestPhone}
                  spellCheck={false}
                  onChange={(event) => setRcsTestPhone(event.target.value)}
                />
                <InputGroupAddon align="inline-end">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <InputGroupButton
                          type="button"
                          size="icon-xs"
                          aria-label="Envoyer"
                          disabled={
                            !view?.rcs.configured ||
                            !rcsSendContext(moduleIds) ||
                            !rcsTestPhone.trim() ||
                            sendingRcsTest ||
                            pending
                          }
                          onClick={() => void sendRcsTest()}
                        />
                      }
                    >
                      <Send />
                    </TooltipTrigger>
                    <TooltipContent>Envoyer</TooltipContent>
                  </Tooltip>
                </InputGroupAddon>
              </InputGroup>
              {rcsTestStatus ? (
                <p className="text-muted-foreground text-xs leading-4" aria-live="polite">
                  {rcsTestStatus}
                </p>
              ) : null}
            </div>
          </AdminRow>
        </AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status.rcs}
          onSave={() => void saveRcs()}
        />
      </AdminSection>

      <AdminSection id="email" title="Email" spaced>
        <AdminRows>
          {renderMarkedRows(EMAIL_IDENTITY_ROWS, 'email')}
          <CopyField
            label="Webhook email"
            description="Adresse que CM.com appelle quand un e-mail arrive. À coller dans leur console."
            value={view?.webhooks.email ?? ''}
          />
          {renderMarkedRows(EMAIL_SECRET_ROWS, 'email')}
          <AdminRow
            title="Logo"
            description="Image de l’organisme dans les e-mails. PNG transparent, bord à bord."
            htmlFor={`${fieldId}-logo`}
          >
            <div className="flex min-w-0 items-center gap-3">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Logo enregistré"
                  className="border-input bg-background h-8 w-auto max-w-48 shrink-0 rounded-md border object-contain p-0.5"
                />
              ) : null}
              <FileDrop
                id={`${fieldId}-logo`}
                className="min-w-0 flex-1"
                accept=".png"
                placeholder="Déposer le PNG"
                onFiles={(files) => {
                  const file = files[0]
                  if (!file) return
                  if (!isPng(file)) {
                    toast.add({ title: 'Le logo doit être un PNG', type: 'error' })
                    return
                  }
                  void uploadLogo(file)
                }}
              />
            </div>
          </AdminRow>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-email-html`}>Gabarit</FieldLabel>
            <FieldDescription>
              Mise en page des e-mails. {'{{ logo_inline_cid }}'} et {'{{ message }}'} restent : le
              premier place le logo, le second le texte envoyé.
            </FieldDescription>
            <Textarea
              id={`${fieldId}-email-html`}
              value={form.emailHtml}
              spellCheck={false}
              mono
              className="max-h-96"
              onChange={(event) => updateField('emailHtml', event.target.value, 'email')}
            />
          </Field>
          <AdminRow
            title="E-mail de test"
            description="Envoie le gabarit et le logo déjà enregistrés, pour vérifier la mise en page."
          >
            <Button
              type="button"
              variant="outline"
              disabled={!emailTestReady || sendingTest || pending}
              onClick={() => void sendTestEmail()}
            >
              Envoyer
            </Button>
          </AdminRow>
        </AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status.email}
          onSave={() => void saveEmail()}
        />
      </AdminSection>

      <AdminSection
        id="courrier"
        title="Courrier (via La Poste)"
        mark={view?.maileva.configured ? 'Identifiants Maileva enregistrés' : undefined}
        pending={view != null}
        spaced
      >
        <AdminRows>
          <AdminRow
            title="Environnement détecté"
            description="Déduit du Username. Un Username qui commence par sandbox. sélectionne la sandbox."
          >
            <Input
              mono
              readOnly
              value={
                form.mailevaUsername.trim().toLowerCase().startsWith('sandbox.')
                  ? 'Sandbox'
                  : form.mailevaUsername.trim()
                    ? 'Production'
                    : ''
              }
              aria-label="Environnement détecté"
            />
          </AdminRow>
          {renderMarkedRows(MAILEVA_ROWS, 'maileva')}
        </AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status.maileva}
          onSave={() => void saveMaileva()}
        />
      </AdminSection>

      <AdminSection id="signature" title="Signature électronique (via La Poste)">
        <FieldDescription>Intégration en cours</FieldDescription>
      </AdminSection>
    </AdminDocumentShell>
  )
}
