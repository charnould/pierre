import type {
  InsuranceEmailMessage,
  MessageModule,
  ModuleMessage,
  RelocationEmailMessage,
  RelocationRcsMessage,
  RepaymentEmailMessage
} from '@pierre/shared/module-messages'
import type { RelocationRotation } from '@pierre/shared/relocation'
import { Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'

import type { TenantRepaymentRow } from '@/features/repayment/lib/classify-tenants'
import { serverApi } from '@/shared/api'
import { Button } from '@/shared/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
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
import {
  resolveInsuranceEmail,
  resolveInsuranceRcs,
  resolveRelocationEmail,
  resolveRelocationRcs,
  resolveRepaymentEmail,
  resolveRepaymentRcs
} from '@/shared/lib/module-messages'

import { StoredMark } from './stored-mark'

const TEST_NOTICE =
  'Les données envoyées et les placeholders sont fictifs. Le test est enregistré comme une activité technique, sans être rattaché à un dossier locataire. Ses réponses, webhooks et statuts ne sont pas affichés ici.'

const FICTIVE_TENANT = {
  id_bail: 'BAIL-TEST',
  id_client: 'CLI-TEST',
  solde_locataire: 0,
  emails_titulaires: 'locataire@exemple.fr',
  telephones_titulaires: '0600000000'
} satisfies TenantRepaymentRow

const FICTIVE_ROTATION: RelocationRotation = {
  id_dossier: 'LOT-TEST::initial',
  id_lot: 'LOT-TEST',
  id_bail_occupant: null,
  statut_patrimonial: 'en_exploitation',
  statut: 'vacant',
  etape: null,
  derniere_activite: null,
  referents: [],
  etiquettes: [],
  code_commune_insee: '21231',
  nom_commune: 'Dijon',
  batiment: 'Bat A',
  residence: 'Résidence Test',
  entree: 'A',
  numero_etage: 1,
  adresse_voie: '10 rue de la Liberté',
  gestion_hierarchie: null,
  nature_du_lot: 'logement',
  nombre_de_pieces: 3,
  surface_en_m2: 65,
  mode_financement: 'PLUS',
  loyer_mensuel_hors_charges_en_euros: 500,
  charges_mensuelles_en_euros: 80,
  classe_dpe: 'c',
  dpe_realise_le: '2024-03-15',
  annee_construction: 2005,
  est_en_qpv: false,
  est_avec_ascenseur: true,
  accessibilite: 'accessible',
  id_rpls: null,
  id_bail: null,
  locataire_sortant: 'Jean Dupont',
  locataire_entrant: 'Marie Martin',
  debut_bail_le: '2026-07-01',
  bail_sortant: {
    id_bail: 'BAIL-SORTANT',
    id_client: 'CLI-SORTANT',
    noms_titulaires: 'Jean Dupont',
    emails_titulaires: 'sortant@exemple.fr',
    telephones_titulaires: '0600000000',
    fin_juridique_bail_le: '2026-05-31',
    liberation_physique_le: '2026-05-31'
  },
  bail_entrant: {
    id_bail: 'BAIL-ENTRANT',
    id_client: 'CLI-ENTRANT',
    id_candidature: 'CAND-TEST',
    noms_titulaires: 'Marie Martin',
    emails_titulaires: 'entrant@exemple.fr',
    telephones_titulaires: '0600000001',
    debut_bail_le: '2026-07-01'
  },
  jours_de_vacance: 15,
  perte_vacance_en_euros: 290,
  montant_travaux_ht_en_euros: 1000,
  montant_travaux_ht_par_m2: 15,
  duree_travaux_en_jours: 20,
  disponibilite_calculee_le: '2026-06-20',
  disponibilite_manuelle_le: null,
  disponibilite_du_logement_le: '2026-06-20',
  jours_conflit_entree: null,
  candidatures: [
    {
      id_candidature: 'CAND-TEST',
      noms_candidats: 'Marie Martin',
      emails_candidats: 'candidat@exemple.fr',
      telephones_candidats: '0600000002',
      contingent_reservataire: null,
      proposition_emise_le: '2026-06-01',
      proposition_expire_le: '2026-06-30',
      visite_logement_prevue_le: '2026-06-18',
      visite_logement_realisee_le: null,
      acceptation_candidat_le: null,
      refus_candidat_le: null,
      inscription_caleol_le: null,
      seance_caleol_prevue_le: null,
      seance_caleol_tenue_le: null,
      decision_caleol: null,
      rang_caleol: null
    }
  ],
  travaux: [],
  jalons: {
    VCO: { etat: 'absent', date: null },
    ELS: { etat: 'absent', date: null },
    INS: { etat: 'absent', date: null },
    CAL: { etat: 'absent', date: null },
    SIG: { etat: 'absent', date: null }
  },
  facettes: {
    commercialisation: ['En cours'],
    travaux: ['Sans travaux'],
    disponibilite_du_logement_le: []
  }
}

type Draft = {
  key: string
  text: string
  verified: { text: string; message: ModuleMessage } | null
  error: string
  testing: boolean
}

function readStored(raw: string | null): string[] {
  if (!raw?.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) return parsed
  } catch {
    return []
  }
  return []
}

function blank(): Draft {
  return {
    key: crypto.randomUUID(),
    text: '',
    verified: null,
    error: '',
    testing: false
  }
}

export function ModuleMessageTestDialog({
  open,
  kind,
  value,
  sending,
  onValue,
  onCancel,
  onSend
}: {
  open: boolean
  kind: 'rcs' | 'email'
  value: string
  sending: boolean
  onValue: (value: string) => void
  onCancel: () => void
  onSend: () => void
}) {
  const fieldId = useId()
  const phone = kind === 'rcs'
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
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
            value={value}
            onChange={(event) => onValue(event.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Annuler
          </Button>
          <Button type="button" disabled={!value.trim() || sending} onClick={onSend}>
            Envoyer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MessageZone({
  draft,
  saved,
  onText,
  onVerify,
  onRemove,
  onTest
}: {
  draft: Draft
  saved: boolean
  onText: (text: string) => void
  onVerify: () => void
  onRemove: () => void
  onTest: (recipient: string) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [destination, setDestination] = useState('')
  const verified = draft.verified?.text === draft.text ? draft.verified.message : null
  const canTest = verified !== null && !draft.testing

  function test() {
    if (!verified || draft.testing) return
    setDestination('')
    setOpen(true)
  }

  async function send() {
    if (!verified || !destination.trim() || draft.testing) return
    const ok = await onTest(destination.trim())
    if (!ok) return
    setDestination('')
    setOpen(false)
  }

  return (
    <Field data-invalid={draft.error ? true : undefined}>
      <Textarea
        mono
        rows={1}
        spellCheck={false}
        placeholder="Coller un JSON ou un Markdown"
        aria-label="Texte du message"
        className="min-h-0 resize-none overflow-hidden"
        value={draft.text}
        onChange={(event) => onText(event.target.value)}
      />
      <div className="flex min-w-0 flex-nowrap items-center gap-2">
        <Button type="button" variant="outline" onClick={onVerify}>
          Vérifier
        </Button>
        <Button type="button" variant="outline" disabled={!canTest} onClick={test}>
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
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {draft.error ? <FieldError errors={[{ message: draft.error }]} /> : null}
      {open && verified ? (
        <ModuleMessageTestDialog
          open
          kind={verified.kind === 'rcs' ? 'rcs' : 'email'}
          value={destination}
          sending={draft.testing}
          onValue={setDestination}
          onCancel={() => setOpen(false)}
          onSend={() => void send()}
        />
      ) : null}
    </Field>
  )
}

const FICTIVE_INSURANCE_CASE = {
  id_bail: 'BAIL-TEST',
  id_lot_principal: 'LOT-TEST',
  noms_titulaires: 'Camille Martin',
  adresse_voie: '12 avenue Champollion',
  nom_commune: 'Dijon',
  echeance_assurance_habitation_le: '2026-12-31',
  emails_titulaires: 'charnould@pierre-ia.org',
  telephones_titulaires: '+33621804969'
}

const MESSAGES_HELP: Record<MessageModule, string> = {
  repayment:
    'Un JSON est un RCS. Un Markdown est un courriel : locataire pour Pierre, caf pour le client mail. Vérifier contrôle le texte sans l’enregistrer.',
  relocation:
    'Un JSON est un RCS (to : candidat, sortant ou entrant). Un Markdown est un courriel envoyé directement depuis PIERRE (to : candidat, sortant, entrant ou tiers). Vérifier contrôle le texte sans l’enregistrer.',
  insurance:
    'Un JSON est un RCS. Un Markdown est un courriel envoyé au locataire (to : locataire). Placeholders : {{ nom_locataire }}, {{ adresse }}, {{ commune }}, {{ id_lot }}, {{ id_bail }}, {{ date_echeance }}, {{ nom_organisme }}, {{ lien_depot }}, {{ motif }}. Vérifier contrôle le texte sans l’enregistrer.'
}

export function ModuleMessagesFieldSet({
  module = 'repayment',
  url,
  stored,
  defaultTexts,
  mark,
  optionalConfig = false,
  children,
  onDrafts,
  onTouch
}: {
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
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [dirty, setDirty] = useState(false)
  const [seen, setSeen] = useState<string | null | undefined>(undefined)
  const storedTexts = readStored(stored)

  if (!dirty && seen !== stored) {
    setSeen(stored)
    const initialTexts =
      storedTexts.length > 0 ? storedTexts : defaultTexts ? [...defaultTexts] : []
    setDrafts(initialTexts.map((text) => ({ ...blank(), text })))
  }

  useEffect(() => {
    onDrafts(drafts.map((draft) => draft.text).filter((text) => text.trim()))
  }, [drafts, onDrafts])

  function touch(next: Draft[]) {
    setDirty(true)
    setDrafts(next)
    onTouch()
  }

  function edit(key: string, text: string) {
    touch(
      drafts.map((draft) =>
        draft.key === key ? { ...draft, text, verified: null, error: '' } : draft
      )
    )
  }

  async function verify(key: string, text: string) {
    const response = await serverApi.verifyModuleMessage({ url, text, module })
    setDrafts((items) =>
      items.map((draft) => {
        if (draft.key !== key || draft.text !== text) return draft
        return response?.data
          ? { ...draft, verified: { text, message: response.data }, error: '' }
          : {
              ...draft,
              verified: null,
              error: response?.error?.message ?? 'Vérification impossible'
            }
      })
    )
  }

  async function test(key: string, recipient: string): Promise<boolean> {
    const current = drafts.find((draft) => draft.key === key)
    const verified = current?.verified
    const message = verified && current.text === verified.text ? verified.message : null
    if (!message) return false
    setDrafts((items) =>
      items.map((draft) => (draft.key === key ? { ...draft, testing: true } : draft))
    )

    const activityModule =
      module === 'relocation'
        ? ('relocation' as const)
        : module === 'insurance'
          ? ('assurances' as const)
          : ('impayes' as const)
    const targetRef =
      module === 'relocation'
        ? `test-${crypto.randomUUID()}::initial`
        : `test-${crypto.randomUUID()}`

    const envelope = {
      url,
      idempotencyKey: crypto.randomUUID(),
      module: activityModule,
      targetRef,
      recipient
    }

    let response
    if (module === 'insurance') {
      if (message.kind === 'rcs') {
        const resolved = resolveInsuranceRcs(message, FICTIVE_INSURANCE_CASE)
        response = await serverApi.sendCommunication({
          ...envelope,
          channel: 'rcs',
          content: {
            action: resolved.action,
            body: resolved.body,
            sms_fallback: resolved.sms_fallback,
            choices: resolved.choices
          }
        })
      } else {
        const resolved = resolveInsuranceEmail(
          message as InsuranceEmailMessage,
          FICTIVE_INSURANCE_CASE
        )
        response = await serverApi.sendCommunication({
          ...envelope,
          channel: 'email',
          content: {
            action: resolved.action,
            subject: resolved.subject,
            body: resolved.body
          }
        })
      }
    } else if (module === 'relocation') {
      const candidate = FICTIVE_ROTATION.candidatures[0] ?? null
      if (message.kind === 'rcs') {
        const resolved = resolveRelocationRcs(
          message as RelocationRcsMessage,
          FICTIVE_ROTATION,
          candidate
        )
        response = await serverApi.sendCommunication({
          ...envelope,
          channel: 'rcs',
          content: {
            action: resolved.action,
            body: resolved.body,
            sms_fallback: resolved.sms_fallback,
            choices: resolved.choices
          }
        })
      } else {
        const resolved = resolveRelocationEmail(
          message as RelocationEmailMessage,
          FICTIVE_ROTATION,
          candidate
        )
        response = await serverApi.sendCommunication({
          ...envelope,
          channel: 'email',
          content: {
            action: resolved.action,
            subject: resolved.subject,
            body: resolved.body
          }
        })
      }
    } else if (message.kind === 'rcs') {
      response = await serverApi.sendCommunication({
        ...envelope,
        channel: 'rcs',
        content: resolveRepaymentRcs(message, FICTIVE_TENANT)
      })
    } else {
      const resolved = resolveRepaymentEmail(message as RepaymentEmailMessage, FICTIVE_TENANT)
      response = await serverApi.sendCommunication({
        ...envelope,
        channel: 'email',
        content: { action: resolved.action, subject: resolved.subject, body: resolved.body }
      })
    }

    setDrafts((items) =>
      items.map((draft) => (draft.key === key ? { ...draft, testing: false } : draft))
    )
    if (!response || 'error' in response) {
      toast.add({ title: response?.error.message ?? 'Envoi impossible', type: 'error' })
      return false
    }
    toast.add({ title: 'Message de test envoyé', type: 'success' })
    return true
  }

  return (
    <section aria-labelledby="setup-configuration">
      <Card>
        <CardHeader>
          <CardTitle id="setup-configuration">Configuration</CardTitle>
          {mark || !optionalConfig ? (
            <CardAction>
              {mark ? (
                <StoredMark name={mark} />
              ) : (
                <StoredMark stored={false} name="À paramétrer" />
              )}
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            {children}
            <FieldSet>
              <FieldLegend>Messages</FieldLegend>
              <FieldDescription>{MESSAGES_HELP[module]}</FieldDescription>
              {drafts.length > 0 ? (
                <FieldGroup variant="rows">
                  {drafts.map((draft, position) => (
                    <MessageZone
                      key={draft.key}
                      draft={draft}
                      saved={storedTexts[position] === draft.text}
                      onText={(text) => edit(draft.key, text)}
                      onVerify={() => void verify(draft.key, draft.text)}
                      onRemove={() => touch(drafts.filter((item) => item.key !== draft.key))}
                      onTest={(recipient) => test(draft.key, recipient)}
                    />
                  ))}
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
        </CardContent>
      </Card>
    </section>
  )
}
