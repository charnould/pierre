import { z } from 'zod'

/** Longest schedule a user can enter. Confirmation thresholds stop before this. */
export const MAX_SCHEDULE_MONTHS = 36

export const HOUSING_COST = 'cout_logement_net'

export const YES_NO = [
  ['oui', 'Oui'],
  ['non', 'Non'],
  ['inconnu', 'Inconnu'],
  ['non_concerne', 'Non concerné']
] as const

export const LEASE_STATUSES = [
  ['inconnu', 'Inconnu'],
  ['titulaire_actuel', 'Titulaire actuel'],
  ['non_titulaire', 'Non-titulaire'],
  ['ancien_titulaire', 'Ancien titulaire']
] as const

export const RESIDENCE_MODES = [
  ['permanente', 'Permanente'],
  ['alternee', 'Alternée'],
  ['occasionnelle', 'Occasionnelle'],
  ['non_occupante', 'Non-occupante']
] as const

export const CONTEST_STATUSES = [
  ['conteste', 'Contestée'],
  ['non_conteste', 'Non contestée'],
  ['inconnu', 'Inconnu']
] as const

export const BANQUE_DE_FRANCE_SITUATIONS = [
  ['aucune', 'Aucune procédure'],
  ['instruction', 'Dossier recevable en cours d’instruction'],
  ['mesures_imposees', 'Plan ou mesures imposés'],
  ['prp', 'Plan de redressement personnel (PRP)'],
  ['moratoire', 'Moratoire']
] as const

export const CONTEST_MOTIVES = [
  'Loyer',
  'Charges',
  'Sinistre',
  'Travaux',
  'SLS',
  'Aide au logement',
  'Dépôt de garantie',
  'Frais d’huissier',
  'Erreur d’imputation',
  'Autres'
] as const

export const PROOF_LEVELS = [
  ['declare', 'Déclaré'],
  ['justifie', 'Justifié']
] as const

export const CONSENTS = [
  ['accorde', 'Accordé'],
  ['refuse', 'Refusé'],
  ['non_recueilli', 'Non recueilli'],
  ['non_renseigne', 'Non renseigné']
] as const

export const HOUSING_ORIENTATIONS = [
  ['maintien', 'Maintien'],
  ['mutation', 'Mutation'],
  ['relogement', 'Relogement'],
  ['depart', 'Départ'],
  ['a_evaluer', 'À évaluer']
] as const

export const SCHEDULE_ASSESSMENTS = [
  ['soutenable', 'Soutenable'],
  ['non_soutenable', 'Non soutenable'],
  ['non_evalue', 'Non évalué']
] as const

export const CONTESTED_TREATMENTS = [
  ['non_concerne', 'Non concerné'],
  ['inclus', 'Inclus'],
  ['exclu', 'Exclu'],
  ['a_decider', 'À décider']
] as const

type Choice = readonly [string, string, string]
type Group = readonly [string, readonly Choice[]]

export const MONTHLY_INCOME = [
  [
    'Ressources d’activité',
    [
      ['salaire_net', 'Salaire net', 'CDI, CDD, intérim, alternance'],
      [
        'revenus_activite_independante',
        'Revenus d’activité indépendante',
        'auto-entreprise, entreprise, activité libérale'
      ],
      [
        'allocations_chomage',
        'Allocations chômage',
        'ARE, allocation de sécurisation professionnelle'
      ],
      [
        'indemnites_journalieres',
        'Indemnités journalières',
        'maladie, accident du travail, maternité'
      ]
    ]
  ],
  [
    'Pensions',
    [
      ['pensions_retraite', 'Pensions de retraite', 'retraite de base, complémentaire'],
      ['pensions_invalidite', 'Pensions d’invalidité', 'pension d’invalidité, rente d’incapacité'],
      [
        'pensions_alimentaires_recues',
        'Pensions alimentaires reçues',
        'pension versée pour les enfants'
      ]
    ]
  ],
  [
    'Prestations',
    [
      [
        'prestations_familiales',
        'Prestations familiales',
        'allocations familiales, complément familial, allocation de soutien familial'
      ],
      ['aides_au_logement', 'Aides au logement', 'APL, ALF, ALS'],
      ['minima_sociaux', 'Minima sociaux', 'RSA, allocation aux adultes handicapés'],
      ['prime_activite', 'Prime d’activité', 'prime d’activité']
    ]
  ],
  [
    'Autres ressources',
    [
      ['revenus_locatifs', 'Revenus locatifs', 'loyers perçus'],
      ['autres_ressources', 'Autres ressources', 'aide régulière d’un proche, autres revenus']
    ]
  ]
] as const satisfies readonly Group[]

export const ONE_OFF_INCOME = [
  ['prime_exceptionnelle', 'Prime exceptionnelle', 'prime employeur, prime de fin d’année'],
  ['rappel_prestations', 'Rappel de prestations', 'CAF, chômage, retraite'],
  [
    'indemnites_exceptionnelles',
    'Indemnités exceptionnelles',
    'indemnisation, dommages et intérêts'
  ],
  ['heritage_donation', 'Héritage et donation', 'succession, don familial'],
  ['vente_bien', 'Vente d’un bien', 'véhicule, mobilier, autre bien'],
  ['aide_exceptionnelle', 'Aide exceptionnelle', 'aide familiale, aide d’une association'],
  ['deblocage_epargne', 'Déblocage d’épargne', 'livret, épargne salariale'],
  [
    'remboursement_exceptionnel',
    'Remboursement exceptionnel',
    'trop-perçu d’impôts, remboursement de frais'
  ],
  [
    'autres_ressources_ponctuelles',
    'Autres ressources ponctuelles',
    'rentrée d’argent exceptionnelle non couverte'
  ]
] as const satisfies readonly Choice[]

export const MONTHLY_EXPENSES = [
  ['cout_logement_net', 'Loyer net', 'loyer et charges, déduction faite des aides'],
  ['credits_en_cours', 'Crédits en cours', 'immobilier, consommation, automobile'],
  ['assurance_habitation', 'Assurance habitation', 'multirisque, assurance locative'],
  ['sante', 'Santé', 'mutuelle, frais médicaux réguliers'],
  ['energie_eau', 'Énergie et fluide', 'électricité, gaz, eau'],
  ['telecommunications', 'Télécommunications', 'téléphone, internet, télévision'],
  ['transport', 'Transport', 'transports en commun, carburant, assurance automobile'],
  ['alimentation', 'Alimentation', 'courses alimentaires, produits courants'],
  ['garde_scolarite', 'Garde et scolarité', 'crèche, cantine, garde d’enfants'],
  [
    'pensions_alimentaires',
    'Pensions alimentaires',
    'pensions versées aux enfants ou à l’ex-conjoint'
  ],
  ['impots', 'Impôts', 'taxe foncière et autres'],
  ['abonnements', 'Abonnements', 'plateformes, services, adhésions'],
  ['autres_charges', 'Autres charges', 'dépenses récurrentes non couverte']
] as const satisfies readonly Choice[]

export const ONE_OFF_EXPENSES = [
  ['dette_a_rembourser', 'Dette à rembourser', 'dette familiale, crédit impayé, autre dette'],
  ['sante_ponctuelle', 'Santé', 'soins dentaires, lunettes, frais médicaux exceptionnels'],
  ['vehicule', 'Véhicule', 'réparation, entretien, contrôle technique'],
  ['logement', 'Logement', 'réparation, mobilier, équipement indispensable'],
  ['energie_eau_ponctuelle', 'Énergie et fluide', 'régularisation de facture, impayé'],
  ['impots_ponctuels', 'Impôts', 'rappel, régularisation fiscale'],
  ['justice', 'Justice', 'frais d’avocat, frais de procédure'],
  ['enfants', 'Enfants', 'rentrée scolaire, équipement, dépense exceptionnelle'],
  ['demenagement', 'Déménagement', 'transport, dépôt de garantie, frais d’installation'],
  ['famille', 'Famille', 'frais exceptionnels liés à un proche'],
  ['autres_depenses', 'Autres dépenses', 'dépense exceptionnelle non couverte']
] as const satisfies readonly Choice[]

export const EVICTION_RISKS = [
  'Enfants mineurs',
  'Personne de 65 ans ou plus',
  'Femme enceinte',
  'Absence de solution de relogement'
] as const

const BUDGET_LABELS = new Map<string, string>([
  ...MONTHLY_INCOME.flatMap(([, rows]) => rows.map(([code, label]) => [code, label] as const)),
  ...ONE_OFF_INCOME.map(([code, label]) => [code, label] as const),
  ...MONTHLY_EXPENSES.map(([code, label]) => [code, label] as const),
  ...ONE_OFF_EXPENSES.map(([code, label]) => [code, label] as const)
])

export function budgetTypeLabel(code: string | null): string {
  if (!code) return ''
  return BUDGET_LABELS.get(code) ?? code
}

// ---------------------------------------------------------------------------
// Zod primitives
// ---------------------------------------------------------------------------

function isCivilCalendarDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return false
  const year = Number(match[1])
  const monthIndex = Number(match[2])
  const date = Number(match[3])
  const utc = new Date(Date.UTC(year, monthIndex - 1, date))
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === monthIndex - 1 &&
    utc.getUTCDate() === date
  )
}

const strictTrimmed = z.string().refine((v) => v.trim().length > 0 && v === v.trim(), {
  message: 'Texte invalide.'
})

const nullableText = strictTrimmed.nullable()
const civilDate = strictTrimmed.refine(isCivilCalendarDate, {
  message: 'Date civile invalide.'
})
const nullableCivilDate = civilDate.nullable()
const nullableMonth = strictTrimmed
  .refine((v) => /^\d{4}-\d{2}$/.test(v) && isCivilCalendarDate(`${v}-01`), {
    message: 'Mois invalide.'
  })
  .nullable()

const eurosNumber = z
  .number()
  .finite()
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) <= 1e-6, {
    message: 'Montant en euros invalide.'
  })
  .transform((v) => {
    const rounded = Math.round(v * 100) / 100
    return rounded === 0 ? 0 : rounded
  })

const nullableEuros = eurosNumber.nullable()
const nullableFigure = z.number().finite().nullable()

function codesOf<const T extends readonly (readonly [string, ...string[]])[]>(items: T) {
  return items.map((item) => item[0]) as [T[number][0], ...T[number][0][]]
}

const YesNoSchema = z.enum(codesOf(YES_NO))
const LeaseStatusSchema = z.enum(codesOf(LEASE_STATUSES))
const ResidenceModeSchema = z.enum(codesOf(RESIDENCE_MODES))
const ContestStatusSchema = z.enum(codesOf(CONTEST_STATUSES))
const BanqueDeFranceSchema = z.enum(codesOf(BANQUE_DE_FRANCE_SITUATIONS))
const ProofLevelSchema = z.enum(codesOf(PROOF_LEVELS))
const ConsentSchema = z.enum(codesOf(CONSENTS))
const HousingOrientationSchema = z.enum(codesOf(HOUSING_ORIENTATIONS))
const ScheduleAssessmentSchema = z.enum(codesOf(SCHEDULE_ASSESSMENTS))
const ContestedTreatmentSchema = z.enum(codesOf(CONTESTED_TREATMENTS))
const ContestMotiveSchema = z.enum(CONTEST_MOTIVES)
const EvictionRiskSchema = z.enum(EVICTION_RISKS)

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const AddressSchema = z
  .object({
    adresse: nullableText,
    code_postal: nullableText,
    commune: nullableText
  })
  .strict()

const GuarantorSchema = z
  .object({
    prenom_et_nom: nullableText,
    coordonnees: nullableText
  })
  .strict()

const DebtWithdrawalSchema = z
  .object({
    montant_en_euros: nullableEuros,
    en_cours_de_regularisation: z.boolean()
  })
  .strict()

const SocialWorkerSchema = z
  .object({
    prenom_et_nom: nullableText,
    organisme: nullableText,
    coordonnees: nullableText,
    date_premiere_rencontre: nullableCivilDate
  })
  .strict()

const AdultSchema = z
  .object({
    id_personne: strictTrimmed,
    prenom: nullableText,
    nom: nullableText,
    date_naissance: nullableCivilDate,
    type_emploi: nullableText,
    employeur: nullableText,
    allocataire_caf: nullableText,
    adresse_correspondance: AddressSchema.nullable(),
    statut_bail: LeaseStatusSchema,
    mode_residence: ResidenceModeSchema.nullable(),
    date_reception_preavis: nullableCivilDate,
    date_effet_conge: nullableCivilDate,
    date_fin_solidarite: nullableCivilDate
  })
  .strict()

const ChildSchema = z
  .object({
    id_personne: strictTrimmed,
    prenom: nullableText,
    nom: nullableText,
    date_naissance: nullableCivilDate,
    a_charge: YesNoSchema,
    mode_residence: ResidenceModeSchema.nullable()
  })
  .strict()

const MonthlyLineSchema = z
  .object({
    type: nullableText,
    id_personne: nullableText,
    montant_en_euros: nullableEuros,
    date_debut: nullableCivilDate,
    date_fin: nullableCivilDate,
    niveau_preuve: ProofLevelSchema.nullable(),
    date_niveau_preuve: nullableCivilDate
  })
  .strict()

const OneOffLineSchema = z
  .object({
    type: nullableText,
    id_personne: nullableText,
    montant_en_euros: nullableEuros,
    mois_imputation: nullableMonth,
    niveau_preuve: ProofLevelSchema.nullable(),
    date_niveau_preuve: nullableCivilDate
  })
  .strict()

const InstallmentSchema = z
  .object({
    date_echeance: nullableCivilDate,
    montant_en_euros: nullableEuros,
    ressources_totales_du_mois_en_euros: nullableEuros,
    charges_totales_du_mois_en_euros: nullableEuros,
    unites_de_consommation: nullableFigure,
    taux_effort_loyer_net: nullableFigure,
    reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: nullableEuros,
    taux_effort_global: nullableFigure,
    reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: nullableEuros
  })
  .strict()

const ScheduleSchema = z
  .object({
    traitement_montant_conteste: ContestedTreatmentSchema,
    inclure_ancienne_dette_locative: z.boolean(),
    montant_a_apurer_en_euros: nullableEuros,
    echeances: z.array(InstallmentSchema).max(MAX_SCHEDULE_MONTHS)
  })
  .strict()

const RepaymentChronologyActionSchema = z
  .object({
    realisee_le: civilDate,
    libelle_action: strictTrimmed,
    commentaire: nullableText.optional().default(null)
  })
  .strict()

const CommonDataSchema = z
  .object({
    identification: z
      .object({
        id_client: nullableText,
        id_bail: nullableText,
        id_lot: nullableText
      })
      .strict(),
    logement: AddressSchema,
    bail: z
      .object({
        debut_bail_le: nullableCivilDate,
        contentieux_anterieur: z.boolean(),
        situation_banque_de_france: BanqueDeFranceSchema,
        date_fin_moratoire: nullableCivilDate,
        retrait_dettes: DebtWithdrawalSchema.nullable(),
        garant: GuarantorSchema.nullable()
      })
      .strict(),
    foyer: z
      .object({
        adultes: z.array(AdultSchema),
        enfants: z.array(ChildSchema)
      })
      .strict(),
    compte_locataire: z
      .object({
        solde_compte_en_euros: nullableEuros,
        date_arrete_compte: nullableCivilDate,
        date_premier_loyer_impaye: nullableCivilDate,
        statut_contestation: ContestStatusSchema,
        montant_conteste_en_euros: nullableEuros,
        motifs_contestation: z.array(ContestMotiveSchema),
        motifs_impaye: z.array(strictTrimmed),
        ancienne_dette_hors_solde_en_euros: nullableEuros
      })
      .strict(),
    budget: z
      .object({
        ressources_mensuelles: z.array(MonthlyLineSchema),
        ressources_ponctuelles: z.array(OneOffLineSchema),
        charges_mensuelles: z.array(MonthlyLineSchema),
        charges_ponctuelles: z.array(OneOffLineSchema)
      })
      .strict(),
    travailleur_social: SocialWorkerSchema.nullable(),
    aides_mobilisables: z.array(strictTrimmed)
  })
  .strict()
  .superRefine((data, ctx) => {
    const ids = new Set<string>()
    for (const person of [...data.foyer.adultes, ...data.foyer.enfants]) {
      if (ids.has(person.id_personne)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Identifiant de personne en double.'
        })
      }
      ids.add(person.id_personne)
    }
    const allLines = [
      ...data.budget.ressources_mensuelles,
      ...data.budget.ressources_ponctuelles,
      ...data.budget.charges_mensuelles,
      ...data.budget.charges_ponctuelles
    ]
    for (const line of allLines) {
      if (line.id_personne != null && !ids.has(line.id_personne)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Personne inconnue dans le budget.'
        })
      }
    }
    const {
      statut_contestation: disputeStatus,
      montant_conteste_en_euros: disputedAmount,
      motifs_contestation: disputeReasons
    } = data.compte_locataire
    if (disputeStatus === 'non_conteste' && (disputedAmount !== 0 || disputeReasons.length > 0)) {
      ctx.addIssue({ code: 'custom', message: 'Contestation incohérente.' })
    }
    if (
      disputeStatus === 'conteste' &&
      (!(disputedAmount != null && disputedAmount > 0) || disputeReasons.length === 0)
    ) {
      ctx.addIssue({ code: 'custom', message: 'Contestation incohérente.' })
    }
    if (disputeStatus === 'inconnu' && (disputedAmount != null || disputeReasons.length > 0)) {
      ctx.addIssue({ code: 'custom', message: 'Contestation incohérente.' })
    }
    if (
      data.bail.situation_banque_de_france !== 'moratoire' &&
      data.bail.date_fin_moratoire != null
    ) {
      ctx.addIssue({ code: 'custom', message: 'Moratoire incohérent.' })
    }
  })
  .transform((data) => ({
    ...data,
    budget: {
      ...data.budget,
      charges_mensuelles: withNetRent(data.budget.charges_mensuelles)
    }
  }))

const SocialFinancialDiagnosisSchema = z
  .object({
    consentement_dsf: ConsentSchema,
    position_menage: nullableText,
    observations_bailleur: nullableText,
    vulnerabilites: z.array(strictTrimmed),
    risques_expulsion: z.array(EvictionRiskSchema),
    orientation_logement: HousingOrientationSchema,
    appreciation_echeancier: ScheduleAssessmentSchema,
    motif_non_soutenabilite: nullableText
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.appreciation_echeancier === 'non_soutenable' && data.motif_non_soutenabilite == null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Motif de non-soutenabilité manquant.'
      })
    }
    if (data.appreciation_echeancier !== 'non_soutenable' && data.motif_non_soutenabilite != null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Motif de non-soutenabilité inattendu.'
      })
    }
  })

export const RepaymentCaseFileSchema = z
  .object({
    donnees_communes: CommonDataSchema,
    diagnostic: SocialFinancialDiagnosisSchema,
    echeancier: ScheduleSchema.nullable(),
    chronologie: z.array(RepaymentChronologyActionSchema).default([])
  })
  .strict()

/** Portion 0-PII stockée dans `activites.details` (exposée telle quelle dans `smolVM` et `/timeline`). */
export const RepaymentCaseFilePublicDetailsSchema = z
  .object({
    bail: z
      .object({
        debut_bail_le: nullableCivilDate,
        contentieux_anterieur: z.boolean(),
        situation_banque_de_france: BanqueDeFranceSchema,
        date_fin_moratoire: nullableCivilDate,
        retrait_dettes: DebtWithdrawalSchema.nullable()
      })
      .strict(),
    compte_locataire: z
      .object({
        solde_compte_en_euros: nullableEuros,
        date_arrete_compte: nullableCivilDate,
        date_premier_loyer_impaye: nullableCivilDate,
        statut_contestation: ContestStatusSchema,
        montant_conteste_en_euros: nullableEuros,
        motifs_contestation: z.array(ContestMotiveSchema),
        motifs_impaye: z.array(strictTrimmed),
        ancienne_dette_hors_solde_en_euros: nullableEuros
      })
      .strict(),
    diagnostic: z
      .object({
        consentement_dsf: ConsentSchema,
        orientation_logement: HousingOrientationSchema,
        appreciation_echeancier: ScheduleAssessmentSchema,
        motif_non_soutenabilite: nullableText,
        vulnerabilites: z.array(strictTrimmed),
        risques_expulsion: z.array(EvictionRiskSchema),
        aides_mobilisables: z.array(strictTrimmed),
        position_menage: nullableText
      })
      .strict(),
    echeancier: z
      .object({
        traitement_montant_conteste: ContestedTreatmentSchema,
        inclure_ancienne_dette_locative: z.boolean(),
        montant_a_apurer_en_euros: nullableEuros,
        echeances: z
          .array(
            z
              .object({
                date_echeance: nullableCivilDate,
                montant_en_euros: nullableEuros
              })
              .strict()
          )
          .max(MAX_SCHEDULE_MONTHS)
      })
      .strict()
      .nullable(),
    chronologie: z.array(RepaymentChronologyActionSchema).optional()
  })
  .strict()

/** Portion nominative / PII stockée exclusivement dans `activites.technique.formulaire`. */
export const RepaymentCaseFileFormPiiSchema = z
  .object({
    identification: z
      .object({
        id_client: nullableText,
        id_bail: nullableText,
        id_lot: nullableText
      })
      .strict(),
    logement: AddressSchema,
    foyer: z
      .object({
        adultes: z.array(AdultSchema),
        enfants: z.array(ChildSchema)
      })
      .strict(),
    garant: GuarantorSchema.nullable(),
    budget: z
      .object({
        ressources_mensuelles: z.array(MonthlyLineSchema),
        ressources_ponctuelles: z.array(OneOffLineSchema),
        charges_mensuelles: z.array(MonthlyLineSchema),
        charges_ponctuelles: z.array(OneOffLineSchema)
      })
      .strict(),
    travailleur_social: SocialWorkerSchema.nullable()
  })
  .strict()

export type LeaseStatus = z.infer<typeof LeaseStatusSchema>
export type ResidenceMode = z.infer<typeof ResidenceModeSchema>
export type ScheduleAssessment = z.infer<typeof ScheduleAssessmentSchema>
export type Guarantor = z.infer<typeof GuarantorSchema>
export type DebtWithdrawal = z.infer<typeof DebtWithdrawalSchema>
export type SocialWorker = z.infer<typeof SocialWorkerSchema>
export type Adult = z.infer<typeof AdultSchema>
export type Child = z.infer<typeof ChildSchema>
export type MonthlyLine = z.infer<typeof MonthlyLineSchema>
export type OneOffLine = z.infer<typeof OneOffLineSchema>
export type Installment = z.infer<typeof InstallmentSchema>
export type Schedule = z.infer<typeof ScheduleSchema>
export type CommonData = z.infer<typeof CommonDataSchema>
export type SocialFinancialDiagnosis = z.infer<typeof SocialFinancialDiagnosisSchema>
export type RepaymentChronologyAction = z.infer<typeof RepaymentChronologyActionSchema>
export type RepaymentCaseFile = z.infer<typeof RepaymentCaseFileSchema>
export type RepaymentCaseFilePublicDetails = z.infer<typeof RepaymentCaseFilePublicDetailsSchema>
export type RepaymentCaseFileFormPii = z.infer<typeof RepaymentCaseFileFormPiiSchema>

export type ReadResult<T> = { ok: true; value: T } | { ok: false; error: string }

function parseResult<T>(parsed: z.ZodSafeParseResult<T>): ReadResult<T> {
  if (parsed.success) return { ok: true, value: parsed.data }
  return {
    ok: false,
    error: parsed.error.issues[0]?.message ?? 'Dossier illisible.'
  }
}

export function readCommonData(value: unknown): ReadResult<CommonData> {
  return parseResult(CommonDataSchema.safeParse(value))
}

export function readSocialFinancialDiagnosis(value: unknown): ReadResult<SocialFinancialDiagnosis> {
  return parseResult(SocialFinancialDiagnosisSchema.safeParse(value))
}

export function readRepaymentCaseFile(value: unknown): ReadResult<RepaymentCaseFile> {
  return parseResult(RepaymentCaseFileSchema.safeParse(value))
}

/** Sépare un dossier impayés validé entre colonnes métier 0-PII (`details`, `contenu`) et PII (`technique.formulaire`). */
export function splitRepaymentCaseFile(caseFile: RepaymentCaseFile): {
  details: RepaymentCaseFilePublicDetails
  contenu: string | null
  formulaire: RepaymentCaseFileFormPii
} {
  const { donnees_communes: common, diagnostic, echeancier, chronologie } = caseFile
  const details: RepaymentCaseFilePublicDetails = {
    bail: {
      debut_bail_le: common.bail.debut_bail_le,
      contentieux_anterieur: common.bail.contentieux_anterieur,
      situation_banque_de_france: common.bail.situation_banque_de_france,
      date_fin_moratoire: common.bail.date_fin_moratoire,
      retrait_dettes: common.bail.retrait_dettes
    },
    compte_locataire: common.compte_locataire,
    diagnostic: {
      consentement_dsf: diagnostic.consentement_dsf,
      orientation_logement: diagnostic.orientation_logement,
      appreciation_echeancier: diagnostic.appreciation_echeancier,
      motif_non_soutenabilite: diagnostic.motif_non_soutenabilite,
      vulnerabilites: diagnostic.vulnerabilites,
      risques_expulsion: diagnostic.risques_expulsion,
      aides_mobilisables: common.aides_mobilisables,
      position_menage: diagnostic.position_menage
    },
    echeancier: echeancier
      ? {
          traitement_montant_conteste: echeancier.traitement_montant_conteste,
          inclure_ancienne_dette_locative: echeancier.inclure_ancienne_dette_locative,
          montant_a_apurer_en_euros: echeancier.montant_a_apurer_en_euros,
          echeances: echeancier.echeances.map((row) => ({
            date_echeance: row.date_echeance,
            montant_en_euros: row.montant_en_euros
          }))
        }
      : null,
    ...(chronologie.length > 0 ? { chronologie } : {})
  }
  const formulaire: RepaymentCaseFileFormPii = {
    identification: common.identification,
    logement: common.logement,
    foyer: common.foyer,
    garant: common.bail.garant,
    budget: common.budget,
    travailleur_social: common.travailleur_social
  }
  return { details, contenu: diagnostic.observations_bailleur, formulaire }
}

/** Réassemble le dossier complet (pour l’écran Desktop et la génération Word/PDF) depuis `details` + `contenu` + `technique.formulaire`. */
export function assembleRepaymentCaseFile(
  details: RepaymentCaseFilePublicDetails,
  contenu: string | null,
  formulaire: RepaymentCaseFileFormPii
): RepaymentCaseFile {
  const assembled: RepaymentCaseFile = {
    donnees_communes: {
      identification: formulaire.identification,
      logement: formulaire.logement,
      bail: {
        ...details.bail,
        garant: formulaire.garant
      },
      foyer: formulaire.foyer,
      compte_locataire: details.compte_locataire,
      budget: formulaire.budget,
      travailleur_social: formulaire.travailleur_social,
      aides_mobilisables: details.diagnostic.aides_mobilisables
    },
    diagnostic: {
      consentement_dsf: details.diagnostic.consentement_dsf,
      position_menage: details.diagnostic.position_menage,
      observations_bailleur: contenu,
      vulnerabilites: details.diagnostic.vulnerabilites,
      risques_expulsion: details.diagnostic.risques_expulsion,
      orientation_logement: details.diagnostic.orientation_logement,
      appreciation_echeancier: details.diagnostic.appreciation_echeancier,
      motif_non_soutenabilite: details.diagnostic.motif_non_soutenabilite
    },
    echeancier: details.echeancier
      ? {
          traitement_montant_conteste: details.echeancier.traitement_montant_conteste,
          inclure_ancienne_dette_locative: details.echeancier.inclure_ancienne_dette_locative,
          montant_a_apurer_en_euros: details.echeancier.montant_a_apurer_en_euros,
          echeances: details.echeancier.echeances.map((row) =>
            blankInstallment(row.date_echeance, row.montant_en_euros)
          )
        }
      : null,
    chronologie: details.chronologie ?? []
  }
  return refreshCaseFile(assembled)
}

// ---------------------------------------------------------------------------
// Helpers métier & calculs d’échéancier
// ---------------------------------------------------------------------------

export function isLeaseHolder(status: LeaseStatus | null): boolean {
  return status === 'titulaire_actuel'
}

export function isResident(mode: ResidenceMode | null): boolean {
  return mode === 'permanente' || mode === 'alternee'
}

function blankAddress() {
  return { adresse: null, code_postal: null, commune: null }
}

function withNetRent(lines: MonthlyLine[]): MonthlyLine[] {
  const index = lines.findIndex((line) => line.type === HOUSING_COST)
  if (index === 0) return lines
  const housing = lines[index] ?? { ...blankMonthlyLine(), type: HOUSING_COST }
  return [housing, ...lines.filter((_, lineIndex) => lineIndex !== index)]
}

export function blankMonthlyLine(): MonthlyLine {
  return {
    type: null,
    id_personne: null,
    montant_en_euros: null,
    date_debut: null,
    date_fin: null,
    niveau_preuve: null,
    date_niveau_preuve: null
  }
}

export function blankOneOffLine(): OneOffLine {
  return {
    type: null,
    id_personne: null,
    montant_en_euros: null,
    mois_imputation: null,
    niveau_preuve: null,
    date_niveau_preuve: null
  }
}

export function blankInstallment(
  date: string | null = null,
  amount: number | null = null
): Installment {
  return {
    date_echeance: date,
    montant_en_euros: amount,
    ressources_totales_du_mois_en_euros: null,
    charges_totales_du_mois_en_euros: null,
    unites_de_consommation: null,
    taux_effort_loyer_net: null,
    reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: null,
    taux_effort_global: null,
    reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: null
  }
}

export function blankSchedule(): Schedule {
  return {
    traitement_montant_conteste: 'non_concerne',
    inclure_ancienne_dette_locative: false,
    montant_a_apurer_en_euros: null,
    echeances: []
  }
}

export function blankAdult(id = 'personne_1'): Adult {
  return {
    id_personne: id,
    prenom: null,
    nom: null,
    date_naissance: null,
    type_emploi: null,
    employeur: null,
    allocataire_caf: null,
    adresse_correspondance: null,
    statut_bail: 'inconnu',
    mode_residence: null,
    date_reception_preavis: null,
    date_effet_conge: null,
    date_fin_solidarite: null
  }
}

export function blankChild(id: string): Child {
  return {
    id_personne: id,
    prenom: null,
    nom: null,
    date_naissance: null,
    a_charge: 'inconnu',
    mode_residence: null
  }
}

export function emptyRepaymentCaseFile(): RepaymentCaseFile {
  const housing = blankMonthlyLine()
  housing.type = HOUSING_COST
  return {
    donnees_communes: {
      identification: { id_client: null, id_bail: null, id_lot: null },
      logement: blankAddress(),
      bail: {
        debut_bail_le: null,
        contentieux_anterieur: false,
        situation_banque_de_france: 'aucune',
        date_fin_moratoire: null,
        retrait_dettes: null,
        garant: null
      },
      foyer: { adultes: [blankAdult()], enfants: [] },
      compte_locataire: {
        solde_compte_en_euros: null,
        date_arrete_compte: null,
        date_premier_loyer_impaye: null,
        statut_contestation: 'inconnu',
        montant_conteste_en_euros: null,
        motifs_contestation: [],
        motifs_impaye: [],
        ancienne_dette_hors_solde_en_euros: null
      },
      budget: {
        ressources_mensuelles: [blankMonthlyLine()],
        ressources_ponctuelles: [blankOneOffLine()],
        charges_mensuelles: [housing],
        charges_ponctuelles: [blankOneOffLine()]
      },
      travailleur_social: null,
      aides_mobilisables: []
    },
    diagnostic: {
      consentement_dsf: 'non_renseigne',
      position_menage: null,
      observations_bailleur: null,
      vulnerabilites: [],
      risques_expulsion: [],
      orientation_logement: 'a_evaluer',
      appreciation_echeancier: 'non_evalue',
      motif_non_soutenabilite: null
    },
    echeancier: null,
    chronologie: []
  }
}

export function nextPersonId(foyer: CommonData['foyer']): string {
  const used = new Set([...foyer.adultes, ...foyer.enfants].map((person) => person.id_personne))
  let index = 1
  while (used.has(`personne_${index}`)) index += 1
  return `personne_${index}`
}

export function showsCorrespondenceAddress(mode: ResidenceMode | null): boolean {
  return mode === 'occasionnelle' || mode === 'non_occupante'
}

export function amountToSettle(
  common: CommonData,
  schedule: Pick<Schedule, 'traitement_montant_conteste' | 'inclure_ancienne_dette_locative'>
): number | null {
  if (schedule.traitement_montant_conteste === 'a_decider') return null
  const balance = common.compte_locataire.solde_compte_en_euros
  if (balance == null) return null
  let cents = Math.max(centsOf(balance), 0)
  if (schedule.traitement_montant_conteste === 'exclu') {
    const contested = common.compte_locataire.montant_conteste_en_euros
    if (common.compte_locataire.statut_contestation === 'inconnu' || contested == null) return null
    cents -= centsOf(contested)
  }
  if (schedule.inclure_ancienne_dette_locative) {
    const previous = common.compte_locataire.ancienne_dette_hors_solde_en_euros
    if (previous == null) return null
    cents += centsOf(previous)
  }
  return Math.max(cents, 0) / 100
}

function centsOf(value: number): number {
  return Math.round(value * 100)
}

type MetricFields = Pick<
  Installment,
  | 'ressources_totales_du_mois_en_euros'
  | 'charges_totales_du_mois_en_euros'
  | 'unites_de_consommation'
  | 'taux_effort_loyer_net'
  | 'reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros'
  | 'taux_effort_global'
  | 'reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros'
>

const EMPTY_METRICS: MetricFields = {
  ressources_totales_du_mois_en_euros: null,
  charges_totales_du_mois_en_euros: null,
  unites_de_consommation: null,
  taux_effort_loyer_net: null,
  reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: null,
  taux_effort_global: null,
  reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: null
}

export function installmentMetrics(
  common: CommonData,
  row: Pick<Installment, 'date_echeance' | 'montant_en_euros'>
): MetricFields {
  const on = row.date_echeance
  if (!on) return { ...EMPTY_METRICS }
  const resources = monthCents(
    common.budget.ressources_mensuelles,
    common.budget.ressources_ponctuelles,
    on,
    'zero'
  )
  const charges = monthCents(
    common.budget.charges_mensuelles,
    common.budget.charges_ponctuelles,
    on,
    'zero'
  )
  const housing = monthCents(
    common.budget.charges_mensuelles.filter((line) => line.type === HOUSING_COST),
    common.budget.charges_ponctuelles.filter((line) => line.type === HOUSING_COST),
    on,
    'null'
  )
  const units = consumptionUnits(common, on)
  const payment = row.montant_en_euros == null ? null : centsOf(row.montant_en_euros)
  return {
    ressources_totales_du_mois_en_euros: fromCents(resources),
    charges_totales_du_mois_en_euros: fromCents(charges),
    unites_de_consommation: units,
    taux_effort_loyer_net: ratio(housing, payment, resources),
    reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: remainder(
      resources,
      housing,
      payment,
      units
    ),
    taux_effort_global: ratio(charges, payment, resources),
    reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: remainder(
      resources,
      charges,
      payment,
      units
    )
  }
}

function fromCents(cents: number | null): number | null {
  return cents == null ? null : cents / 100
}

function ratio(
  base: number | null,
  payment: number | null,
  resources: number | null
): number | null {
  if (base == null || payment == null || resources == null || resources === 0) return null
  return Math.round(((base + payment) / resources) * 1e6) / 1e6
}

function remainder(
  resources: number | null,
  cost: number | null,
  payment: number | null,
  units: number | null
): number | null {
  if (resources == null || cost == null || payment == null || units == null || units === 0)
    return null
  return Math.round(((resources - cost - payment) / (100 * units * 30)) * 100) / 100
}

function monthCents(
  monthly: readonly MonthlyLine[],
  oneOff: readonly OneOffLine[],
  on: string,
  absent: 'zero' | 'null'
): number | null {
  let total = 0
  let seen = false
  for (const line of monthly) {
    if (ghostMonthly(line) || !covers(line.date_debut, line.date_fin, on)) continue
    if (line.montant_en_euros == null) return null
    seen = true
    total += centsOf(line.montant_en_euros)
  }
  for (const line of oneOff) {
    if (ghostOneOff(line) || line.mois_imputation !== on.slice(0, 7)) continue
    if (line.montant_en_euros == null) return null
    seen = true
    total += centsOf(line.montant_en_euros)
  }
  if (!seen) return absent === 'zero' ? 0 : null
  return total
}

function ghostMonthly(line: MonthlyLine): boolean {
  return (
    line.type == null &&
    line.montant_en_euros == null &&
    line.date_debut == null &&
    line.date_fin == null &&
    line.niveau_preuve == null
  )
}

function ghostOneOff(line: OneOffLine): boolean {
  return (
    line.type == null &&
    line.montant_en_euros == null &&
    line.mois_imputation == null &&
    line.niveau_preuve == null
  )
}

function covers(start: string | null, end: string | null, on: string): boolean {
  if (start != null && start > on) return false
  if (end != null && end < on) return false
  return true
}

function consumptionUnits(common: CommonData, on: string): number | null {
  let total = 0
  let counted = 0
  let reference = false
  for (const person of common.foyer.adultes) {
    if (
      !isResident(person.mode_residence) ||
      (person.date_naissance != null && person.date_naissance > on)
    ) {
      continue
    }
    counted += 1
    if (!reference) {
      total += 1
      reference = true
      continue
    }
    const share = shareOf(person.date_naissance, on)
    if (share == null) return null
    total += share
  }
  for (const person of common.foyer.enfants) {
    if (
      !isResident(person.mode_residence) ||
      (person.date_naissance != null && person.date_naissance > on)
    ) {
      continue
    }
    counted += 1
    const share = shareOf(person.date_naissance, on)
    if (share == null) return null
    total += share
  }
  return counted === 0 ? 0 : Math.round(total * 10) / 10
}

function shareOf(birth: string | null, on: string): number | null {
  if (birth == null) return null
  return age(birth, on) >= 14 ? 0.5 : 0.3
}

function age(birth: string, on: string): number {
  let years = Number(on.slice(0, 4)) - Number(birth.slice(0, 4))
  const month = on.slice(5, 7)
  const day = on.slice(8, 10)
  if (month < birth.slice(5, 7) || (month === birth.slice(5, 7) && day < birth.slice(8, 10)))
    years -= 1
  return years
}

export function recalculateSchedule(common: CommonData, value: Schedule): Schedule {
  return {
    ...value,
    montant_a_apurer_en_euros: amountToSettle(common, value),
    echeances: value.echeances.map((row) => ({
      ...row,
      ...installmentMetrics(common, row)
    }))
  }
}

export function scheduleGap(value: Schedule): number | null {
  if (value.montant_a_apurer_en_euros == null) return null
  let cents = centsOf(value.montant_a_apurer_en_euros)
  for (const row of value.echeances) {
    if (row.montant_en_euros == null) return null
    cents -= centsOf(row.montant_en_euros)
  }
  return cents / 100
}

export function refreshCaseFile(caseFile: RepaymentCaseFile): RepaymentCaseFile {
  return {
    ...caseFile,
    echeancier:
      caseFile.echeancier == null
        ? null
        : recalculateSchedule(caseFile.donnees_communes, caseFile.echeancier)
  }
}
