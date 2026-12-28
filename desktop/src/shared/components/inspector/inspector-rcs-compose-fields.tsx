import {
  RCS_CHOICES_MAX,
  type RcsChoice,
  rcsComposeReady,
  type RcsComposeValue
} from '@pierre/shared/rcs-message'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useId } from 'react'

import { SelectItems } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import { Input } from '@/shared/components/ui/input'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Textarea } from '@/shared/components/ui/textarea'

import { InspectorComposeField } from './inspector-compose-field'
import { InspectorComposeFooter } from './inspector-compose-shell'

const TYPE_ITEMS = [
  { value: 'reply', label: 'Réponse' },
  { value: 'dial', label: 'Appel' },
  { value: 'url', label: 'Lien' }
] as const

function makeChoice(kind: (typeof TYPE_ITEMS)[number]['value'], label = ''): RcsChoice {
  return kind === 'dial'
    ? { type: 'dial', label, phone: '' }
    : kind === 'url'
      ? { type: 'url', label, url: '' }
      : { type: 'reply', label }
}

export function InspectorRcsFieldset(p: {
  value: RcsComposeValue
  onChange: (value: RcsComposeValue) => void
  disabled?: boolean
  body?: ReactNode
  bodyId?: string
  fillBody?: boolean
}) {
  const phoneId = useId()
  const genBodyId = useId()
  const smsId = useId()
  const bodyId = p.bodyId ?? genBodyId
  const disabled = p.disabled ?? false
  function patch(partial: Partial<RcsComposeValue>) {
    return p.onChange({ ...p.value, ...partial })
  }

  return (
    <>
      <InspectorComposeField htmlFor={phoneId} label="Téléphone">
        <Input
          id={phoneId}
          value={p.value.destinataire}
          disabled={disabled}
          onChange={(e) => patch({ destinataire: e.target.value })}
          type="tel"
          placeholder="06 12 34 56 78"
          autoComplete="tel"
        />
      </InspectorComposeField>
      <InspectorComposeField
        htmlFor={bodyId}
        label="Message RCS"
        className={p.fillBody ? 'min-h-0 flex-1' : undefined}
        contentClassName={p.fillBody ? 'min-h-0 flex-1' : undefined}
      >
        {p.body ?? (
          <Textarea
            id={bodyId}
            value={p.value.body}
            disabled={disabled}
            onChange={(e) => patch({ body: e.target.value })}
            placeholder="Rédigez votre RCS…"
            rows={5}
            className="min-h-28 resize-none"
          />
        )}
      </InspectorComposeField>
      <InspectorComposeField
        label="Actions proposées"
        hint="Boutons affichés sur le téléphone. Ils ne partent pas avec le SMS."
      >
        <div className="flex flex-col gap-2">
          {p.value.choices.map((choice, idx) => {
            function set(next: RcsChoice) {
              return patch({
                choices: p.value.choices.map((c, i) => (i === idx ? next : c))
              })
            }
            return (
              <div key={`${choice.type}-${idx}`} className="flex min-w-0 flex-col gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Select
                    items={[...TYPE_ITEMS]}
                    value={choice.type}
                    disabled={disabled}
                    onValueChange={(next) =>
                      (next === 'reply' || next === 'dial' || next === 'url') &&
                      set(makeChoice(next, choice.label))
                    }
                  >
                    <SelectTrigger className="w-32 shrink-0" aria-label="Type d’action">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="start">
                      <SelectItems items={[...TYPE_ITEMS]} />
                    </SelectContent>
                  </Select>
                  <Input
                    aria-label="Libellé du bouton"
                    placeholder="Libellé"
                    value={choice.label}
                    disabled={disabled}
                    onChange={(e) => set({ ...choice, label: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Retirer l’action"
                    disabled={disabled}
                    onClick={() =>
                      patch({
                        choices: p.value.choices.filter((_, i) => i !== idx)
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </div>
                {choice.type !== 'reply' && (
                  <Input
                    aria-label={choice.type === 'dial' ? 'Numéro à appeler' : 'Lien'}
                    placeholder={choice.type === 'dial' ? '01 23 45 67 89' : 'https://'}
                    value={choice.type === 'dial' ? choice.phone : choice.url}
                    disabled={disabled}
                    onChange={(e) =>
                      set(
                        choice.type === 'dial'
                          ? { ...choice, phone: e.target.value }
                          : { ...choice, url: e.target.value }
                      )
                    }
                  />
                )}
              </div>
            )
          })}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={disabled || p.value.choices.length >= RCS_CHOICES_MAX}
              render={<Button type="button" variant="outline" size="sm" className="w-fit" />}
            >
              <Plus className="size-3.5" aria-hidden />
              Ajouter une action
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
              {TYPE_ITEMS.map((item) => (
                <DropdownMenuItem
                  key={item.value}
                  onClick={() =>
                    patch({
                      choices: [...p.value.choices, makeChoice(item.value)]
                    })
                  }
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </InspectorComposeField>
      <InspectorComposeField
        htmlFor={smsId}
        label="SMS de secours"
        hint="Si vide, le message RCS est utilisé. Envoyé au même numéro si le RCS échoue."
      >
        <Textarea
          id={smsId}
          value={p.value.sms_fallback}
          disabled={disabled}
          onChange={(e) => patch({ sms_fallback: e.target.value })}
          placeholder="Rédigez le SMS de secours…"
          rows={4}
          className="min-h-24 resize-none"
        />
      </InspectorComposeField>
    </>
  )
}

export function InspectorRcsComposeFields(p: {
  value: RcsComposeValue
  onChange: (value: RcsComposeValue) => void
  onCancel: () => void
  onSend: () => void
  sending?: boolean
}) {
  return (
    <>
      <InspectorRcsFieldset value={p.value} onChange={p.onChange} disabled={p.sending} />
      <InspectorComposeFooter onCancel={p.onCancel} pending={p.sending}>
        <Button
          type="button"
          size="sm"
          disabled={!rcsComposeReady(p.value) || p.sending}
          onClick={p.onSend}
        >
          Envoyer
        </Button>
      </InspectorComposeFooter>
    </>
  )
}
