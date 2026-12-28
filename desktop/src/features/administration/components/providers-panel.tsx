import type { ActivityListItem, ActivityModule } from '@pierre/shared/activities'
import type {
  EmailProviderId,
  MailProviderId,
  MobileProviderId
} from '@pierre/shared/admin-providers'
import { Copy, RefreshCw, Send } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { FileDrop } from '@/shared/components/file-drop'
import { CopyableInput, copyToClipboard, SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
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
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { useBinaryPreviewUrl } from '@/shared/hooks/use-binary-preview-url'

import {
  AdminDocumentShell,
  AdminRow,
  AdminRows,
  AdminSaveBar,
  AdminSection
} from './admin-document-layout'
import { StoredMark } from './stored-mark'

type ProvidersView = NonNullable<
  NonNullable<Awaited<ReturnType<typeof serverApi.getAdminProviders>>>['data']
>
type LlmType = 'anthropic' | 'openai' | 'openai-compatible'
type SectionKey = 'organism' | 'ai' | 'mobile' | 'email' | 'mail'

const DEFAULT_URLS: Record<LlmType, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  'openai-compatible': ''
}

const LLM_TYPES: SelectOption<LlmType>[] = [
  {
    value: 'anthropic',
    label: 'Anthropic',
    description: DEFAULT_URLS.anthropic
  },
  { value: 'openai', label: 'OpenAI', description: DEFAULT_URLS.openai },
  {
    value: 'openai-compatible',
    label: 'OpenAI-compatible',
    description: 'Mistral, Ollama, llama.cpp, vLLM…'
  }
]

const EMAIL_PROVIDERS: SelectOption<Exclude<EmailProviderId, ''>>[] = [
  {
    value: 'cm',
    label: 'CM.com',
    description: 'Email Gateway (MX dédié + webhook Svix)'
  },
  {
    value: 'mailpace',
    label: 'MailPace',
    description: 'Transactionnel (CNAME inbound + signature Ed25519)'
  }
]

const MOBILE_PROVIDERS: SelectOption<Exclude<MobileProviderId, ''>>[] = [
  {
    value: 'cm',
    label: 'CM.com',
    description: 'RCS avec repli SMS et réponses locataires'
  }
]

const MAIL_PROVIDERS: SelectOption<Exclude<MailProviderId, ''>>[] = [
  {
    value: 'maileva',
    label: 'Maileva',
    description: 'Courrier postal simple, LRAR, ERE et LREQ'
  }
]

const RCS_TEST_TEXT = 'Avez-vous bien reçu ce RCS ?'

function proposeSecret() {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function isLlmType(v: string): v is LlmType {
  return v === 'anthropic' || v === 'openai' || v === 'openai-compatible'
}

function isEmailProvider(v: string): v is EmailProviderId {
  return v === '' || v === 'cm' || v === 'mailpace'
}

function isMobileProvider(v: string): v is MobileProviderId {
  return v === '' || v === 'cm'
}

function isMailProvider(v: string): v is MailProviderId {
  return v === '' || v === 'maileva'
}

function rcsSendContext(ids: readonly string[]): 'reclamations' | 'impayes' | null {
  return ids.includes('tickets') ? 'reclamations' : ids.includes('repayment') ? 'impayes' : null
}

function createInitialForm() {
  return {
    orgName: 'PIERRE',
    timezone: 'Europe/Paris',
    llmType: 'anthropic' as LlmType,
    llmBaseUrl: DEFAULT_URLS.anthropic,
    llmModel: 'claude-sonnet-5-6',
    llmEffort: 'medium',
    llmApiKey: '',
    mobileProvider: '' as MobileProviderId,
    mobileToken: '',
    mobileFrom: '',
    mobileSecret: proposeSecret(),
    emailProvider: '' as EmailProviderId,
    emailDomain: '',
    emailToken: '',
    emailAccount: '',
    emailSecret: '',
    emailWebhookKey: '',
    emailHtml: '',
    mailProvider: '' as MailProviderId,
    mailClientId: '',
    mailUsername: '',
    mailClientSecret: '',
    mailPassword: '',
    mailSenderId: '',
    mailTotp: '',
    mailName: '',
    mailStreet: '',
    mailPostal: '',
    mailCity: ''
  }
}

type ProvidersForm = ReturnType<typeof createInitialForm>
type StringKey = Exclude<
  keyof ProvidersForm,
  'llmType' | 'mobileProvider' | 'emailProvider' | 'mailProvider'
>
type RowTuple = readonly [
  StringKey,
  string,
  ReactNode?,
  {
    secret?: (f: ProvidersForm, v: ProvidersView | null) => boolean
    maxLength?: number
  }?
]

function ProviderFieldRows({
  rows,
  target,
  fieldId,
  form,
  view,
  serverValues,
  onUpdateField
}: {
  rows: readonly RowTuple[]
  target: SectionKey
  fieldId: string
  form: ProvidersForm
  view: ProvidersView | null
  serverValues: Partial<ProvidersForm>
  onUpdateField: (key: StringKey, value: string, target: SectionKey) => void
}) {
  return (
    <>
      {rows.map(([key, title, description, opts]) => {
        const marked = opts?.secret
          ? opts.secret(form, view) && form[key] === ''
          : Boolean(serverValues[key]) && form[key] === serverValues[key]
        return (
          <AdminRow key={key} title={title} description={description} htmlFor={`${fieldId}-${key}`}>
            <InputGroup>
              <InputGroupInput
                id={`${fieldId}-${key}`}
                mono
                type={opts?.secret ? 'password' : 'text'}
                value={form[key]}
                maxLength={opts?.maxLength}
                placeholder={opts?.secret && marked ? '••••••••' : undefined}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onUpdateField(key, e.target.value, target)}
              />
              {marked ? (
                <InputGroupAddon align="inline-end">
                  <StoredMark name="Enregistré" />
                </InputGroupAddon>
              ) : null}
            </InputGroup>
          </AdminRow>
        )
      })}
    </>
  )
}

function viewToForm(v: ProvidersView): Partial<ProvidersForm> {
  const llmType = isLlmType(v.ai.type) ? v.ai.type : 'anthropic'
  const lines = v.mail.provider === 'maileva' ? v.mail.address.split('\n') : []
  const match = /^(\d{5})\s+(.+)$/.exec((lines[5] ?? '').trim())
  return {
    llmType,
    llmBaseUrl: v.ai.baseUrl || DEFAULT_URLS[llmType],
    llmModel: v.ai.model || 'claude-sonnet-5-6',
    llmEffort: v.ai.effort || 'medium',
    mobileProvider: v.mobile.provider,
    mobileFrom: v.mobile.provider === 'cm' ? v.mobile.from : '',
    ...(v.mobile.provider === 'cm' && v.mobile.secret ? { mobileSecret: v.mobile.secret } : {}),
    emailProvider: v.email.provider,
    emailDomain: v.email.domain,
    emailAccount: v.email.provider === 'cm' ? v.email.account : '',
    mailProvider: v.mail.provider,
    mailClientId: v.mail.provider === 'maileva' ? v.mail.clientId : '',
    mailUsername: v.mail.provider === 'maileva' ? v.mail.username : '',
    mailSenderId: v.mail.provider === 'maileva' ? v.mail.senderId : '',
    mailName: (lines[1] ?? '').trim(),
    mailStreet: (lines[3] ?? '').trim(),
    mailPostal: match?.[1] ?? '',
    mailCity: match?.[2]?.trim() ?? ''
  }
}

const LLM_PRICING = (
  <>
    Nom exact du modèle de langage qui sera utilisé à travers l&apos;ensemble de l&apos;application.
    Exemples et tarifications de modèles :{' '}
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

const ROWS: Record<
  'ai' | 'mobileCm' | 'emailCmId' | 'emailCmSecrets' | 'emailMailpace' | 'mailMaileva',
  readonly RowTuple[]
> = {
  ai: [
    ['llmModel', 'Modèle de langage', LLM_PRICING],
    [
      'llmEffort',
      'Effort de raisonnement',
      "Combien de temps le modèle de langage réfléchit-il avant de répondre à une question. Un effort de raisonnement plus important consomme davantage de tokens. Tous les modèles n’acceptent pas tous les niveaux. Se référer à la documentation de votre fournisseur d'inférence."
    ],
    [
      'llmBaseUrl',
      'Adresse de l’API',
      "Point d’accès du fournisseur d'inférence. Pour Anthropic et OpenAI la complétion est automatique. En local ou sur réseau interne (Ollama, llama.cpp, vLLM), http:// est autorisé (ex. http://127.0.0.1:11434/v1)."
    ],
    [
      'llmApiKey',
      'Clé de l’API',
      "Clé d'API du fournisseur d'inférence (facultative pour un serveur OpenAI-compatible local sans authentification). Un champ vide conserve la clé déjà enregistrée.",
      {
        secret: (f, v) =>
          v?.ai.hasKey === true && v.ai.type === f.llmType && v.ai.baseUrl === f.llmBaseUrl
      }
    ]
  ],
  mobileCm: [
    [
      'mobileFrom',
      'Expéditeur RCS/SMS',
      "Nom de l'expéditeur qui s'affichera dans vos RCS/SMS adressés aux locataires et candidats. Il s'agit du nom de votre organisme déclaré chez CM.com, pas celui de l’agent."
    ],
    [
      'mobileToken',
      'Product token',
      "Identifiant disponible sous ce nom de « product token » dans l'interface d'administration de CM.com. Un champ vide conserve le token déjà enregistré.",
      { secret: (f, v) => v?.mobile.provider === f.mobileProvider && v.mobile.configured }
    ]
  ],
  emailCmId: [
    [
      'emailDomain',
      'Domaine d’envoi',
      'Domaine des adresses depuis lesquelles partent les e-mails.'
    ],
    [
      'emailAccount',
      'Compte CM.com',
      'Compte e-mail ouvert chez CM.com. L’identifiant est un UUID.'
    ]
  ],
  emailCmSecrets: [
    [
      'emailToken',
      'Jeton produit',
      'Jeton remis par CM.com pour le canal e-mail. Un champ vide conserve le jeton déjà enregistré.',
      { secret: (f, v) => v?.email.provider === f.emailProvider && v.email.configured }
    ],
    [
      'emailSecret',
      'Secret du webhook',
      'Secret fourni par CM.com, pour vérifier que l’appel vient bien de chez eux. Un champ vide conserve le secret déjà enregistré.',
      { secret: (f, v) => v?.email.provider === f.emailProvider && v.email.configured }
    ]
  ],
  emailMailpace: [
    [
      'emailDomain',
      'Domaine d’envoi',
      'Domaine vérifié chez MailPace (ex. courrier.bailleur.fr). Les réponses locataires arrivent via le CNAME inbound.<domaine>.'
    ],
    [
      'emailToken',
      'Jeton serveur MailPace',
      'Jeton « MailPace-Server-Token » du domaine. Un champ vide conserve le jeton déjà enregistré.',
      { secret: (f, v) => v?.email.provider === f.emailProvider && v.email.configured }
    ],
    [
      'emailWebhookKey',
      'Clé publique du webhook (Ed25519)',
      'Clé publique base64 issue de « Webhooks → Public Key Verification » dans MailPace. Un champ vide conserve la clé déjà enregistrée.',
      { secret: (f, v) => v?.email.provider === f.emailProvider && v.email.configured }
    ]
  ],
  mailMaileva: [
    ['mailClientId', 'Client ID', 'Identifiant de l’application fourni par Maileva.'],
    [
      'mailClientSecret',
      'Client Secret',
      'Secret de l’application. Un champ vide conserve le secret du même compte.',
      { secret: (f, v) => v?.mail.provider === f.mailProvider && v.mail.configured }
    ],
    [
      'mailUsername',
      'Username',
      'S’il commence par sandbox., l’instance sélectionne la sandbox. Sinon, la production.'
    ],
    [
      'mailPassword',
      'Password',
      'Mot de passe du Username, distinct du Client Secret. Un champ vide conserve celui du même compte.',
      { secret: (f, v) => v?.mail.provider === f.mailProvider && v.mail.configured }
    ],
    ['mailName', 'Nom / Société', '38 caractères maximum.', { maxLength: 38 }],
    ['mailStreet', 'Adresse', 'Facultative. 38 caractères maximum.', { maxLength: 38 }],
    ['mailPostal', 'Code postal', undefined, { maxLength: 5 }],
    ['mailCity', 'Ville', undefined, { maxLength: 32 }],
    [
      'mailSenderId',
      'Sender ID',
      'UUID renvoyé à la création de l’expéditeur. Inutile pour le courrier et le LRAR. Requis pour l’ERE et la LREQ.'
    ],
    [
      'mailTotp',
      'Clé OTP',
      'Clé Base32 permanente reçue de Maileva, pas le code à 6 chiffres. Utile seulement pour la LREQ. Un champ vide conserve la clé du même compte.',
      {
        secret: (f, v) =>
          v?.mail.provider === 'maileva' && f.mailProvider === 'maileva' && v.mail.electronicReady
      }
    ]
  ]
}

async function followRcsTest(
  url: string,
  module: ActivityModule,
  ref: string,
  isCurrent: () => boolean,
  onStatus: (text: string) => void
) {
  function line(items: ActivityListItem[], ch: 'rcs' | 'sms') {
    const s = items.find((i) => i.type === 'message_sortant' && i.channel === ch)
    if (!s || s.type !== 'message_sortant') return null
    const n = ch === 'rcs' ? 'RCS' : 'SMS'
    return s.status === 'distribue' || s.status === 'lu'
      ? `${n} envoyé, webhook ok`
      : s.status === 'echoue'
        ? `${n} envoyé, webhook échec`
        : `${n} envoyé`
  }
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    if (!isCurrent()) return
    const items =
      (
        await serverApi.getActivities({
          url,
          module,
          targetRef: ref,
          limit: 20
        })
      )?.data ?? []
    const incoming = items.find(
      (x) =>
        x.type === 'message_entrant' &&
        (x.content?.includes('« Oui »') || x.content?.includes('« Non »'))
    )
    const reply =
      incoming?.type === 'message_entrant'
        ? incoming.content?.includes('« Oui »')
          ? 'Oui'
          : 'Non'
        : null
    onStatus(
      [line(items, 'rcs'), line(items, 'sms'), reply ? `Réponse : ${reply}` : null]
        .filter(Boolean)
        .join(' · ') || 'RCS envoyé'
    )
    if (reply) return
  }
  if (isCurrent()) onStatus('Aucune réponse reçue')
}

function AddonTip(p: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            type="button"
            size="icon-xs"
            aria-label={p.label}
            disabled={p.disabled}
            onClick={p.onClick}
          />
        }
      >
        {p.children}
      </TooltipTrigger>
      <TooltipContent>{p.label}</TooltipContent>
    </Tooltip>
  )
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
  const [form, setForm] = useState<ProvidersForm>(createInitialForm)
  const [logo, setLogo] = useState({ stored: false, version: 0 })
  const [sending, setSending] = useState({ email: false, rcs: false })
  const [rcsTest, setRcsTest] = useState({ phone: '', status: '' })
  const rcsPoll = useRef(0)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState<Record<SectionKey, string>>({
    organism: 'Aucune modification',
    ai: 'Aucune modification',
    mobile: 'Aucune modification',
    email: 'Aucune modification',
    mail: 'Aucune modification'
  })

  const logoUrl = useBinaryPreviewUrl({
    enabled: logo.stored && Boolean(serverApi.getSetupFile),
    cacheKey: `${url}:${logo.version}`,
    mime: 'image/png',
    fetcher: () => serverApi.getSetupFile?.({ url, id: 'email/logo.png' }) ?? Promise.resolve(null)
  })
  const serverValues = view ? viewToForm(view) : {}
  function setSectionStatus(target: SectionKey, msg: string) {
    return setStatus((cur) => ({ ...cur, [target]: msg }))
  }
  function updateField<K extends keyof ProvidersForm>(
    key: K,
    value: ProvidersForm[K],
    target: SectionKey
  ) {
    setForm((cur) => ({ ...cur, [key]: value }))
    setSectionStatus(target, 'Modifications à enregistrer')
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([serverApi.getAdminProviders({ url }), serverApi.getAdminSetup({ url })]).then(
      ([providers, setup]) => {
        if (cancelled) return
        if (providers?.data) {
          setView(providers.data)
          setForm((cur) => ({ ...cur, ...viewToForm(providers.data) }))
        }
        if (!setup) return
        setLogo((l) => ({
          ...l,
          stored: setup.binaries.includes('email/logo.png')
        }))
        const updates: Partial<ProvidersForm> = {
          emailHtml: setup.texts['email/html'] ?? ''
        }
        if (setup.texts?.['global']) {
          try {
            const p = JSON.parse(setup.texts['global']) as {
              name?: unknown
              timezone?: unknown
            }
            if (typeof p.name === 'string' && p.name.trim()) updates.orgName = p.name
            if (typeof p.timezone === 'string' && p.timezone.trim()) updates.timezone = p.timezone
          } catch {
            // Keep default organism values
          }
        }
        setForm((cur) => ({ ...cur, ...updates }))
      }
    )
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(
    () => () => {
      rcsPoll.current += 1
    },
    []
  )

  async function saveSection(target: SectionKey) {
    type Outcome = {
      error?: string
      clear?: Partial<ProvidersForm>
      message?: string
    }
    function fail(res: { error?: { message: string } } | null | undefined): Outcome {
      return {
        error: res?.error?.message ?? 'Enregistrement impossible'
      }
    }
    const [mName, mStreet, mPostal, mCity] = [
      form.mailName.trim(),
      form.mailStreet.trim(),
      form.mailPostal.trim(),
      form.mailCity.trim()
    ]
    const locality = `${mPostal} ${mCity}`.trim()
    if (target === 'mail') {
      if (!form.mailProvider) {
        return setSectionStatus('mail', 'Choisissez un prestataire courrier.')
      }
      if (
        (mName || mStreet || mPostal || mCity) &&
        (!mName || !/^\d{5}$/.test(mPostal) || !mCity)
      ) {
        return setSectionStatus('mail', 'L’adresse exige un nom, un code postal et une ville.')
      }
      if (locality.length > 38)
        return setSectionStatus('mail', 'Le code postal et la ville font 38 caractères maximum.')
    }
    if (target === 'mobile' && !form.mobileProvider) {
      return setSectionStatus('mobile', 'Choisissez un prestataire mobile.')
    }

    setPending(true)
    try {
      async function put(
        body: Parameters<typeof serverApi.putAdminProviders>[0]['body'],
        clear: Partial<ProvidersForm>
      ): Promise<Outcome> {
        const res = await serverApi.putAdminProviders({ url, body })
        if (!res || 'error' in res) return fail(res)
        return {
          clear: {
            ...clear,
            ...(res.data.secret ? { mobileSecret: res.data.secret } : {})
          },
          message: res.data.warning ?? 'Enregistré'
        }
      }

      let out: Outcome = {}
      if (target === 'organism') {
        const res = await serverApi.putAdminSetup({
          url,
          id: 'global',
          body: JSON.stringify({
            name: form.orgName.trim(),
            timezone: form.timezone.trim()
          })
        })
        if (!res || 'error' in res) out = fail(res)
      } else if (target === 'ai') {
        out = await put(
          {
            group: 'ai',
            llmType: form.llmType,
            llmBaseUrl: form.llmBaseUrl,
            llmApiKey: form.llmApiKey,
            llmModel: form.llmModel,
            llmEffort: form.llmEffort
          },
          { llmApiKey: '' }
        )
      } else if (target === 'mobile') {
        out = await put(
          {
            group: 'mobile',
            provider: form.mobileProvider,
            token: form.mobileToken,
            from: form.mobileFrom,
            secret: form.mobileSecret
          },
          { mobileToken: '' }
        )
      } else if (target === 'email') {
        const html = await serverApi.putAdminSetup({
          url,
          id: 'email/html',
          body: form.emailHtml
        })
        if (!html || 'error' in html) out = fail(html)
        else if (form.emailProvider === 'cm') {
          out = await put(
            {
              group: 'email',
              provider: 'cm',
              domain: form.emailDomain,
              token: form.emailToken,
              account: form.emailAccount,
              secret: form.emailSecret
            },
            { emailToken: '', emailSecret: '' }
          )
        } else if (form.emailProvider === 'mailpace') {
          out = await put(
            {
              group: 'email',
              provider: 'mailpace',
              domain: form.emailDomain,
              token: form.emailToken,
              webhookKey: form.emailWebhookKey
            },
            { emailToken: '', emailWebhookKey: '' }
          )
        }
      } else {
        out = await put(
          {
            group: 'mail',
            provider: form.mailProvider,
            clientId: form.mailClientId,
            username: form.mailUsername,
            clientSecret: form.mailClientSecret,
            password: form.mailPassword,
            senderId: form.mailSenderId,
            totpSecret: form.mailTotp,
            address: mName || mStreet || locality ? `${mName}\n${mStreet}\n${locality}` : ''
          },
          { mailClientSecret: '', mailPassword: '', mailTotp: '' }
        )
      }

      if (out.error) {
        return setSectionStatus(target, out.error)
      }
      if (out.clear) setForm((cur) => ({ ...cur, ...out.clear }))
      if (target !== 'organism') {
        const fresh = await serverApi.getAdminProviders({ url })
        if (fresh?.data) {
          setView(fresh.data)
          setForm((cur) => ({ ...cur, ...viewToForm(fresh.data) }))
        }
      }
      setSectionStatus(target, out.message ?? 'Enregistré')
      toast.add({ title: 'Enregistré', type: 'success' })
    } catch {
      setSectionStatus(target, 'Impossible d’enregistrer les paramètres.')
    } finally {
      setPending(false)
    }
  }

  async function uploadLogo(file: File) {
    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      return void toast.add({
        title: 'Le logo doit être un PNG',
        type: 'error'
      })
    }
    const res = await serverApi.putAdminSetup({
      url,
      id: 'email/logo.png',
      bytes: new Uint8Array(await file.arrayBuffer())
    })
    if (!res || 'error' in res)
      return setSectionStatus('email', res?.error.message ?? 'Téléversement refusé')
    setLogo((l) => ({ stored: true, version: l.version + 1 }))
    toast.add({ title: 'Téléversé', type: 'success' })
  }

  async function sendRcsTest() {
    const module = rcsSendContext(moduleIds)
    if (!module) return
    const gen = ++rcsPoll.current
    const ref = `rcs-test-${crypto.randomUUID()}`
    setSending((s) => ({ ...s, rcs: true }))
    setRcsTest((t) => ({ ...t, status: '' }))
    const res = await serverApi.sendCommunication({
      url,
      idempotencyKey: crypto.randomUUID(),
      channel: 'rcs',
      module,
      targetRef: ref,
      recipient: rcsTest.phone.trim(),
      content: {
        body: RCS_TEST_TEXT,
        sms_fallback: RCS_TEST_TEXT,
        choices: [
          { type: 'reply', label: 'Oui' },
          { type: 'reply', label: 'Non' }
        ]
      }
    })
    if (gen !== rcsPoll.current) return
    if (!res || 'error' in res) {
      setSending((s) => ({ ...s, rcs: false }))
      return setRcsTest((t) => ({
        ...t,
        status: res?.error.message ?? 'Envoi impossible'
      }))
    }
    await followRcsTest(
      url,
      module,
      ref,
      () => gen === rcsPoll.current,
      (text) =>
        setRcsTest((t) => ({
          ...t,
          status: text === 'Aucune réponse reçue' && t.status ? `${t.status} · ${text}` : text
        }))
    )
    if (gen === rcsPoll.current) setSending((s) => ({ ...s, rcs: false }))
  }

  async function sendTestEmail() {
    setSending((s) => ({ ...s, email: true }))
    const res = await serverApi.postEmailTest({ url })
    setSending((s) => ({ ...s, email: false }))
    if (!res || 'error' in res) setSectionStatus('email', res?.error.message ?? 'Envoi impossible')
    else toast.add({ title: 'Email de test envoyé', type: 'success' })
  }

  function section(
    id: string,
    title: string,
    target: SectionKey,
    children: ReactNode,
    opts?: { mark?: string; pending?: boolean }
  ) {
    return (
      <AdminSection id={id} title={title} mark={opts?.mark} pending={opts?.pending} spaced>
        <AdminRows>{children}</AdminRows>
        <AdminSaveBar
          disabled={pending || view === null}
          status={status[target]}
          onSave={() => void saveSection(target)}
        />
      </AdminSection>
    )
  }

  function webhookRow(title: string, description: string, value: string) {
    return (
      <AdminRow title={title} description={description}>
        <CopyableInput value={value} ariaLabel={title} copyLabel={`Copier ${title}`} />
      </AdminRow>
    )
  }

  const emailTestReady =
    ['logo_inline_cid', 'message'].every((f) => form.emailHtml.includes(`{{ ${f} }}`)) &&
    logo.stored
  const mailevaEnv = form.mailUsername.trim().toLowerCase().startsWith('sandbox.')
    ? 'Sandbox'
    : form.mailUsername.trim()
      ? 'Production'
      : ''

  return (
    <AdminDocumentShell title="Paramètres généraux + Services" onBack={onBack}>
      {section(
        'organisme',
        'Organisme',
        'organism',
        <>
          <AdminRow
            title="Nom de l’agent"
            htmlFor={`${fieldId}-name`}
            description={
              <>
                Nom de l&apos;agent à travers l&apos;ensemble de l’application. On sollicite son
                intervention ou son aide dans un dossier, ou sur un sujet, en saisissant{' '}
                <Kbd>@{form.orgName.trim() || 'nom'}</Kbd> dans l&apos;interface.
              </>
            }
          >
            <Input
              id={`${fieldId}-name`}
              mono
              value={form.orgName}
              spellCheck={false}
              onChange={(e) => updateField('orgName', e.target.value, 'organism')}
            />
          </AdminRow>
          <AdminRow
            title="Fuseau horaire"
            htmlFor={`${fieldId}-zone`}
            description={
              <>
                Fuseau horaire utilisé à travers l&apos;ensemble de l’instance. Indiquer{' '}
                <Kbd>Europe/Paris</Kbd> pour la métropole. Consulter{' '}
                <a
                  href="https://en.wikipedia.org/wiki/List_of_tz_database_time_zones"
                  target="_blank"
                  rel="noreferrer"
                >
                  la liste complète
                </a>{' '}
                pour d&apos;autres localisations.
              </>
            }
          >
            <Input
              id={`${fieldId}-zone`}
              mono
              value={form.timezone}
              spellCheck={false}
              onChange={(e) => updateField('timezone', e.target.value, 'organism')}
            />
          </AdminRow>
        </>
      )}

      {section(
        'langage',
        'Intelligence artificielle (LLM)',
        'ai',
        <>
          <AdminRow
            title="Type d'API utilisée"
            description="Format de l'API du fournisseur d'inférence : Anthropic, OpenAI, ou OpenAI-compatible (Mistral, Ollama, llama.cpp, vLLM, serveur GPU interne…)."
            htmlFor={`${fieldId}-kind`}
          >
            <SelectField
              id={`${fieldId}-kind`}
              items={LLM_TYPES}
              value={form.llmType}
              onValueChange={(next) => {
                if (!isLlmType(next)) return
                setForm((cur) => ({
                  ...cur,
                  llmType: next,
                  llmBaseUrl: DEFAULT_URLS[next]
                }))
                setSectionStatus('ai', 'Modifications à enregistrer')
              }}
            />
          </AdminRow>
          <ProviderFieldRows
            rows={ROWS.ai}
            target="ai"
            fieldId={fieldId}
            form={form}
            view={view}
            serverValues={serverValues}
            onUpdateField={updateField}
          />
        </>
      )}

      {section(
        'rcs',
        'RCS/SMS',
        'mobile',
        <>
          <AdminRow
            title="Prestataire"
            description="Fournisseur utilisé pour les envois RCS, le repli SMS et la remontée des réponses."
            htmlFor={`${fieldId}-mobile-provider`}
          >
            <SelectField
              id={`${fieldId}-mobile-provider`}
              items={MOBILE_PROVIDERS}
              value={form.mobileProvider}
              placeholder="Choisir un prestataire"
              onValueChange={(next) => {
                if (!isMobileProvider(next)) return
                updateField('mobileProvider', next, 'mobile')
              }}
            />
          </AdminRow>
          {form.mobileProvider === 'cm' ? (
            <>
              <ProviderFieldRows
                rows={ROWS.mobileCm}
                target="mobile"
                fieldId={fieldId}
                form={form}
                view={view}
                serverValues={serverValues}
                onUpdateField={updateField}
              />
              {webhookRow(
                'Webhook RCS',
                'Adresse que le prestataire appelle quand un message ou un accusé RCS arrive. À coller dans sa console.',
                view?.webhooks.mobile ?? ''
              )}
              <AdminRow
                title="Secret du webhook"
                description="À recopier dans la console du prestataire pour authentifier ses appels (en-tête Webhook-Secret)."
              >
                <InputGroup>
                  <InputGroupInput
                    mono
                    readOnly
                    value={form.mobileSecret}
                    aria-label="Secret du webhook"
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      type="button"
                      size="icon-xs"
                      aria-label="Copier Secret du webhook"
                      disabled={!form.mobileSecret}
                      onClick={() => void copyToClipboard(form.mobileSecret, 'Copié')}
                    >
                      <Copy />
                    </InputGroupButton>
                    <AddonTip
                      label="Nouveau secret"
                      disabled={pending}
                      onClick={() => updateField('mobileSecret', proposeSecret(), 'mobile')}
                    >
                      <RefreshCw />
                    </AddonTip>
                  </InputGroupAddon>
                </InputGroup>
              </AdminRow>
            </>
          ) : null}
          <AdminRow
            title="Test d'envoi RCS/SMS"
            description="Adresse un RCS/SMS au numéro de téléphone spécifié."
            htmlFor={`${fieldId}-rcs-test`}
          >
            <div className="flex flex-col gap-2">
              <InputGroup>
                <InputGroupInput
                  id={`${fieldId}-rcs-test`}
                  value={rcsTest.phone}
                  spellCheck={false}
                  onChange={(e) => setRcsTest((t) => ({ ...t, phone: e.target.value }))}
                />
                <InputGroupAddon align="inline-end">
                  <AddonTip
                    label="Envoyer"
                    disabled={
                      !view?.mobile.configured ||
                      !rcsSendContext(moduleIds) ||
                      !rcsTest.phone.trim() ||
                      sending.rcs ||
                      pending
                    }
                    onClick={() => void sendRcsTest()}
                  >
                    <Send />
                  </AddonTip>
                </InputGroupAddon>
              </InputGroup>
              {rcsTest.status ? (
                <p className="text-muted-foreground text-xs leading-4" aria-live="polite">
                  {rcsTest.status}
                </p>
              ) : null}
            </div>
          </AdminRow>
        </>,
        {
          mark: view?.mobile.configured ? 'RCS paramétré' : undefined,
          pending: view != null
        }
      )}

      {section(
        'email',
        'Email',
        'email',
        <>
          <AdminRow
            title="Prestataire"
            description="Fournisseur d’envoi et de réception des e-mails transactionnels."
            htmlFor={`${fieldId}-email-provider`}
          >
            <SelectField
              id={`${fieldId}-email-provider`}
              items={EMAIL_PROVIDERS}
              value={form.emailProvider}
              placeholder="Choisir un prestataire"
              onValueChange={(next) => {
                if (!isEmailProvider(next)) return
                setForm((cur) => ({
                  ...cur,
                  emailProvider: next,
                  emailToken: '',
                  emailSecret: '',
                  emailWebhookKey: ''
                }))
                setSectionStatus('email', 'Modifications à enregistrer')
              }}
            />
          </AdminRow>
          {form.emailProvider === 'cm' ? (
            <>
              <ProviderFieldRows
                rows={ROWS.emailCmId}
                target="email"
                fieldId={fieldId}
                form={form}
                view={view}
                serverValues={serverValues}
                onUpdateField={updateField}
              />
              {webhookRow(
                'Webhook email',
                'Adresse que le prestataire appelle quand un e-mail ou un statut arrive. À coller dans sa console.',
                view?.webhooks.email ?? ''
              )}
              <ProviderFieldRows
                rows={ROWS.emailCmSecrets}
                target="email"
                fieldId={fieldId}
                form={form}
                view={view}
                serverValues={serverValues}
                onUpdateField={updateField}
              />
            </>
          ) : null}
          {form.emailProvider === 'mailpace' ? (
            <>
              <ProviderFieldRows
                rows={ROWS.emailMailpace}
                target="email"
                fieldId={fieldId}
                form={form}
                view={view}
                serverValues={serverValues}
                onUpdateField={updateField}
              />
              {webhookRow(
                'Webhook email',
                'Adresse à coller dans MailPace (Webhooks et Inbound Emails). Publiez le CNAME inbound.<domaine> → inbound.mailpace.com.',
                view?.webhooks.email ?? ''
              )}
            </>
          ) : null}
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
                onFiles={([file]) => file && void uploadLogo(file)}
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
              onChange={(e) => updateField('emailHtml', e.target.value, 'email')}
            />
          </Field>
          <AdminRow
            title="E-mail de test"
            description="Envoie le gabarit et le logo déjà enregistrés, pour vérifier la mise en page."
          >
            <Button
              type="button"
              variant="outline"
              disabled={!emailTestReady || sending.email || pending}
              onClick={() => void sendTestEmail()}
            >
              Envoyer
            </Button>
          </AdminRow>
        </>,
        {
          mark: view?.email.configured ? 'Email paramétré' : undefined,
          pending: view != null
        }
      )}

      {section(
        'courrier',
        'Courrier',
        'mail',
        <>
          <AdminRow
            title="Prestataire"
            description="Fournisseur utilisé pour les courriers postaux, LRAR, ERE et LREQ."
            htmlFor={`${fieldId}-mail-provider`}
          >
            <SelectField
              id={`${fieldId}-mail-provider`}
              items={MAIL_PROVIDERS}
              value={form.mailProvider}
              placeholder="Choisir un prestataire"
              onValueChange={(next) => {
                if (!isMailProvider(next)) return
                updateField('mailProvider', next, 'mail')
              }}
            />
          </AdminRow>
          {form.mailProvider === 'maileva' ? (
            <>
              <AdminRow
                title="Environnement détecté"
                description="Déduit du Username. Un Username qui commence par sandbox. sélectionne la sandbox."
              >
                <Input mono readOnly value={mailevaEnv} aria-label="Environnement détecté" />
              </AdminRow>
              <ProviderFieldRows
                rows={ROWS.mailMaileva}
                target="mail"
                fieldId={fieldId}
                form={form}
                view={view}
                serverValues={serverValues}
                onUpdateField={updateField}
              />
            </>
          ) : null}
        </>,
        {
          mark: view?.mail.configured ? 'Courrier paramétré' : undefined,
          pending: view != null
        }
      )}

      <AdminSection id="signature" title="Signature électronique">
        <FieldDescription>Intégration en cours</FieldDescription>
      </AdminSection>
    </AdminDocumentShell>
  )
}
