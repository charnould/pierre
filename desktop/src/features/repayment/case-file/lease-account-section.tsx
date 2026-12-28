import {
  BANQUE_DE_FRANCE_SITUATIONS,
  type CommonData,
  CONTEST_MOTIVES,
  CONTEST_STATUSES,
  type DebtWithdrawal,
  type Guarantor
} from '@pierre/shared/repayment-case-file'

import {
  ChipsFieldRow,
  ConditionalFields,
  DateField,
  DateFieldRow,
  EuroFieldRow,
  EuroInput,
  FieldRow,
  FieldRows,
  FormSection,
  SelectFieldRow,
  SwitchRow,
  TextFieldRow
} from './form-controls'

const EMPTY_GUARANTOR: Guarantor = { prenom_et_nom: null, coordonnees: null }
const EMPTY_WITHDRAWAL: DebtWithdrawal = {
  montant_en_euros: null,
  en_cours_de_regularisation: false
}
const GUARANTOR_FIELDS = [
  ['prenom_et_nom', 'Prénom et nom', 'Prénom et nom'],
  ['coordonnees', 'Coordonnées', 'Téléphone ou courriel']
] as const
const ARREARS_MOTIVES: readonly string[] = [
  'Perte d’emploi',
  'Crédit à la consommation',
  'Séparation',
  'Deuil',
  'Fin du titre de séjour',
  'Frais médicaux',
  'Frais de réparation du véhicule',
  'Modification de la composition familiale',
  'Maladie',
  'Dépendance administrative et budgétaire',
  'Mauvaise gestion',
  'Violence conjugale',
  'SLS',
  'Addiction'
]

export function LeaseAccountSection(p: {
  common: CommonData
  onCommonChange: (patch: Partial<CommonData>) => void
}) {
  const { bail: lease, compte_locataire: account } = p.common
  const { garant: guarantor, retrait_dettes: withdrawal } = lease
  function patchLease(patch: Partial<CommonData['bail']>) {
    return p.onCommonChange({ bail: { ...lease, ...patch } })
  }
  function patchAccount(patch: Partial<CommonData['compte_locataire']>) {
    return p.onCommonChange({ compte_locataire: { ...account, ...patch } })
  }

  return (
    <FormSection id="bail" title="Bail et compte locataire">
      <FieldRows>
        <DateFieldRow
          id="debut_bail_le"
          title="Début du bail"
          description="Date de prise d’effet du bail."
          captionLayout="dropdown"
          value={lease.debut_bail_le}
          onChange={(leaseStartOn) => patchLease({ debut_bail_le: leaseStartOn })}
        />
        <SwitchRow
          id="garant"
          title="Garant"
          description="Indiquer si un garant a été identifié."
          checked={guarantor != null}
          controls="garant_details"
          onCheckedChange={(on) => patchLease({ garant: on ? { ...EMPTY_GUARANTOR } : null })}
        />
        {guarantor ? (
          <ConditionalFields id="garant_details" label="Informations sur le garant">
            {GUARANTOR_FIELDS.map(([key, title, placeholder]) => (
              <TextFieldRow
                key={key}
                id={`garant_${key}`}
                title={title}
                placeholder={placeholder}
                value={guarantor[key]}
                onChange={(v) => patchLease({ garant: { ...guarantor, [key]: v } })}
              />
            ))}
          </ConditionalFields>
        ) : null}
        <SwitchRow
          id="retrait_dettes"
          title="Effacement de dettes"
          description="Le titulaire a-t-il fait l’objet d’une procédure de rétablissement personnel (PRP) ou d’une admission en non-valeur (ANV) sur le précédent contrat ?"
          checked={withdrawal != null}
          controls="retrait_dettes_details"
          onCheckedChange={(on) =>
            patchLease({ retrait_dettes: on ? { ...EMPTY_WITHDRAWAL } : null })
          }
        />
        {withdrawal ? (
          <ConditionalFields id="retrait_dettes_details" label="Effacement de dettes">
            <EuroFieldRow
              id="retrait_dettes_montant"
              title="Montant"
              value={withdrawal.montant_en_euros}
              onChange={(amount) =>
                patchLease({
                  retrait_dettes: { ...withdrawal, montant_en_euros: amount }
                })
              }
            />
            <SwitchRow
              id="retrait_dettes_regularisation"
              title="En cours de régularisation"
              description="Indiquez si cette PRP ou cette ANV est en cours de régularisation."
              checked={withdrawal.en_cours_de_regularisation}
              onCheckedChange={(inRegularization) =>
                patchLease({
                  retrait_dettes: {
                    ...withdrawal,
                    en_cours_de_regularisation: inRegularization
                  }
                })
              }
            />
          </ConditionalFields>
        ) : null}
        <EuroFieldRow
          id="ancienne_dette_hors_solde_en_euros"
          title="Ancienne dette locative"
          description="Montant restant dû sur un ancien logement, hors du solde courant. Saisissez 0 s’il n’y en a pas."
          label="Ancienne dette locative"
          value={account.ancienne_dette_hors_solde_en_euros}
          onChange={(previousDebtAmount) =>
            patchAccount({
              ancienne_dette_hors_solde_en_euros: previousDebtAmount
            })
          }
        />
        <SwitchRow
          id="contentieux_anterieur"
          title="Précédente procédure de contentieux"
          description="Indiquer si une procédure contentieuse a déjà concerné le présent contrat."
          checked={lease.contentieux_anterieur}
          onCheckedChange={(priorLitigation) =>
            patchLease({ contentieux_anterieur: priorLitigation })
          }
        />
        <FieldRow
          title="Solde du compte"
          description="Montant signé à la date d’arrêté. Un montant positif est une dette envers le bailleur, un montant négatif est un crédit du locataire."
          htmlFor="solde_compte_en_euros"
        >
          <div className="flex items-center justify-end gap-2">
            <EuroInput
              id="solde_compte_en_euros"
              signed
              value={account.solde_compte_en_euros}
              onChange={(accountBalance) => patchAccount({ solde_compte_en_euros: accountBalance })}
            />
            <span>en date du</span>
            <DateField
              id="date_arrete_compte"
              label="Date d’arrêté"
              value={account.date_arrete_compte}
              onChange={(cutoffDate) => patchAccount({ date_arrete_compte: cutoffDate })}
            />
          </div>
        </FieldRow>
        <SelectFieldRow
          id="statut_contestation"
          title="Contestation"
          description="Indiquer si une partie de la dette actuelle est contestée."
          label="Contestation"
          value={account.statut_contestation}
          options={CONTEST_STATUSES}
          onValueChange={(s) =>
            s &&
            patchAccount(
              s === 'conteste'
                ? { statut_contestation: s }
                : {
                    statut_contestation: s,
                    montant_conteste_en_euros: s === 'non_conteste' ? 0 : null,
                    motifs_contestation: []
                  }
            )
          }
        />
        {account.statut_contestation === 'conteste' ? (
          <ConditionalFields id="contestation_details" label="Contestation">
            <EuroFieldRow
              id="montant_conteste_en_euros"
              title="Montant contesté"
              description="Partie de la dette que le ménage conteste."
              value={account.montant_conteste_en_euros}
              onChange={(disputedAmount) =>
                patchAccount({ montant_conteste_en_euros: disputedAmount })
              }
            />
            <ChipsFieldRow
              title="Motif de la contestation"
              description="Indiquer les motifs de la contestation. Plusieurs réponses sont possibles."
              titleId="motifs_contestation"
              inputId="motifs_contestation_choix"
              placeholder="Choisir un motif"
              empty="Aucun motif"
              items={CONTEST_MOTIVES}
              value={account.motifs_contestation}
              onValueChange={(disputeReasons) =>
                patchAccount({ motifs_contestation: disputeReasons })
              }
            />
          </ConditionalFields>
        ) : null}
        <DateFieldRow
          id="date_premier_loyer_impaye"
          title="Premier impayé"
          description="Date du premier loyer qui n’a pas été réglé."
          value={account.date_premier_loyer_impaye}
          onChange={(firstUnpaidRentDate) =>
            patchAccount({ date_premier_loyer_impaye: firstUnpaidRentDate })
          }
        />
        <ChipsFieldRow
          title="Motif de l’impayé"
          description="Indiquer les motifs de l’impayé. Plusieurs réponses sont possibles."
          titleId="motifs_impaye"
          inputId="motifs_impaye_choix"
          placeholder="Choisir un motif"
          empty="Aucun motif"
          items={ARREARS_MOTIVES}
          value={account.motifs_impaye}
          onValueChange={(arrearsReasons) => patchAccount({ motifs_impaye: arrearsReasons })}
        />
        <SelectFieldRow
          id="situation_banque_de_france"
          title="Quelle est la situation « Banque de France » du locataire ?"
          description="Procédure de surendettement auprès de la Banque de France."
          label="Situation Banque de France"
          value={lease.situation_banque_de_france}
          options={BANQUE_DE_FRANCE_SITUATIONS}
          onValueChange={(s) =>
            s &&
            patchLease({
              situation_banque_de_france: s,
              date_fin_moratoire: s === 'moratoire' ? lease.date_fin_moratoire : null
            })
          }
        />
        {lease.situation_banque_de_france === 'moratoire' ? (
          <ConditionalFields id="moratoire_details" label="Moratoire">
            <DateFieldRow
              id="date_fin_moratoire"
              title="Date de fin du moratoire"
              description="Date à laquelle le moratoire Banque de France prend fin."
              value={lease.date_fin_moratoire}
              onChange={(moratoriumEndDate) =>
                patchLease({ date_fin_moratoire: moratoriumEndDate })
              }
            />
          </ConditionalFields>
        ) : null}
      </FieldRows>
    </FormSection>
  )
}
