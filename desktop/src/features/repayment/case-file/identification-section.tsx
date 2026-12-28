import type { CommonData } from '@pierre/shared/repayment-case-file'

import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'

import { bindNullableText, FieldRow, FieldRows, FormSection, TextFieldRow } from './form-controls'

function SrInput(p: {
  id: string
  label: string
  placeholder?: string
  disabled?: boolean
  inputMode?: 'numeric'
  value: string | null
  onChange: (v: string | null) => void
}) {
  return (
    <>
      <FieldLabel htmlFor={p.id} className="sr-only">
        {p.label}
      </FieldLabel>
      <Input
        id={p.id}
        placeholder={p.placeholder ?? p.label}
        disabled={p.disabled}
        inputMode={p.inputMode}
        {...bindNullableText(p.value, p.onChange)}
      />
    </>
  )
}

export function IdentificationSection(p: {
  common: CommonData
  identifiersLocked?: boolean
  tenantIdLocked?: boolean
  onCommonChange: (patch: Partial<CommonData>) => void
}) {
  const { identification: id, logement: h } = p.common
  function patchId(patch: Partial<CommonData['identification']>) {
    return p.onCommonChange({ identification: { ...id, ...patch } })
  }
  function patchHousing(patch: Partial<CommonData['logement']>) {
    return p.onCommonChange({ logement: { ...h, ...patch } })
  }

  return (
    <FormSection id="identification" title="Identification">
      <FieldRows>
        <FieldRow
          wide
          title="Identifiants"
          description="Renseigner l’identifiant du client, puis l’identifiant locataire (avec 1 client → N locataires)."
          titleId="identifiants"
        >
          <FieldSet>
            <FieldLegend className="sr-only">Identifiants</FieldLegend>
            <FieldGroup className="w-auto flex-row justify-end">
              <Field className="w-40 shrink-0">
                <SrInput
                  id="id_client"
                  label="Identifiant client"
                  disabled={p.identifiersLocked}
                  value={id.id_client}
                  onChange={(clientId) => patchId({ id_client: clientId })}
                />
              </Field>
              <Field className="w-40 shrink-0">
                <SrInput
                  id="id_bail"
                  label="Identifiant bail"
                  disabled={p.identifiersLocked || p.tenantIdLocked}
                  value={id.id_bail}
                  onChange={(leaseId) => patchId({ id_bail: leaseId })}
                />
              </Field>
            </FieldGroup>
          </FieldSet>
        </FieldRow>
        <TextFieldRow
          id="id_lot"
          title="Logement"
          description="Renseigner l'identifiant du logement concerné."
          placeholder="Identifiant logement"
          disabled={p.identifiersLocked}
          value={id.id_lot}
          onChange={(lotId) => patchId({ id_lot: lotId })}
        />
        <FieldRow
          wide
          title="Adresse"
          description="Renseigner l'adresse du logement concerné."
          titleId="adresse"
        >
          <FieldSet>
            <FieldLegend className="sr-only">Adresse</FieldLegend>
            <FieldGroup className="w-auto flex-row justify-end">
              <Field className="w-64 shrink-0">
                <SrInput
                  id="adresse"
                  label="Adresse"
                  value={h.adresse}
                  onChange={(adresse) => patchHousing({ adresse })}
                />
              </Field>
              <Field className="w-24 shrink-0">
                <SrInput
                  id="code_postal"
                  label="Code postal"
                  placeholder="84110"
                  inputMode="numeric"
                  value={h.code_postal}
                  onChange={(postalCode) => patchHousing({ code_postal: postalCode })}
                />
              </Field>
              <Field className="w-36 shrink-0">
                <SrInput
                  id="commune"
                  label="Commune"
                  value={h.commune}
                  onChange={(commune) => patchHousing({ commune })}
                />
              </Field>
            </FieldGroup>
          </FieldSet>
        </FieldRow>
      </FieldRows>
    </FormSection>
  )
}
