import type { MessageModule, ModuleMessage } from '@pierre/shared/module-messages'
import type { RcsChoice } from '@pierre/shared/rcs-message'
import { Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'

import { serverApi } from '@/shared/api'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'

import { AdminSection } from './admin-document-layout'
import { StoredMark } from './stored-mark'

const TEST_NOTICE =
  'Les données envoyées et les placeholders sont fictifs. Le test est enregistré comme une activité technique, sans être rattaché à un dossier locataire. Ses réponses, webhooks et statuts ne sont pas affichés ici.'
const ACTIVITY_MODULE = {
  repayment: 'impayes',
  relocation: 'relocation',
  insurance: 'assurances'
} as const
const FICTIVE_VARS: Record<MessageModule, Record<string, string>> = {
  repayment: {
    id_bail: 'BAIL-TEST',
    id_client: 'CLI-TEST',
    emails_titulaires: 'locataire@exemple.fr',
    telephones_titulaires: '0600000000'
  },
  relocation: {
    id_lot: 'LOT-TEST',
    adresse_voie: '10 rue de la Liberté',
    nom_commune: 'Dijon',
    nom_destinataire: 'Marie Martin',
    nom_locataire_sortant: 'Jean Dupont',
    fin_juridique_bail_le: '2026-05-31',
    liberation_physique_le: '2026-05-31',
    debut_bail_le: '2026-07-01',
    visite_logement_prevue_le: '2026-06-18',
    disponibilite_du_logement_le: '2026-06-20'
  },
  insurance: {
    nom_locataire: 'Camille Martin',
    adresse: '12 avenue Champollion',
    commune: 'Dijon',
    id_lot: 'LOT-TEST',
    id_bail: 'BAIL-TEST',
    date_echeance: '31/12/2026',
    nom_organisme: 'Pierre Habitat',
    lien_depot: 'https://pierre-habitat.fr/depot-assurance/BAIL-TEST',
    motif: 'Document non conforme aux exigences d’assurance habitation.'
  }
}
const MESSAGES_HELP: Record<MessageModule, string> = {
  repayment:
    'Un JSON est un RCS. Un Markdown est un courriel : locataire pour Pierre, caf pour le client mail. Vérifier contrôle le texte sans l’enregistrer.',
  relocation:
    'Un JSON est un RCS (to : candidat, sortant ou entrant). Un Markdown est un courriel envoyé directement depuis PIERRE (to : candidat, sortant, entrant ou tiers). Vérifier contrôle le texte sans l’enregistrer.',
  insurance:
    'Un JSON est un RCS. Un Markdown est un courriel envoyé au locataire (to : locataire). Placeholders : {{ nom_locataire }}, {{ adresse }}, {{ commune }}, {{ id_lot }}, {{ id_bail }}, {{ date_echeance }}, {{ nom_organisme }}, {{ lien_depot }}, {{ motif }}. Vérifier contrôle le texte sans l’enregistrer.'
}

type Draft = {
  key: string
  text: string
  verified: { text: string; message: ModuleMessage } | null
  error: string
  testing: boolean
}

function sub(text: string, vars: Readonly<Record<string, string>>) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (full, k: string) =>
    Object.hasOwn(vars, k) ? (vars[k] ?? '') : full
  )
}
function subChoice(c: RcsChoice, v: Readonly<Record<string, string>>): RcsChoice {
  return c.type === 'reply'
    ? { type: 'reply', label: sub(c.label, v) }
    : c.type === 'dial'
      ? { type: 'dial', label: sub(c.label, v), phone: sub(c.phone, v) }
      : { type: 'url', label: sub(c.label, v), url: sub(c.url, v) }
}

function readStored(raw: string | null): string[] {
  if (!raw?.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) && parsed.every((i) => typeof i === 'string') ? parsed : []
  } catch {
    return []
  }
}

function blank(text = ''): Draft {
  return {
    key: crypto.randomUUID(),
    text,
    verified: null,
    error: '',
    testing: false
  }
}

export function ModuleMessageTestDialog(p: {
  open: boolean
  kind: 'rcs' | 'email'
  value: string
  sending: boolean
  onValue: (v: string) => void
  onCancel: () => void
  onSend: () => void
}) {
  const fieldId = useId()
  const phone = p.kind === 'rcs'
  return (
    <Dialog open={p.open} onOpenChange={(next) => !next && p.onCancel()}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Tester</DialogTitle>
          <DialogDescription>{TEST_NOTICE}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor={fieldId}>{phone ? 'Téléphone' : 'Email'}</FieldLabel>
          <Input
            id={fieldId}
            type={phone ? 'tel' : 'email'}
            value={p.value}
            onChange={(e) => p.onValue(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={p.onCancel}>
            Annuler
          </Button>
          <Button type="button" disabled={!p.value.trim() || p.sending} onClick={p.onSend}>
            Envoyer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ModuleMessagesFieldSet(p: {
  module?: MessageModule
  url: string
  stored: string | null
  defaultTexts?: readonly string[]
  mark?: string
  optionalConfig?: boolean
  children: ReactNode
  onDrafts: (texts: string[]) => void
  onTouch: () => void
}) {
  const module = p.module ?? 'repayment'
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [dirty, setDirty] = useState(false)
  const [seen, setSeen] = useState<string | null | undefined>(undefined)
  const [testTarget, setTestTarget] = useState<{
    key: string
    kind: 'rcs' | 'email'
  } | null>(null)
  const [destination, setDestination] = useState('')
  const storedTexts = readStored(p.stored)

  if (!dirty && seen !== p.stored) {
    setSeen(p.stored)
    const initial = storedTexts.length > 0 ? storedTexts : p.defaultTexts ? [...p.defaultTexts] : []
    setDrafts(initial.map((t) => blank(t)))
  }

  useEffect(() => {
    p.onDrafts(drafts.map((d) => d.text).filter((t) => t.trim()))
  }, [drafts, p])

  function patchDraft(key: string, fn: (d: Draft) => Draft) {
    return setDrafts((items) => items.map((d) => (d.key === key ? fn(d) : d)))
  }
  function touch(next: Draft[]) {
    setDirty(true)
    setDrafts(next)
    p.onTouch()
  }

  async function verify(key: string, text: string) {
    const res = await serverApi.verifyModuleMessage({
      url: p.url,
      text,
      module
    })
    patchDraft(key, (d) =>
      d.text !== text
        ? d
        : res?.data
          ? { ...d, verified: { text, message: res.data }, error: '' }
          : {
              ...d,
              verified: null,
              error: res?.error?.message ?? 'Vérification impossible'
            }
    )
  }

  async function sendTest() {
    if (!testTarget || !destination.trim()) return
    const current = drafts.find((d) => d.key === testTarget.key)
    const message =
      current?.verified && current.text === current.verified.text ? current.verified.message : null
    if (!message || current?.testing) return
    patchDraft(testTarget.key, (d) => ({ ...d, testing: true }))

    const vars =
      module === 'relocation' && 'to' in message && message.to === 'sortant'
        ? { ...FICTIVE_VARS.relocation, nom_destinataire: 'Jean Dupont' }
        : module === 'relocation' && 'to' in message && message.to === 'tiers'
          ? { ...FICTIVE_VARS.relocation, nom_destinataire: '' }
          : FICTIVE_VARS[module]
    const envelope = {
      url: p.url,
      idempotencyKey: crypto.randomUUID(),
      module: ACTIVITY_MODULE[module],
      targetRef: `test-${crypto.randomUUID()}${module === 'relocation' ? '::initial' : ''}`,
      recipient: destination.trim()
    }
    const res =
      message.kind === 'rcs'
        ? await serverApi.sendCommunication({
            ...envelope,
            channel: 'rcs',
            content: {
              action: message.action,
              body: sub(message.body, vars),
              sms_fallback: sub(message.sms_fallback, vars),
              choices: message.choices.map((c) => subChoice(c, vars))
            }
          })
        : await serverApi.sendCommunication({
            ...envelope,
            channel: 'email',
            content: {
              action: message.action,
              subject: sub(message.subject, vars),
              body: sub(message.body, vars)
            }
          })

    patchDraft(testTarget.key, (d) => ({ ...d, testing: false }))
    if (!res || 'error' in res)
      return void toast.add({
        title: res?.error.message ?? 'Envoi impossible',
        type: 'error'
      })
    toast.add({ title: 'Message de test envoyé', type: 'success' })
    setDestination('')
    setTestTarget(null)
  }

  return (
    <AdminSection
      id="setup-configuration"
      title="Configuration"
      mark={p.mark}
      pending={!p.optionalConfig}
    >
      <div className="flex flex-col gap-4">
        {p.children}
        <FieldSet>
          <FieldLegend>Messages</FieldLegend>
          <FieldDescription>{MESSAGES_HELP[module]}</FieldDescription>
          {drafts.length > 0 ? (
            <FieldGroup variant="rows">
              {drafts.map((draft, pos) => {
                const verified = draft.verified?.text === draft.text ? draft.verified.message : null
                const saved = storedTexts[pos] === draft.text
                return (
                  <Field key={draft.key} data-invalid={draft.error ? true : undefined}>
                    <Textarea
                      mono
                      rows={1}
                      spellCheck={false}
                      placeholder="Coller un JSON ou un Markdown"
                      aria-label="Texte du message"
                      className="min-h-0 resize-none overflow-hidden"
                      value={draft.text}
                      onChange={(e) =>
                        touch(
                          drafts.map((d) =>
                            d.key === draft.key
                              ? {
                                  ...d,
                                  text: e.target.value,
                                  verified: null,
                                  error: ''
                                }
                              : d
                          )
                        )
                      }
                    />
                    <div className="flex min-w-0 flex-nowrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void verify(draft.key, draft.text)}
                      >
                        Vérifier
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!verified || draft.testing}
                        onClick={() => {
                          if (!verified) return
                          setDestination('')
                          setTestTarget({
                            key: draft.key,
                            kind: verified.kind
                          })
                        }}
                      >
                        Tester
                      </Button>
                      {verified ? (
                        <p className="text-muted-foreground min-w-0 flex-1 truncate text-xs leading-4">
                          {verified.kind === 'rcs' ? 'RCS' : 'Courriel'} · {verified.label}
                        </p>
                      ) : null}
                      <div className="ml-auto flex items-center gap-2">
                        <StoredMark
                          stored={saved}
                          name={saved ? 'Message, enregistré' : 'Message, à paramétrer'}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          aria-label="Supprimer le message"
                          onClick={() => touch(drafts.filter((i) => i.key !== draft.key))}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    {draft.error ? <FieldError errors={[{ message: draft.error }]} /> : null}
                  </Field>
                )
              })}
            </FieldGroup>
          ) : null}
        </FieldSet>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => touch([...drafts, blank()])}
        >
          Ajouter
        </Button>
      </div>
      {testTarget ? (
        <ModuleMessageTestDialog
          open
          kind={testTarget.kind}
          value={destination}
          sending={Boolean(drafts.find((d) => d.key === testTarget.key)?.testing)}
          onValue={setDestination}
          onCancel={() => setTestTarget(null)}
          onSend={() => void sendTest()}
        />
      ) : null}
    </AdminSection>
  )
}
