import {
  type Adult,
  blankAdult,
  blankChild,
  type Child,
  type CommonData,
  LEASE_STATUSES,
  nextPersonId,
  RESIDENCE_MODES,
  showsCorrespondenceAddress,
  YES_NO
} from '@pierre/shared/repayment-case-file'
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger
} from '@/shared/components/ui/popover'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

import {
  bindNullableText,
  CodeSelect,
  DateField,
  FormSection,
  RemoveButton,
  SelectCell,
  type TableColumn,
  TableFieldSet,
  TextCell
} from './form-controls'

const EMPLOYMENT_TYPES = [
  'Salarié en CDI',
  'Salarié en CDI (période d’essai)',
  'Salarié en CDD',
  'Salarié en CDD (période d’essai)',
  'Intérimaire',
  'Indépendant / Auto-entrepreneur',
  'Chef d’entreprise',
  'Fonctionnaire / Agent public',
  'Sans emploi',
  'Étudiant',
  'En formation',
  'Retraité',
  'Sans activité professionnelle',
  'Autre'
] as const

const ID_COLS: readonly TableColumn[] = [
  'Prénom',
  'Nom',
  { header: 'Naissance', colClass: 'w-col-date' }
]
const ADULT_COLS: readonly TableColumn[] = [
  ...ID_COLS,
  'Emploi',
  'Employeur',
  'N° CAF',
  'Situation au bail',
  { header: 'Détails et retrait', colClass: 'w-col-8', srOnly: true }
]
const CHILD_COLS: readonly TableColumn[] = [
  ...ID_COLS,
  'À charge',
  'Résidence',
  { header: 'Retirer', colClass: 'w-col-8', center: true, srOnly: true }
]
const CHILD_RESIDENCE = RESIDENCE_MODES.filter(([code]) => code !== 'non_occupante')
const NAME_FIELDS = [
  ['prenom', 'Prénom'],
  ['nom', 'Nom']
] as const
const ADULT_TEXT_FIELDS = [
  ['employeur', 'Employeur'],
  ['allocataire_caf', 'N° CAF']
] as const
const NOTICE_DATES = [
  [
    'date_reception_preavis',
    'Date de réception du préavis de congé',
    'Jour où le bailleur a reçu le congé.'
  ],
  ['date_effet_conge', 'Date d’effet du congé', 'Jour où le congé prend effet.'],
  [
    'date_fin_solidarite',
    'Date de fin de solidarité',
    'Dernier jour de solidarité du titulaire parti.'
  ]
] as const

function adultDisplayName(a: Adult, i: number) {
  return (
    [a.prenom, a.nom]
      .map((s) => s?.trim() ?? '')
      .filter(Boolean)
      .join(' ') || `Adulte ${i + 1}`
  )
}

export function patchAdult(adult: Adult, patch: Partial<Adult>): Adult {
  const next = { ...adult, ...patch }
  if (!showsCorrespondenceAddress(next.mode_residence)) next.adresse_correspondance = null
  return next
}

export function HouseholdSection(p: {
  household: CommonData['foyer']
  onChange: (household: CommonData['foyer']) => void
  openDetailIndex?: number | null
  onOpenDetailIndexChange?: (index: number | null) => void
}) {
  const { household: h, onChange } = p
  function setAdult(i: number, patch: Partial<Adult>) {
    return onChange({
      ...h,
      adultes: h.adultes.map((a, idx) => (idx === i ? patchAdult(a, patch) : a))
    })
  }
  function setChild(i: number, patch: Partial<Child>) {
    return onChange({
      ...h,
      enfants: h.enfants.map((c, idx) => (idx === i ? { ...c, ...patch } : c))
    })
  }

  return (
    <FormSection id="foyer" title="Membres du foyer">
      <TableFieldSet
        legendVariant="legend"
        title="Adultes"
        description="Toutes les personnes majeures du foyer, titulaires ou non."
        action="Ajouter un adulte"
        caption="Adultes"
        columns={ADULT_COLS}
        onAdd={() =>
          onChange({
            ...h,
            adultes: [...h.adultes, blankAdult(nextPersonId(h))]
          })
        }
      >
        {h.adultes.map((adult, i) => (
          <TableRow key={adult.id_personne}>
            <PersonIdentityCells
              id={`adult_${i}`}
              person={adult}
              onChange={(d) => setAdult(i, d)}
            />
            <SelectCell
              minWidth
              id={`adult_${i}_type_emploi`}
              label="Type d’emploi"
              placeholder="Type"
              value={adult.type_emploi}
              options={EMPLOYMENT_TYPES}
              onValueChange={(employmentType) => setAdult(i, { type_emploi: employmentType })}
            />
            {ADULT_TEXT_FIELDS.map(([k, label]) => (
              <TextCell
                key={k}
                id={`adult_${i}_${k}`}
                label={label}
                value={adult[k]}
                onChange={(v) => setAdult(i, { [k]: v })}
              />
            ))}
            <SelectCell
              id={`adult_${i}_statut_bail`}
              label="Situation au bail"
              value={adult.statut_bail}
              options={LEASE_STATUSES}
              onValueChange={(leaseStatus) =>
                leaseStatus && setAdult(i, { statut_bail: leaseStatus })
              }
            />
            <TableCell>
              <div className="flex items-center justify-end gap-1">
                <AdultDetailsPopover
                  index={i}
                  adult={adult}
                  open={p.onOpenDetailIndexChange ? (p.openDetailIndex ?? null) === i : undefined}
                  onOpenChange={
                    p.onOpenDetailIndexChange
                      ? (open) => p.onOpenDetailIndexChange?.(open ? i : null)
                      : undefined
                  }
                  onChange={(d) => setAdult(i, d)}
                />
                <RemoveButton
                  label={`Retirer ${adultDisplayName(adult, i)}`}
                  disabled={h.adultes.length === 1}
                  onClick={() =>
                    onChange({
                      ...h,
                      adultes: h.adultes.filter((a) => a.id_personne !== adult.id_personne)
                    })
                  }
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableFieldSet>

      <TableFieldSet
        legendVariant="legend"
        title="Enfants"
        description="Toutes les personnes mineures du foyer."
        action="Ajouter un enfant"
        caption="Enfants"
        columns={CHILD_COLS}
        empty="Aucun enfant renseigné."
        isEmpty={h.enfants.length === 0}
        onAdd={() =>
          onChange({
            ...h,
            enfants: [...h.enfants, blankChild(nextPersonId(h))]
          })
        }
      >
        {h.enfants.map((child, i) => (
          <TableRow key={child.id_personne}>
            <PersonIdentityCells
              id={`child_${i}`}
              person={child}
              onChange={(d) => setChild(i, d)}
            />
            <SelectCell
              id={`child_${i}_a_charge`}
              label="À charge"
              value={child.a_charge}
              options={YES_NO}
              onValueChange={(dependent) => dependent && setChild(i, { a_charge: dependent })}
            />
            <SelectCell
              id={`child_${i}_mode_residence`}
              label="Mode de résidence"
              value={child.mode_residence}
              options={CHILD_RESIDENCE}
              onValueChange={(residenceMode) => setChild(i, { mode_residence: residenceMode })}
            />
            <TableCell className="text-center">
              <RemoveButton
                label={`Retirer ${child.prenom ?? ''} ${child.nom ?? ''}`.trim()}
                onClick={() =>
                  onChange({
                    ...h,
                    enfants: h.enfants.filter((c) => c.id_personne !== child.id_personne)
                  })
                }
              />
            </TableCell>
          </TableRow>
        ))}
      </TableFieldSet>
    </FormSection>
  )
}

function PopoverField(p: { id: string; label: string; description: string; children: ReactNode }) {
  return (
    <Field>
      <FieldLabel htmlFor={p.id}>{p.label}</FieldLabel>
      <FieldDescription>{p.description}</FieldDescription>
      {p.children}
    </Field>
  )
}

function AdultDetailsPopover(p: {
  index: number
  adult: Adult
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onChange: (patch: Partial<Adult>) => void
}) {
  const { index: i, adult, onChange } = p
  const name = adultDisplayName(adult, i)
  const mail = adult.adresse_correspondance
  function setMail(patch: Partial<NonNullable<Adult['adresse_correspondance']>>) {
    const addr = {
      adresse: mail?.adresse ?? null,
      code_postal: mail?.code_postal ?? null,
      commune: mail?.commune ?? null,
      ...patch
    }
    onChange({
      adresse_correspondance: !addr.adresse && !addr.code_postal && !addr.commune ? null : addr
    })
  }
  const notice =
    adult.statut_bail === 'titulaire_actuel' || adult.statut_bail === 'ancien_titulaire'

  return (
    <Popover open={p.open} onOpenChange={p.onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  id={`adult_${i}_details`}
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Détails de ${name}`}
                />
              }
            />
          }
        >
          <Ellipsis />
        </TooltipTrigger>
        <TooltipContent>Détails</TooltipContent>
      </Tooltip>
      <PopoverContent align="end">
        <PopoverHeader>
          <PopoverTitle>Détails — {name}</PopoverTitle>
        </PopoverHeader>
        <FieldGroup>
          <PopoverField
            id={`adult_${i}_mode_residence`}
            label="Occupation"
            description="Présence réelle de la personne dans le logement."
          >
            <CodeSelect
              id={`adult_${i}_mode_residence`}
              label="Occupation"
              value={adult.mode_residence}
              options={RESIDENCE_MODES}
              onValueChange={(residenceMode) => onChange({ mode_residence: residenceMode })}
            />
          </PopoverField>
          {showsCorrespondenceAddress(adult.mode_residence) ? (
            <>
              <PopoverField
                id={`adult_${i}_correspondance_adresse`}
                label="Adresse de correspondance"
                description="Adresse postale, distincte de celle du logement."
              >
                <Input
                  id={`adult_${i}_correspondance_adresse`}
                  placeholder="12 rue des Lilas"
                  {...bindNullableText(mail?.adresse ?? null, (adresse) => setMail({ adresse }))}
                />
              </PopoverField>
              <FieldGroup className="flex-row">
                <Field className="w-28 shrink-0">
                  <FieldLabel className="sr-only" htmlFor={`adult_${i}_correspondance_code_postal`}>
                    Code postal
                  </FieldLabel>
                  <Input
                    id={`adult_${i}_correspondance_code_postal`}
                    placeholder="Code postal"
                    {...bindNullableText(mail?.code_postal ?? null, (postalCode) =>
                      setMail({ code_postal: postalCode })
                    )}
                  />
                </Field>
                <Field className="w-auto min-w-0 flex-1">
                  <FieldLabel className="sr-only" htmlFor={`adult_${i}_correspondance_commune`}>
                    Ville
                  </FieldLabel>
                  <Input
                    id={`adult_${i}_correspondance_commune`}
                    placeholder="Ville"
                    {...bindNullableText(mail?.commune ?? null, (commune) => setMail({ commune }))}
                  />
                </Field>
              </FieldGroup>
            </>
          ) : null}
          {notice
            ? NOTICE_DATES.map(([field, label, description]) => (
                <PopoverField
                  key={field}
                  id={`adult_${i}_${field}`}
                  label={label}
                  description={description}
                >
                  <DateField
                    id={`adult_${i}_${field}`}
                    value={adult[field]}
                    onChange={(value) => onChange({ [field]: value })}
                  />
                </PopoverField>
              ))
            : null}
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

function PersonIdentityCells(p: {
  id: string
  person: Pick<Adult, 'prenom' | 'nom' | 'date_naissance'>
  onChange: (patch: Partial<Pick<Adult, 'prenom' | 'nom' | 'date_naissance'>>) => void
}) {
  return (
    <>
      {NAME_FIELDS.map(([k, label]) => (
        <TextCell
          key={k}
          id={`${p.id}_${k}`}
          label={label}
          value={p.person[k]}
          onChange={(v) => p.onChange({ [k]: v })}
        />
      ))}
      <TableCell className="min-w-0">
        <DateField
          id={`${p.id}_date_naissance`}
          value={p.person.date_naissance}
          onChange={(birthDate) => p.onChange({ date_naissance: birthDate })}
          label="Date de naissance"
          captionLayout="dropdown"
          className="w-fit justify-self-start"
        />
      </TableCell>
    </>
  )
}
