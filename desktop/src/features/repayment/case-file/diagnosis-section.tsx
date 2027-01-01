import {
  type CommonData,
  CONSENTS,
  EVICTION_RISKS,
  HOUSING_ORIENTATIONS,
  type SocialFinancialDiagnosis,
  type SocialWorker
} from '@pierre/shared/repayment-case-file'

import {
  ChipsFieldRow,
  ConditionalFields,
  DateFieldRow,
  FieldRows,
  FormSection,
  SelectFieldRow,
  SwitchRow,
  TextFieldRow
} from './form-controls'

const VULNERABILITIES: readonly string[] = [
  'Handicap',
  'Perte d’autonomie',
  'Troubles psychiques',
  'Addiction',
  'Personne âgée',
  'Isolement',
  'Famille monoparentale',
  'Violences intrafamiliales',
  'Illettrisme',
  'Absence de formation',
  'Barrière de la langue',
  'Non-recours aux droits',
  'Chômage long',
  'Logement inadapté',
  'Insalubrité',
  'Difficultés d’entretien du logement',
  'Sur-occupation',
  'Troubles de voisinage'
]

const MOBILIZABLE_AIDS: readonly string[] = [
  'FSL',
  'Action Logement',
  'Secours catholique',
  'Ligue contre le cancer'
]
const EMPTY_WORKER: SocialWorker = {
  prenom_et_nom: null,
  organisme: null,
  coordonnees: null,
  date_premiere_rencontre: null
}
const WORKER_FIELDS = [
  ['prenom_et_nom', 'Nom', 'Prénom et nom.', 'Prénom et nom'],
  ['organisme', 'Structure', 'Organisme ou service de rattachement.', 'Organisme'],
  ['coordonnees', 'Coordonnées', 'Courriel ou téléphone.', 'courriel ou téléphone']
] as const
const DIAGNOSIS_NOTES = [
  ['position_menage', 'Position du ménage', 'Ce que le ménage souhaite et ce qu’il propose.'],
  [
    'observations_bailleur',
    'Observations du bailleur',
    'Impact sur le logement, motifs de l’orientation, plan proposé et synthèse.'
  ]
] as const

export function DiagnosisSection(p: {
  common: CommonData
  onCommonChange: (patch: Partial<CommonData>) => void
  diagnosis: SocialFinancialDiagnosis
  onDiagnosisChange: (diagnosis: SocialFinancialDiagnosis) => void
}) {
  const social = p.common.travailleur_social
  function patchWorker(patch: Partial<SocialWorker>) {
    return social && p.onCommonChange({ travailleur_social: { ...social, ...patch } })
  }
  function patchDiagnosis(patch: Partial<SocialFinancialDiagnosis>) {
    return p.onDiagnosisChange({ ...p.diagnosis, ...patch })
  }

  return (
    <FormSection id="diagnostic" title="Diagnostic social">
      <FieldRows>
        <SelectFieldRow
          id="consentement_dsf"
          title="Consentement"
          description="Le ménage autorise-t-il les analyses et recherches nécessaires à la réalisation du diagnostic ?"
          label="Consentement"
          value={p.diagnosis.consentement_dsf}
          options={CONSENTS}
          onValueChange={(v) => v && patchDiagnosis({ consentement_dsf: v })}
        />
        <ChipsFieldRow
          title="Vulnérabilités"
          description="Quelles situations pèsent concrètement sur le maintien dans le logement ? Plusieurs réponses sont possibles."
          titleId="vulnerabilites"
          inputId="vulnerabilites_choix"
          placeholder="Choisir une vulnérabilité"
          empty="Aucune vulnérabilité"
          items={VULNERABILITIES}
          value={p.diagnosis.vulnerabilites}
          onValueChange={(vulnerabilites) => patchDiagnosis({ vulnerabilites })}
        />
        <ChipsFieldRow
          title="Risques en cas d’expulsion"
          description="Quels facteurs aggravent les conséquences d’une expulsion ? Plusieurs réponses sont possibles."
          titleId="risques_expulsion"
          inputId="risques_expulsion_choix"
          placeholder="Choisir un risque"
          empty="Aucun risque"
          items={EVICTION_RISKS}
          value={p.diagnosis.risques_expulsion}
          onValueChange={(evictionRisks) => patchDiagnosis({ risques_expulsion: evictionRisks })}
        />
        <ChipsFieldRow
          creatable
          title="Aides mobilisables"
          description="Quelles aides sont possiblement mobilisables ?"
          inputId="aides_mobilisables_choix"
          ariaLabel="Aides mobilisables"
          placeholder="Saisir ou choisir une aide"
          empty="Aucune aide"
          items={MOBILIZABLE_AIDS}
          value={p.common.aides_mobilisables}
          onValueChange={(mobilizableAids) =>
            p.onCommonChange({ aides_mobilisables: mobilizableAids })
          }
        />
        <SwitchRow
          id="travailleur_social"
          title="Travailleur social"
          description="Un travailleur social référent a-t-il d'ores et déjà été identifié ?"
          checked={social != null}
          controls="travailleur_social_details"
          onCheckedChange={(on) =>
            p.onCommonChange({
              travailleur_social: on ? { ...EMPTY_WORKER } : null
            })
          }
        />
        {social ? (
          <ConditionalFields
            id="travailleur_social_details"
            label="Informations sur le travailleur social"
          >
            {WORKER_FIELDS.map(([key, title, description, placeholder]) => (
              <TextFieldRow
                key={key}
                id={`travailleur_social_${key}`}
                title={title}
                description={description}
                placeholder={placeholder}
                value={social[key]}
                onChange={(v) => patchWorker({ [key]: v })}
              />
            ))}
            <DateFieldRow
              id="travailleur_social_date_premiere_rencontre"
              title="Première rencontre avec le locataire"
              value={social.date_premiere_rencontre}
              onChange={(firstMeetingDate) =>
                patchWorker({ date_premiere_rencontre: firstMeetingDate })
              }
            />
          </ConditionalFields>
        ) : null}
        {DIAGNOSIS_NOTES.map(([key, title, description]) => (
          <TextFieldRow
            key={key}
            multiline
            id={key}
            title={title}
            description={description}
            value={p.diagnosis[key]}
            onChange={(v) => patchDiagnosis({ [key]: v })}
          />
        ))}
        <SelectFieldRow
          id="orientation"
          title="Orientation"
          description="Quelle suite donner au logement du ménage : maintien, mutation, relogement ou départ ?"
          label="Orientation"
          value={p.diagnosis.orientation_logement}
          options={HOUSING_ORIENTATIONS}
          onValueChange={(v) => v && patchDiagnosis({ orientation_logement: v })}
        />
      </FieldRows>
    </FormSection>
  )
}
