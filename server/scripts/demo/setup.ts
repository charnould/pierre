import { join } from 'node:path'

import { DEFAULT_INTERNAL_CAPABILITIES, DEFAULT_PUBLIC_CAPABILITIES } from '../../../shared/access'
import { DEFAULT_INSURANCE_CONFIG, DEFAULT_INSURANCE_MESSAGES } from '../../../shared/insurance'
import { SERVER_ROOT } from '../../utils/paths'
import { writeSetup } from '../../utils/setup-store'

const REPO_ROOT = join(SERVER_ROOT, '..')
const TEMPLATES_DIR = join(REPO_ROOT, 'docs/public/core-intelligence-hlm/templates')
const PARAMETRAGES_DIR = join(REPO_ROOT, 'docs/public/core-intelligence-hlm/parametrages')

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}
function jsonBytes(value: unknown): Uint8Array {
  return utf8(JSON.stringify(value, null, 2))
}

const EMAIL_HTML = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin:0;padding:24px;background-color:#f6f5f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:8px;padding:32px;">
      <div style="margin-bottom:24px;">
        <img src="{{ logo_inline_cid }}" alt="Pierre Habitat" height="36" style="display:block;" />
      </div>
      <div style="font-size:15px;line-height:1.6;color:#292524;">
        {{ message }}
      </div>
      <hr style="border:none;border-top:1px solid #e7e5e4;margin:28px 0 16px;" />
      <p style="margin:0;font-size:12px;line-height:1.5;color:#78716c;">
        Pierre Habitat — Office Public de l’Habitat<br />
        14 rue de la Liberté, 21000 Dijon · contact@pierre-habitat.fr
      </p>
    </div>
  </body>
</html>
`

const TICKETS_CONFIG = {
  buckets: [{ id: 'non_traitees', label: 'Réclamations' }],
  actions: {
    dossier: [
      'Analyser la réclamation',
      'Contacter le locataire',
      'Mandater un prestataire',
      'Planifier une visite technique',
      'Relancer le prestataire',
      'Vérifier la levée de réserve',
      'Clôturer la réclamation'
    ],
    lot: []
  },
  tags: [
    'Urgent',
    'Sécurité des personnes',
    'Personne vulnérable',
    'Insalubrité',
    'Accessibilité / PMR',
    'Réclamation collective',
    'Récidive',
    'Médiation',
    'Attente prestataire',
    'Attente locataire'
  ],
  email_from: 'reclamations@pierre-habitat.fr'
}

const REPAYMENT_CONFIG = {
  phases: [
    'Non traités',
    'Recouvrement amiable',
    'Plan amiable / EV en cours',
    'Précontentieux',
    'Commandement de payer',
    'Plan suite CDP',
    'Contentieux',
    'Post-jugement',
    'Surendettement en instruction',
    'Plan / mesures BDF en cours',
    'Clos / soldé',
    'Clients partis'
  ],
  actions: {
    dossier: [
      'Analyser le dossier',
      'Joindre le locataire',
      'Visiter à domicile',
      'Demander des pièces',
      'Analyser un rejet de prélèvement',
      'Proposer un plan',
      'Relancer une échéance de plan',
      'Contacter la CAF',
      'Contacter un travailleur social',
      'Transmettre un dossier FSL',
      'Saisir la CCAPEX',
      'Demander un commandement de payer',
      'Transférer le dossier au contentieux',
      'Clôturer le dossier'
    ],
    lot: [
      'Envoyer un RCS de relance',
      'Envoyer un SMS de relance',
      'Envoyer un e-mail de relance',
      'Envoyer un courrier',
      'Envoyer l’e-mail de pré-relance R0',
      'Envoyer le courrier R1',
      'Envoyer la mise en demeure R2'
    ]
  },
  tags: ['Décès', '+65 ans', 'Redémarrage APL', 'FSL en cours', 'Ménage fragile'],
  senderEmail: 'recouvrement@pierre-habitat.fr',
  schedule: {
    defaultInstallments: 6,
    allowedDays: [1, 5, 9],
    maxEffortPercent: 35,
    minDailyRemainderEuros: 15,
    confirmAfterInstallments: {
      '12': 'Un échéancier de plus de 12 mensualités doit être confirmé.',
      '24': 'Un plan d’apurement de plus de 24 mensualités est réservé à des cas spéciaux documentés au sein de Pierre Habitat.'
    }
  }
}

const REPAYMENT_MESSAGES: string[] = [
  JSON.stringify({
    group: 'RCS/SMS au locataire',
    action: 'Envoyer un RCS de relance',
    label: 'Relance impayé amiable',
    body: 'Bonjour,\n\nVotre compte locataire Pierre Habitat présente un solde débiteur. Merci de régulariser dès que possible ou de convenir avec nous d’un plan d’apurement adapté à votre situation.',
    sms_fallback:
      'Pierre Habitat : votre compte locataire présente un impayé. Contactez-nous pour régulariser ou mettre en place un plan d’apurement.',
    choices: [
      { type: 'reply', label: 'Je régularise' },
      { type: 'reply', label: 'Je demande un plan' },
      { type: 'reply', label: 'J’ai déjà payé' }
    ]
  }),
  JSON.stringify({
    group: 'RCS/SMS au locataire',
    action: 'Envoyer un SMS de relance',
    label: 'Rappel échéance plan',
    body: 'Bonjour,\n\nRappel : votre prochaine mensualité de plan d’apurement Pierre Habitat arrive à échéance dans 3 jours. En cas de difficulté, contactez votre gestionnaire.',
    sms_fallback:
      'Pierre Habitat : rappel de votre échéance de plan d’apurement dans 3 jours. En cas de difficulté, appelez votre agence.',
    choices: [
      { type: 'reply', label: 'C’est noté' },
      { type: 'reply', label: 'Être rappelé' }
    ]
  }),
  `---
group: Courriel au locataire
action: Envoyer un e-mail de relance
to: locataire
label: Information dette locative
subject: Votre compte locataire Pierre Habitat — bail {{id_bail}}
---

Bonjour,

Nous constatons un solde impayé sur votre bail {{id_bail}}.

Nous vous invitons à régulariser cette situation ou à contacter votre agence Pierre Habitat afin d’étudier ensemble un échéancier adapté.

Bien cordialement,
Le service recouvrement — Pierre Habitat`,
  `---
group: Courriel partenaires
action: Contacter la CAF
to: caf
email: caf-partenaires@pierre-habitat.fr
label: Rétablissement APL
subject: Bail {{id_bail}} — Demande de rétablissement des droits APL
---

Madame, Monsieur,

Dans le cadre du suivi du bail {{id_bail}} (client {{id_client}}), un plan d’apurement amiable a été convenu avec le ménage.

Nous vous remercions de bien vouloir réexaminer le rétablissement du versement en tiers payant.

Cordialement,
Le service recouvrement — Pierre Habitat`
]

const RELOCATION_CONFIG = {
  dateSources: {},
  actions: {
    dossier: [
      'Planifier la visite-conseil',
      'Planifier l’état des lieux de sortie',
      'Relancer le prestataire travaux',
      'Relancer le réservataire',
      'Contacter un candidat',
      'Planifier une visite',
      'Inscrire en CALEOL',
      'Planifier la signature du bail',
      'Planifier l’état des lieux d’entrée'
    ],
    lot: []
  },
  tags: ['Prioritaire', 'Sinistre', 'Attente diagnostic', 'Litige sortant', 'Logement encombré'],
  buckets: [],
  senderEmail: 'relocation@pierre-habitat.fr'
}

const RELOCATION_MESSAGES: string[] = [
  JSON.stringify({
    group: 'RCS/SMS relocation',
    action: 'Contacter un candidat',
    to: 'candidat',
    label: 'Proposition de visite logement',
    body: 'Bonjour,\n\nPierre Habitat vous propose la visite d’un logement correspondant à votre demande. Souhaitez-vous confirmer un créneau cette semaine ?',
    sms_fallback:
      'Pierre Habitat : un logement correspond à votre demande. Contactez votre agence pour fixer la visite.',
    choices: [
      { type: 'reply', label: 'Oui, je confirme' },
      { type: 'reply', label: 'Autre créneau' }
    ]
  }),
  `---
group: Courriels relocation
action: Planifier l’état des lieux de sortie
to: sortant
label: Confirmation date EDL sortie
subject: Votre état des lieux de sortie — Pierre Habitat
---

Bonjour,

Suite à votre congé, nous vous confirmons le rendez-vous pour la visite-conseil et la préparation de votre état des lieux de sortie.

Merci de prévoir l’ensemble des clés, badges et justificatifs d’entretien.

Cordialement,
L’équipe relocation — Pierre Habitat`
]

const ABOUT_AGENTS_MD = `# Instructions Synthèses — Pierre Habitat

Tu rédiges des synthèses opérationnelles claires et factuelles pour les équipes de **Pierre Habitat** (Office Public de l’Habitat en Côte-d’Or).

- Clés d’identification : \`id_bail\`, \`id_client\`, \`id_lot\` ou \`id_batiment\`.
- Commence par un résumé de 3 lignes maximum : situation actuelle, points de vigilance, prochaine action recommandée.
- Distingue clairement les faits ERP (patrimoine, bail, solde compte 411, réclamations, travaux) et les échanges d’équipe enregistrés dans la table \`activites\`.
`

const REPORT_AGENTS_MD = `# Instructions Rapports & Automatisations — Pierre Habitat

Rédige des rapports synthétiques directement exploitables en réunion d’agence :
- Chiffres clés en tête de rapport (volumes, montants, évolutions).
- Liste priorisée des dossiers nécessitant un arbitrage humain.
- Ton professionnel, concis, sans jargon technique SQL.
`

const TICKETS_AGENTS_MD = `# Instructions Réclamations — Pierre Habitat

Tu aides les gestionnaires relation client de **Pierre Habitat** à préparer des réponses empathiques, précises et conformes aux engagements de service :
- Rappelle toujours le numéro de réclamation et, lorsqu’un bon de travaux existe, son état d’avancement.
- Signale les situations de sécurité des personnes, d’insalubrité ou de ménage vulnérable pour traitement prioritaire.
- Ne t’engage jamais sur un dédommagement financier sans validation de la direction d’agence.
`

const REPAYMENT_AGENTS_MD = `# Instructions Impayés — Pierre Habitat

Tu assistes l’équipe recouvrement et les conseillères ESF de **Pierre Habitat** :
- Privilégie systématiquement le maintien dans les lieux, la reprise du dialogue et l’orientation sociale (FSL, CAF, CCAPEX) avant le contentieux.
- Vérifie le taux d’effort (< 35 %) et le reste à vivre quotidien (>= 15 €/jour) avant de recommander un échéancier.
- Mentionne les impayés de charges, rejets SEPA et suspensions d’APL lorsqu’ils expliquent la dette.
`

const RELOCATION_AGENTS_MD = `# Instructions Relocation — Pierre Habitat

Tu accompagnes les chargés de relocation de **Pierre Habitat** pour réduire la vacance commerciale et technique :
- Surveille les conflits entre fin théorique des travaux et date d’entrée prévue du prochain locataire.
- Alerte sur les logements vacants depuis plus de 30 jours sans candidature active ou sans séance CALEOL programmée.
- Vérifie la complétude des diagnostics obligatoires (PLB < 1949, AMI < 1997, DPE).
`

const INSURANCE_AGENTS_MD = `# Instructions Assurances MRH — Pierre Habitat

Tu accompagnes le suivi annuel des attestations d’assurance habitation (art. 7 g loi du 6 juillet 1989) :
- Vérifie que le document couvre bien les risques locatifs habitation (exclure les avis d’échéance non acquittés et les attestations professionnelles).
- En cas de doute sur l’authenticité d’un PDF ou d’écart de titulaire, escalade en arbitrage gestionnaire.
`

const DEFAULT_CHATBOT_CONFIG = {
  id: 'default',
  display: 'PIERRE',
  capabilities: [...DEFAULT_PUBLIC_CAPABILITIES],
  trace: 'none',
  attachments: false,
  greetings: [
    'Bonjour !',
    'Bienvenue chez Pierre Habitat.',
    'Bonjour, je suis PIERRE.',
    'Comment puis-je vous aider ?'
  ],
  examples: [
    'Comment déposer mon préavis de congé ?',
    'Comment transmettre mon attestation d’assurance habitation ?',
    'Qu’est-ce que l’enquête SLS et suis-je concerné ?',
    'Comment demander un plan d’apurement en cas de difficulté ?'
  ],
  disclaimer:
    'Une IA peut se tromper. Vérifiez les informations importantes auprès de votre agence.'
}

const DEFAULT_CHATBOT_AGENTS_MD = `# Agent public — Pierre Habitat

Tu réponds aux locataires et demandeurs de logement de **Pierre Habitat** avec bienveillance, clarté et exactitude réglementaire (logement social français).
Oriente vers l’agence compétente pour toute demande personnelle nécessitant l’accès au dossier locataire.
`

const INTERNAL_CHATBOT_CONFIG = {
  id: 'cadre-astreinte',
  display: 'Cadre d’astreinte',
  capabilities: [...DEFAULT_INTERNAL_CAPABILITIES],
  trace: 'collapsed',
  attachments: true,
  greetings: ['Bonjour !', 'Astreinte Pierre Habitat — prêt à vous aider.'],
  examples: [
    'Fuite d’eau importante en colonne montante : quelle procédure ?',
    'Un ascenseur est bloqué avec un locataire à l’intérieur : qui appeler ?',
    'Panne de chauffage collectif sur une résidence : quels réflexes ?'
  ],
  disclaimer: 'Vérifiez les numéros d’urgence et procédures critiques avant intervention.'
}

const INTERNAL_CHATBOT_AGENTS_MD = `# Cadre d’astreinte — Pierre Habitat

Tu aides les cadres d’astreinte de **Pierre Habitat** en dehors des heures ouvrées :
- Donne d’abord les réflexes de mise en sécurité immédiate.
- Structure la réponse en étapes courtes : Sécuriser -> Prévenir -> Mandater -> Tracer dans PIERRE.
`

export async function seedDemoSetup(): Promise<void> {
  const [logoBytes, planDocx, protocoleDocx, diagnosticDocx, courrierDocx] = await Promise.all([
    Bun.file(join(PARAMETRAGES_DIR, 'logo.png')).bytes(),
    Bun.file(join(TEMPLATES_DIR, "Impayés - docx - Plan d'apurement.docx")).bytes(),
    Bun.file(join(TEMPLATES_DIR, 'Impayés - docx - Protocole de cohésion sociale.docx')).bytes(),
    Bun.file(join(TEMPLATES_DIR, 'Impayés - docx - Diagnostic social et financier.docx')).bytes(),
    Bun.file(join(TEMPLATES_DIR, 'Global - docx - Courrier postal type.docx')).bytes()
  ])

  await writeSetup('global', jsonBytes({ name: 'PIERRE', timezone: 'Europe/Paris' }))
  await writeSetup('email/html', utf8(EMAIL_HTML))
  await writeSetup('email/logo.png', logoBytes)

  await writeSetup('about/AGENTS.md', utf8(ABOUT_AGENTS_MD))
  await writeSetup('report/AGENTS.md', utf8(REPORT_AGENTS_MD))

  await writeSetup('tickets', jsonBytes(TICKETS_CONFIG))
  await writeSetup('tickets/AGENTS.md', utf8(TICKETS_AGENTS_MD))
  await writeSetup('tickets/letter.docx', courrierDocx)

  await writeSetup('repayment', jsonBytes(REPAYMENT_CONFIG))
  await writeSetup('repayment/AGENTS.md', utf8(REPAYMENT_AGENTS_MD))
  await writeSetup('repayment/plan.docx', planDocx)
  await writeSetup('repayment/protocole.docx', protocoleDocx)
  await writeSetup('repayment/diagnostic.docx', diagnosticDocx)
  await writeSetup('repayment/courrier.docx', courrierDocx)
  await writeSetup('repayment/messages', jsonBytes(REPAYMENT_MESSAGES))

  await writeSetup('relocation', jsonBytes(RELOCATION_CONFIG))
  await writeSetup('relocation/AGENTS.md', utf8(RELOCATION_AGENTS_MD))
  await writeSetup('relocation/messages', jsonBytes(RELOCATION_MESSAGES))

  await writeSetup('insurance', jsonBytes(DEFAULT_INSURANCE_CONFIG))
  await writeSetup('insurance/AGENTS.md', utf8(INSURANCE_AGENTS_MD))
  await writeSetup('insurance/messages', jsonBytes(DEFAULT_INSURANCE_MESSAGES))
  await writeSetup('insurance/letters/courrier_1.docx', courrierDocx)
  await writeSetup('insurance/letters/lrar_1.docx', courrierDocx)

  await writeSetup('chatbots/default', jsonBytes(DEFAULT_CHATBOT_CONFIG))
  await writeSetup('chatbots/default/AGENTS.md', utf8(DEFAULT_CHATBOT_AGENTS_MD))
  if (Bun.which('magick') || Bun.which('convert')) {
    const iconSvg = await Bun.file(
      join(PARAMETRAGES_DIR, 'Agents conversationnels/Agent public.svg')
    ).bytes()
    await writeSetup('chatbots/icons/icon.svg', iconSvg)
  }

  await writeSetup('chatbots/cadre-astreinte', jsonBytes(INTERNAL_CHATBOT_CONFIG))
  await writeSetup('chatbots/cadre-astreinte/AGENTS.md', utf8(INTERNAL_CHATBOT_AGENTS_MD))
}
