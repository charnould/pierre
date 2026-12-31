import type { Database } from 'bun:sqlite'
import { join } from 'node:path'

import {
  type ActivityModule,
  actorToken,
  type CommunicationChannel,
  type TeamInteractions
} from '../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../shared/agent-identity'
import { firstListLine } from '../../../shared/core-data'
import type {
  InsuranceAttestationDetails,
  InsuranceAttestationTechnique
} from '../../../shared/insurance'
import { BUSINESS_MODULE_IDS, type BusinessModuleId } from '../../../shared/modules'
import {
  blankInstallment,
  emptyRepaymentCaseFile,
  splitRepaymentCaseFile
} from '../../../shared/repayment-case-file'
import { insertActiviteRow, resolveActivityFacets } from '../../utils/activities/rows'
import { createAutomation } from '../../utils/automations/store'
import { patchMePreferences } from '../../utils/avatar-preferences'
import { createBulkOperation } from '../../utils/bulk/store'
import { openDatastore } from '../../utils/datastore-db'
import { storeDocumentWithDb } from '../../utils/documents'
import { createUser, createUserProfile, saveUserAsAdministrator } from '../../utils/handle-user'
import { createIntake, publishIntake } from '../../utils/intakes/store'
import { listRelocationRotations } from '../../utils/relocation/query'
import { setUserAvatar } from '../../utils/user-avatars'

const DEMO_ASSETS_DIR = join(import.meta.dir, 'assets')
const AVATARS_DIR = join(DEMO_ASSETS_DIR, 'avatars')
const INSURANCE_PDFS_DIR = join(DEMO_ASSETS_DIR, 'insurance')

const DEMO_PASSWORD = 'demo-pierre-2026'

const INSURANCE_PDF_IDS = [
  'attestation-axa-decennale-pro',
  'attestation-maif-mrh-ecart-nom',
  'attestation-macif-mrh-falsifiee',
  'avis-echeance-matmut-mrh',
  'attestation-allianz-mrh-valide'
] as const

type ProfileSpec = {
  key: 'recouvrement' | 'relocation' | 'relation_client' | 'direction'
  name: string
  moduleIds: BusinessModuleId[]
}

const DEMO_PROFILES: readonly ProfileSpec[] = [
  {
    key: 'recouvrement',
    name: 'Recouvrement & ESF',
    moduleIds: ['repayment', 'about', 'bulk', 'tickets']
  },
  {
    key: 'relocation',
    name: 'Relocation & Patrimoine',
    moduleIds: ['relocation', 'tickets', 'attributions', 'about']
  },
  {
    key: 'relation_client',
    name: 'Relation client & Assurances',
    moduleIds: ['tickets', 'insurance', 'intake', 'about', 'bulk']
  },
  {
    key: 'direction',
    name: 'Direction d’agence',
    moduleIds: [...BUSINESS_MODULE_IDS]
  }
]

export const DEMO_COLLABORATORS = [
  {
    slug: 'claire-martin',
    email: 'claire.martin@demo.pierre-habitat.fr',
    displayName: 'Claire Martin',
    preferredName: 'Claire',
    profile: 'recouvrement' as const
  },
  {
    slug: 'karim-benali',
    email: 'karim.benali@demo.pierre-habitat.fr',
    displayName: 'Karim Benali',
    preferredName: 'Karim',
    profile: 'relocation' as const
  },
  {
    slug: 'sophie-delacroix',
    email: 'sophie.delacroix@demo.pierre-habitat.fr',
    displayName: 'Sophie Delacroix',
    preferredName: 'Sophie',
    profile: 'relation_client' as const
  },
  {
    slug: 'thomas-mercier',
    email: 'thomas.mercier@demo.pierre-habitat.fr',
    displayName: 'Thomas Mercier',
    preferredName: 'Thomas',
    profile: 'relocation' as const
  },
  {
    slug: 'amelie-laurent',
    email: 'amelie.laurent@demo.pierre-habitat.fr',
    displayName: 'Amélie Laurent',
    preferredName: 'Amélie',
    profile: 'recouvrement' as const
  },
  {
    slug: 'julien-roche',
    email: 'julien.roche@demo.pierre-habitat.fr',
    displayName: 'Julien Roche',
    preferredName: 'Julien',
    profile: 'relation_client' as const
  },
  {
    slug: 'helene-vasseur',
    email: 'helene.vasseur@demo.pierre-habitat.fr',
    displayName: 'Hélène Vasseur',
    preferredName: 'Hélène',
    profile: 'direction' as const
  },
  {
    slug: 'lucas-girard',
    email: 'lucas.girard@demo.pierre-habitat.fr',
    displayName: 'Lucas Girard',
    preferredName: 'Lucas',
    profile: 'relation_client' as const
  }
] as const

const CLAIRE = '@claire.martin'
const KARIM = '@karim.benali'
const SOPHIE = '@sophie.delacroix'
const THOMAS = '@thomas.mercier'
const AMELIE = '@amelie.laurent'
const JULIEN = '@julien.roche'
const HELENE = '@helene.vasseur'
const LUCAS = '@lucas.girard'

function addCivilDays(isoDate: string, days: number): string {
  const y = Number(isoDate.slice(0, 4))
  const m = Number(isoDate.slice(5, 7))
  const d = Number(isoDate.slice(8, 10))
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function isoAt(isoDate: string, hour: number, minute = 0): string {
  return `${isoDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`
}

function unreadMention(handle: string): TeamInteractions {
  return { [handle]: { role: 'mention', date_heure_lecture: null } }
}

function unreadAssignation(handle: string): TeamInteractions {
  return { [handle]: { role: 'assignation', date_heure_lecture: null } }
}

function readAssignation(handle: string, readAt: string): TeamInteractions {
  return { [handle]: { role: 'assignation', date_heure_lecture: readAt } }
}

function unreadBoost(reactor: string, emoji: string, reactedAt: string): TeamInteractions {
  return {
    [reactor]: {
      reaction: emoji,
      date_heure_reaction: reactedAt,
      date_heure_lecture_reaction: null
    }
  }
}

async function seedTeam(): Promise<{
  adminEmail: string
  adminHandle: string
}> {
  let adminEmail: string
  {
    using db = openDatastore({ readonly: true })
    const row = db
      .query<{ email: string }, []>(
        `SELECT email FROM users WHERE role = 'admin' ORDER BY rowid ASC LIMIT 1`
      )
      .get()
    if (!row) throw new Error('Aucun compte administrateur trouvé pour le seed démo.')
    adminEmail = row.email
  }

  await saveUserAsAdministrator(adminEmail, adminEmail, {
    moduleIds: [...BUSINESS_MODULE_IDS]
  })

  const profileIdByKey = new Map<ProfileSpec['key'], string>()
  for (const spec of DEMO_PROFILES) {
    const res = await createUserProfile({
      name: spec.name,
      moduleIds: spec.moduleIds
    })
    if (!res.ok) throw new Error(`Échec création profil ${spec.name} : ${res.code}`)
    profileIdByKey.set(spec.key, res.profile.id)
  }

  for (const member of DEMO_COLLABORATORS) {
    const created = await createUser({
      email: member.email,
      password: DEMO_PASSWORD,
      isAdministrator: false,
      moduleIds: [],
      profileId: profileIdByKey.get(member.profile)!
    })
    if (!created.ok)
      throw new Error(`Échec création collaborateur ${member.email} : ${created.code}`)

    const patched = patchMePreferences(member.email, {
      displayName: member.displayName,
      preferredName: member.preferredName
    })
    if ('error' in patched) {
      throw new Error(`Échec préférences ${member.email} : ${patched.error}`)
    }

    const avatarBytes = await Bun.file(join(AVATARS_DIR, `${member.slug}.webp`)).bytes()
    setUserAvatar(member.email, avatarBytes)
  }

  return { adminEmail, adminHandle: actorToken(adminEmail) }
}

// ---------------------------------------------------------------------------
// Assurances MRH (PDFs + 80 dossiers couvrant les 4 états + 2 pastilles bleues)
// ---------------------------------------------------------------------------

type SeedLeaseRow = {
  id_bail: string
  id_client: string | null
  id_lot_principal: string
  noms_titulaires: string | null
  emails_titulaires: string | null
  telephones_titulaires: string | null
  echeance_assurance_habitation_le: string | null
  adresse_voie: string | null
  nom_commune: string | null
}

function isContactable(emails: string | null, phones: string | null): boolean {
  return Boolean(firstListLine(emails)) || Boolean(phones && /\+33[67]/.test(phones))
}

function formatAddress(lease: SeedLeaseRow): string {
  return (
    [lease.adresse_voie, lease.nom_commune].filter(Boolean).join(', ') || lease.id_lot_principal
  )
}

function buildPendingInsuranceScenario(
  lease: SeedLeaseRow,
  index: number,
  today: string
): {
  pdfKey: (typeof INSURANCE_PDF_IDS)[number]
  details: InsuranceAttestationDetails
  technique: InsuranceAttestationTechnique
  inboundSubject: string
  inboundBody: string
} {
  const titulaire = firstListLine(lease.noms_titulaires) ?? 'Locataire'
  const adresse = formatAddress(lease)
  const echeance = lease.echeance_assurance_habitation_le ?? today
  const nextYearStart = addCivilDays(today, 1)
  const nextYearEnd = addCivilDays(today, 366)
  const variant = index % 4

  if (variant === 0) {
    return {
      pdfKey: 'attestation-macif-mrh-falsifiee',
      inboundSubject: 'Attestation MACIF 2027',
      inboundBody: 'Ci-joint mon attestation MACIF renouvelée.',
      details: {
        source: 'pepin',
        assureur: 'MACIF',
        couverture_debut_le: nextYearStart,
        couverture_fin_le: nextYearEnd,
        confiance: 0.42,
        controles: [
          {
            cle: 'authenticite',
            libelle: 'PDF réédité avec iLovePDF après émission',
            statut: 'fail'
          },
          {
            cle: 'periode_couverture',
            libelle: 'Police incohérente sur la ligne de dates',
            statut: 'warn'
          },
          {
            cle: 'nature_document',
            libelle: 'Attestation MRH MACIF',
            statut: 'pass'
          },
          {
            cle: 'risques_locatifs',
            libelle: 'Risques locatifs mentionnés',
            statut: 'pass'
          }
        ]
      },
      technique: {
        attendu: { titulaire, adresse, echeance },
        lu: {
          titulaire,
          adresse,
          assureur: 'MACIF',
          police: '7710294-MRH',
          periode: `${nextYearStart} → ${nextYearEnd}`
        },
        motif:
          'Suspicion de retouche sur les dates de validité (PDF modifié après émission). Merci de transmettre l’attestation originale téléchargée depuis votre espace assureur.',
        signaux: [
          'Métadonnée /Producer = iLovePDF détectée',
          'Écart typographique sur la période de validité — arbitrage humain requis'
        ]
      }
    }
  }

  if (variant === 1) {
    return {
      pdfKey: 'attestation-axa-decennale-pro',
      inboundSubject: 'Attestation assurance',
      inboundBody: 'Bonjour, veuillez trouver ci-joint mon attestation d’assurance.',
      details: {
        source: 'pepin',
        assureur: 'AXA France IARD',
        couverture_debut_le: '2024-01-11',
        couverture_fin_le: '2025-01-01',
        confiance: 0.94,
        controles: [
          {
            cle: 'nature_document',
            libelle: 'Attestation professionnelle décennale (hors MRH)',
            statut: 'fail'
          },
          {
            cle: 'risques_locatifs',
            libelle: 'Risques locatifs habitation non couverts',
            statut: 'fail'
          },
          {
            cle: 'titulaire',
            libelle: 'Titulaire différent (SAS V3C ENERGIES)',
            statut: 'fail'
          },
          {
            cle: 'adresse',
            libelle: 'Adresse du logement absente',
            statut: 'fail'
          },
          {
            cle: 'periode_couverture',
            libelle: 'Période expirée (01/01/2025)',
            statut: 'fail'
          }
        ]
      },
      technique: {
        attendu: { titulaire, adresse, echeance },
        lu: {
          titulaire: 'SAS V3C ENERGIES',
          adresse: '7 rue de l’Industrie, Dijon',
          assureur: 'AXA France IARD',
          police: '0000021169888204',
          periode: '11/01/2024 → 01/01/2025'
        },
        motif:
          'Le document transmis est une attestation décennale professionnelle expirée et ne couvre pas les risques locatifs du logement.',
        signaux: [
          'Document hors périmètre MRH (responsabilité décennale artisan)',
          'Période de validité expirée'
        ]
      }
    }
  }

  if (variant === 2) {
    const shortName = titulaire.split(' ')[0] ? `${titulaire.split(' ')[0]} C.` : titulaire
    return {
      pdfKey: 'attestation-maif-mrh-ecart-nom',
      inboundSubject: 'Re: Renouvellement attestation MRH',
      inboundBody: 'Bonjour, voici ma nouvelle attestation MAIF pour l’année à venir.',
      details: {
        source: 'pepin',
        assureur: 'MAIF',
        couverture_debut_le: nextYearStart,
        couverture_fin_le: nextYearEnd,
        confiance: 0.89,
        controles: [
          {
            cle: 'nature_document',
            libelle: 'Attestation MRH locataire conforme',
            statut: 'pass'
          },
          {
            cle: 'risques_locatifs',
            libelle: 'Risques locatifs couverts (art. 7 g)',
            statut: 'pass'
          },
          {
            cle: 'adresse',
            libelle: 'Adresse du logement conforme',
            statut: 'pass'
          },
          {
            cle: 'periode_couverture',
            libelle: 'Couverture annuelle 12 mois valide',
            statut: 'pass'
          },
          {
            cle: 'titulaire',
            libelle: 'Nom d’usage abrégé par rapport à l’ERP',
            statut: 'warn'
          }
        ]
      },
      technique: {
        attendu: { titulaire, adresse, echeance },
        lu: {
          titulaire: shortName,
          adresse,
          assureur: 'MAIF',
          police: '8841209B',
          periode: `${nextYearStart} → ${nextYearEnd}`
        },
        motif: null,
        signaux: ['Prénom abrégé sur l’attestation — validation rapide recommandée']
      }
    }
  }

  return {
    pdfKey: 'avis-echeance-matmut-mrh',
    inboundSubject: 'Assurance habitation Matmut',
    inboundBody: 'Bonjour, je vous transmets le courrier reçu de la Matmut.',
    details: {
      source: 'pepin',
      assureur: 'Matmut',
      couverture_debut_le: nextYearStart,
      couverture_fin_le: nextYearEnd,
      confiance: 0.78,
      controles: [
        {
          cle: 'nature_document',
          libelle: 'Avis d’échéance et non attestation acquittée',
          statut: 'warn'
        },
        {
          cle: 'periode_couverture',
          libelle: 'Échéance appelée non certifiée réglée',
          statut: 'warn'
        },
        { cle: 'titulaire', libelle: 'Titulaire concordant', statut: 'pass' },
        { cle: 'adresse', libelle: 'Adresse concordante', statut: 'pass' }
      ]
    },
    technique: {
      attendu: { titulaire, adresse, echeance },
      lu: {
        titulaire,
        adresse,
        assureur: 'Matmut',
        police: '9044019-21',
        periode: `${nextYearStart} → ${nextYearEnd}`
      },
      motif:
        'Le document transmis est un avis d’échéance (appel de cotisation) qui ne vaut pas attestation d’assurance habitation.',
      signaux: ['Mention « Ne vaut pas attestation d’assurance » détectée']
    }
  }
}

async function seedInsurance(
  db: Database,
  today: string,
  adminHandle: string,
  starBailId: string | null
): Promise<string[]> {
  const pdfBytesByKey = new Map<string, Uint8Array>()
  for (const pdfKey of INSURANCE_PDF_IDS) {
    pdfBytesByKey.set(pdfKey, await Bun.file(join(INSURANCE_PDFS_DIR, `${pdfKey}.pdf`)).bytes())
  }

  const leases = db
    .query<SeedLeaseRow, []>(
      `SELECT
         b.id_bail,
         b.id_client,
         b.id_lot_principal,
         b.noms_titulaires,
         b.emails_titulaires,
         b.telephones_titulaires,
         b.echeance_assurance_habitation_le,
         p.adresse_voie,
         c.nom_commune
       FROM baux b
       JOIN patrimoine p ON p.id_lot = b.id_lot_principal
       LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee
       WHERE p.id_bail_occupant = b.id_bail
         AND p.nature_du_lot = 'logement'
         AND b.liberation_physique_le IS NULL
       ORDER BY b.id_bail ASC`
    )
    .all()

  const cutoff = addCivilDays(today, 40)
  const contactable = leases.filter((lease) =>
    isContactable(lease.emails_titulaires, lease.telephones_titulaires)
  )
  const used = new Set<string>()

  const nearWindow = contactable.filter(
    (lease) =>
      lease.echeance_assurance_habitation_le != null &&
      lease.echeance_assurance_habitation_le <= cutoff &&
      lease.echeance_assurance_habitation_le >= addCivilDays(today, -15)
  )
  // Place star dossier first if eligible so its 360° timeline shines
  nearWindow.sort((a, b) =>
    a.id_bail === starBailId
      ? -1
      : b.id_bail === starBailId
        ? 1
        : a.id_bail.localeCompare(b.id_bail)
  )
  const pendingLeases = nearWindow.slice(0, 20)
  for (const lease of pendingLeases) used.add(lease.id_bail)

  const inProgressLeases = contactable
    .filter(
      (lease) =>
        !used.has(lease.id_bail) &&
        lease.echeance_assurance_habitation_le != null &&
        lease.echeance_assurance_habitation_le >= today &&
        lease.echeance_assurance_habitation_le <= cutoff
    )
    .slice(0, 20)
  for (const lease of inProgressLeases) used.add(lease.id_bail)

  const overdueLeases = contactable
    .filter(
      (lease) =>
        !used.has(lease.id_bail) &&
        (lease.echeance_assurance_habitation_le == null ||
          lease.echeance_assurance_habitation_le < today)
    )
    .slice(0, 20)
  for (const lease of overdueLeases) used.add(lease.id_bail)

  const renewedLeases = contactable
    .filter(
      (lease) =>
        !used.has(lease.id_bail) &&
        lease.echeance_assurance_habitation_le != null &&
        lease.echeance_assurance_habitation_le > cutoff
    )
    .slice(0, 20)

  function sendRelance(
    lease: SeedLeaseRow,
    step: {
      action: string
      channel: CommunicationChannel
      subject: string | null
      body: string
      date: string
      recipient: string | null
    }
  ) {
    insertActiviteRow(db, {
      module: 'assurances',
      type: 'message_sortant',
      id_dossier: lease.id_bail,
      facets: {
        id_bail: lease.id_bail,
        id_lot: lease.id_lot_principal,
        id_reclamation: null,
        id_client: lease.id_client
      },
      date_heure: step.date,
      auteur: DESKTOP_AGENT_ACTOR,
      canal: step.channel,
      statut: 'distribue',
      objet: step.subject,
      contenu: step.body,
      details: { destinataire: 'locataire', action: step.action },
      technique: step.recipient ? { coordonnee_destinataire: step.recipient } : undefined
    })
  }

  pendingLeases.forEach((lease, index) => {
    const email = firstListLine(lease.emails_titulaires)
    const scenario = buildPendingInsuranceScenario(lease, index, today)
    const facets = {
      id_bail: lease.id_bail,
      id_lot: lease.id_lot_principal,
      id_reclamation: null,
      id_client: lease.id_client
    }
    sendRelance(lease, {
      action: 'email_1',
      channel: 'email',
      subject: `Renouvellement de votre attestation d’assurance habitation (${lease.id_bail})`,
      body: `Bonjour ${firstListLine(lease.noms_titulaires) ?? 'locataire'}, merci de nous transmettre votre attestation d’assurance habitation renouvelée.`,
      date: isoAt(addCivilDays(today, -12 - (index % 5)), 9, 15),
      recipient: email
    })
    insertActiviteRow(db, {
      module: 'assurances',
      type: 'message_entrant',
      id_dossier: lease.id_bail,
      facets,
      date_heure: isoAt(addCivilDays(today, -2 - (index % 3)), 14, 10 + (index % 30)),
      auteur: 'locataire',
      canal: 'email',
      objet: scenario.inboundSubject,
      contenu: scenario.inboundBody,
      details: null,
      technique: email ? { coordonnee_expediteur: email } : undefined
    })
    const attestationDate = isoAt(addCivilDays(today, -1 - (index % 2)), 14, 12 + (index % 30))
    const documentId = Bun.randomUUIDv7()
    const attestationActivity = insertActiviteRow(db, {
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: lease.id_bail,
      facets,
      date_heure: attestationDate,
      auteur: DESKTOP_AGENT_ACTOR,
      statut: 'a_valider',
      objet: `Analyse PÉPIN — ${scenario.details.assureur ?? 'Attestation'}`,
      contenu: scenario.technique.motif ?? 'Arbitrage gestionnaire demandé par PÉPIN.',
      details: { ...scenario.details, id_document: documentId },
      technique: { attestation: scenario.technique }
    })
    storeDocumentWithDb(db, {
      id_document: documentId,
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: lease.id_bail,
      id_bail: lease.id_bail,
      id_lot: lease.id_lot_principal,
      id_client: lease.id_client,
      id_activite: attestationActivity.id_activite,
      statut: 'a_verifier',
      auteur: DESKTOP_AGENT_ACTOR,
      nom_fichier: `${scenario.pdfKey}.pdf`,
      type_mime: 'application/pdf',
      metadonnees: {
        assureur: scenario.details.assureur ?? null,
        couverture_debut_le: scenario.details.couverture_debut_le ?? null,
        couverture_fin_le: scenario.details.couverture_fin_le ?? null
      },
      date_heure: attestationDate,
      contenu: pdfBytesByKey.get(scenario.pdfKey)!
    })
    if (index < 6) {
      insertActiviteRow(db, {
        module: 'assurances',
        type: 'changement',
        id_dossier: lease.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -1), 15, 0),
        auteur: JULIEN,
        objet: 'referents',
        details: { avant: [], apres: [index % 2 === 0 ? JULIEN : SOPHIE] }
      })
    }
    // 2 pastilles bleues Assurances pour l'admin : MACIF falsifiée (#0) + AXA décennale pro (#1)
    if (index === 0) {
      insertActiviteRow(db, {
        module: 'assurances',
        type: 'note',
        id_dossier: lease.id_bail,
        facets,
        date_heure: isoAt(today, 8, 45),
        auteur: JULIEN,
        contenu: `${adminHandle} PÉPIN signale un PDF MACIF réédité sous iLovePDF avec un écart de police sur les dates. Tu confirmes qu’on refuse et qu’on relance en LRAR ?`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
    } else if (index === 1) {
      insertActiviteRow(db, {
        module: 'assurances',
        type: 'note',
        id_dossier: lease.id_bail,
        facets,
        date_heure: isoAt(today, 9, 10),
        auteur: SOPHIE,
        contenu: `${adminHandle} le locataire a déposé son attestation décennale d’artisan au lieu de sa MRH habitation. On passe un appel rapide avant rejet ?`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
    }
  })

  inProgressLeases.forEach((lease, index) => {
    const email = firstListLine(lease.emails_titulaires)
    const phone = firstListLine(lease.telephones_titulaires)
    const stageCount = index < 5 ? 1 : index < 10 ? 2 : index < 15 ? 3 : index < 18 ? 4 : 1
    const steps: Array<{
      action: string
      channel: CommunicationChannel
      subject: string | null
      body: string
      daysAgo: number
      recipient: string | null
    }> = [
      {
        action: 'email_1',
        channel: 'email',
        subject: `Renouvellement de votre attestation d’assurance habitation (${lease.id_bail})`,
        body: 'Demande initiale de renouvellement d’attestation d’assurance habitation.',
        daysAgo: 18,
        recipient: email
      },
      {
        action: 'email_2',
        channel: 'email',
        subject: `Relance — Attestation d’assurance habitation attendue (${lease.id_bail})`,
        body: 'Première relance courriel avant échéance d’assurance habitation.',
        daysAgo: 10,
        recipient: email
      },
      {
        action: 'rcs_1',
        channel: 'rcs',
        subject: null,
        body: 'Relance mobile RCS : merci de transmettre votre nouvelle attestation MRH.',
        daysAgo: 5,
        recipient: phone
      },
      {
        action: 'rcs_2',
        channel: 'rcs',
        subject: null,
        body: 'Rappel jour d’échéance RCS : attestation d’assurance habitation attendue.',
        daysAgo: 1,
        recipient: phone
      }
    ]
    for (let i = 0; i < stageCount; i++) {
      const s = steps[i]!
      sendRelance(lease, {
        action: s.action,
        channel: s.channel,
        subject: s.subject,
        body: s.body,
        date: isoAt(addCivilDays(today, -s.daysAgo), 9, 30),
        recipient: s.recipient
      })
    }
    if (index >= 18) {
      insertActiviteRow(db, {
        module: 'assurances',
        type: 'changement',
        id_dossier: lease.id_bail,
        facets: {
          id_bail: lease.id_bail,
          id_lot: lease.id_lot_principal,
          id_reclamation: null,
          id_client: lease.id_client
        },
        date_heure: isoAt(addCivilDays(today, -2), 11, 0),
        auteur: JULIEN,
        objet: 'pause',
        contenu: 'Locataire en attente du retour de son assureur.',
        details: { avant: null, apres: 'oui' }
      })
    }
  })

  overdueLeases.forEach((lease, index) => {
    const email = firstListLine(lease.emails_titulaires)
    const phone = firstListLine(lease.telephones_titulaires)
    const stageCount = index < 8 ? 4 : index < 15 ? 5 : 6
    const steps: Array<{
      action: string
      channel: CommunicationChannel
      subject: string | null
      body: string
      daysAgo: number
      recipient: string | null
    }> = [
      {
        action: 'email_1',
        channel: 'email',
        subject: `Renouvellement de votre attestation d’assurance habitation (${lease.id_bail})`,
        body: 'Demande initiale envoyée.',
        daysAgo: 45,
        recipient: email
      },
      {
        action: 'email_2',
        channel: 'email',
        subject: `Relance — Attestation d’assurance habitation attendue (${lease.id_bail})`,
        body: 'Première relance courriel envoyée.',
        daysAgo: 32,
        recipient: email
      },
      {
        action: 'rcs_1',
        channel: 'rcs',
        subject: null,
        body: 'Relance mobile RCS envoyée.',
        daysAgo: 20,
        recipient: phone
      },
      {
        action: 'rcs_2',
        channel: 'rcs',
        subject: null,
        body: 'Rappel jour d’échéance RCS envoyé.',
        daysAgo: 12,
        recipient: phone
      },
      {
        action: 'courrier_1',
        channel: 'courrier_simple',
        subject: 'Relance écrite — Attestation d’assurance habitation',
        body: 'Courrier postal simple de relance expédié.',
        daysAgo: 7,
        recipient: formatAddress(lease)
      },
      {
        action: 'lrar_1',
        channel: 'lettre_recommandee_avec_accuse_de_reception',
        subject: 'Mise en demeure — Assurance habitation (art. 7 g)',
        body: 'Mise en demeure par lettre recommandée avec accusé de réception expédiée.',
        daysAgo: 3,
        recipient: formatAddress(lease)
      }
    ]
    for (let i = 0; i < stageCount; i++) {
      const s = steps[i]!
      sendRelance(lease, {
        action: s.action,
        channel: s.channel,
        subject: s.subject,
        body: s.body,
        date: isoAt(addCivilDays(today, -s.daysAgo), 10, 0),
        recipient: s.recipient
      })
    }
  })

  renewedLeases.forEach((lease, index) => {
    const email = firstListLine(lease.emails_titulaires)
    const isAuto = index < 12
    const daysAgo = 2 + ((index * 3) % 24)
    const validatedDate = addCivilDays(today, -daysAgo)
    const coverEnd = lease.echeance_assurance_habitation_le ?? addCivilDays(today, 365)
    const coverStart = addCivilDays(coverEnd, -365)
    const titulaire = firstListLine(lease.noms_titulaires) ?? 'Locataire'
    const adresse = formatAddress(lease)

    sendRelance(lease, {
      action: 'email_1',
      channel: 'email',
      subject: `Renouvellement de votre attestation d’assurance habitation (${lease.id_bail})`,
      body: 'Demande initiale de renouvellement envoyée.',
      date: isoAt(addCivilDays(today, -(daysAgo + 8)), 9, 0),
      recipient: email
    })
    const validatedDateIso = isoAt(validatedDate, 15, 20)
    const validatedAuthor = isAuto ? DESKTOP_AGENT_ACTOR : index % 2 === 0 ? JULIEN : SOPHIE
    const documentId = Bun.randomUUIDv7()
    const validatedActivity = insertActiviteRow(db, {
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: lease.id_bail,
      facets: {
        id_bail: lease.id_bail,
        id_lot: lease.id_lot_principal,
        id_reclamation: null,
        id_client: lease.id_client
      },
      date_heure: validatedDateIso,
      auteur: validatedAuthor,
      statut: 'valide',
      objet: 'Attestation MRH Allianz validée',
      contenu: isAuto
        ? 'Attestation conforme validée automatiquement par PÉPIN.'
        : 'Attestation vérifiée et validée par le gestionnaire.',
      details: {
        id_document: documentId,
        source: isAuto ? 'pepin' : 'humain',
        assureur: 'Allianz IARD',
        couverture_debut_le: coverStart,
        couverture_fin_le: coverEnd,
        confiance: isAuto ? 0.98 : 0.96,
        controles: [
          {
            cle: 'nature_document',
            libelle: 'Attestation MRH locataire conforme',
            statut: 'pass'
          },
          {
            cle: 'risques_locatifs',
            libelle: 'Risques locatifs couverts (art. 7 g)',
            statut: 'pass'
          },
          { cle: 'titulaire', libelle: 'Titulaire concordant', statut: 'pass' },
          {
            cle: 'adresse',
            libelle: 'Adresse du logement conforme',
            statut: 'pass'
          },
          {
            cle: 'periode_couverture',
            libelle: 'Couverture annuelle 12 mois valide',
            statut: 'pass'
          }
        ]
      },
      technique: {
        attestation: {
          attendu: { titulaire, adresse, echeance: coverEnd },
          lu: {
            titulaire,
            adresse,
            assureur: 'Allianz IARD',
            police: '55092814',
            periode: `${coverStart} → ${coverEnd}`
          },
          motif: null
        }
      }
    })
    storeDocumentWithDb(db, {
      id_document: documentId,
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: lease.id_bail,
      id_bail: lease.id_bail,
      id_lot: lease.id_lot_principal,
      id_client: lease.id_client,
      id_activite: validatedActivity.id_activite,
      statut: 'valide',
      auteur: validatedAuthor,
      nom_fichier: 'attestation-allianz-mrh-valide.pdf',
      type_mime: 'application/pdf',
      metadonnees: {
        assureur: 'Allianz IARD',
        couverture_debut_le: coverStart,
        couverture_fin_le: coverEnd
      },
      date_heure: validatedDateIso,
      contenu: pdfBytesByKey.get('attestation-allianz-mrh-valide')!
    })
  })

  return pendingLeases.slice(0, 2).map((lease) => lease.id_bail)
}

// ---------------------------------------------------------------------------
// Impayés, Réclamations, Relocation, Home admin & Opérations
// ---------------------------------------------------------------------------

type DebtorRow = {
  id_bail: string
  id_client: string | null
  id_lot_principal: string
  noms_titulaires: string | null
  emails_titulaires: string | null
  telephones_titulaires: string | null
  debut_bail_le: string | null
  adresse_voie: string | null
  nom_commune: string | null
  balance_cents: number
  claim_count: number
}

function buildCaseFilePayload(debtor: DebtorRow, today: string, status: 'brouillon' | 'finalise') {
  const caseFile = emptyRepaymentCaseFile()
  const balanceEuros = Number((debtor.balance_cents / 100).toFixed(2))
  const installmentEuros = Number((balanceEuros / 6).toFixed(2))
  const name = firstListLine(debtor.noms_titulaires) ?? 'Locataire'
  const [lastName = name, ...rest] = name.split(' ')
  const firstName = rest.join(' ') || 'Titulaire'

  caseFile.donnees_communes.identification = {
    id_client: debtor.id_client,
    id_bail: debtor.id_bail,
    id_lot: debtor.id_lot_principal
  }
  caseFile.donnees_communes.logement = {
    adresse: debtor.adresse_voie,
    code_postal: '21000',
    commune: debtor.nom_commune
  }
  caseFile.donnees_communes.bail.debut_bail_le = debtor.debut_bail_le
  caseFile.donnees_communes.foyer.adultes[0] = {
    ...caseFile.donnees_communes.foyer.adultes[0]!,
    nom: lastName,
    prenom: firstName,
    statut_bail: 'titulaire_actuel',
    mode_residence: 'permanente'
  }
  caseFile.donnees_communes.compte_locataire = {
    solde_compte_en_euros: balanceEuros,
    date_arrete_compte: today,
    date_premier_loyer_impaye: addCivilDays(today, -95),
    statut_contestation: 'non_conteste',
    montant_conteste_en_euros: null,
    motifs_contestation: [],
    motifs_impaye: ['Baisse de revenus temporaire', 'Décalage versement CAF'],
    ancienne_dette_hors_solde_en_euros: null
  }
  caseFile.donnees_communes.budget.ressources_mensuelles[0] = {
    ...caseFile.donnees_communes.budget.ressources_mensuelles[0]!,
    type: 'salaire_net',
    montant_en_euros: 1680,
    niveau_preuve: 'justifie'
  }
  caseFile.donnees_communes.budget.charges_mensuelles[0] = {
    ...caseFile.donnees_communes.budget.charges_mensuelles[0]!,
    montant_en_euros: 520,
    niveau_preuve: 'justifie'
  }
  caseFile.diagnostic = {
    consentement_dsf: 'accorde',
    position_menage: 'Volonté de reprise du loyer courant dès le mois prochain avec plan 6 mois.',
    observations_bailleur:
      status === 'brouillon'
        ? 'Entretien ESF réalisé avec Amélie Laurent : ménage coopératif, rétablissement APL en cours.'
        : 'Plan d’apurement validé et signé en agence ; premier versement programmé le 5 du mois.',
    vulnerabilites: ['Ménage monoparental'],
    risques_expulsion: [],
    orientation_logement: 'maintien',
    appreciation_echeancier: 'soutenable',
    motif_non_soutenabilite: null
  }
  caseFile.echeancier = {
    traitement_montant_conteste: 'non_concerne',
    inclure_ancienne_dette_locative: false,
    montant_a_apurer_en_euros: balanceEuros,
    echeances: Array.from({ length: 6 }, (_, i) =>
      blankInstallment(addCivilDays(today, 15 + i * 30), installmentEuros)
    )
  }
  caseFile.chronologie = [
    {
      realisee_le: addCivilDays(today, -35),
      libelle_action: 'Première relance RCS amiable',
      commentaire: null
    },
    {
      realisee_le: addCivilDays(today, -14),
      libelle_action: 'Rendez-vous ESF effectué en agence',
      commentaire: null
    }
  ]

  return splitRepaymentCaseFile(caseFile)
}

function seedRepayment(
  db: Database,
  today: string,
  adminHandle: string
): { starDebtor: DebtorRow | null; debtorIds: string[] } {
  const debtors = db
    .query<DebtorRow, []>(
      `SELECT
         b.id_bail,
         b.id_client,
         b.id_lot_principal,
         b.noms_titulaires,
         b.emails_titulaires,
         b.telephones_titulaires,
         b.debut_bail_le,
         p.adresse_voie,
         c.nom_commune,
         lb.balance_cents,
         (SELECT COUNT(*) FROM reclamations r WHERE r.id_bail = b.id_bail) AS claim_count
       FROM lease_balances lb
       JOIN baux b ON b.id_bail = lb.id_bail
       JOIN patrimoine p ON p.id_lot = b.id_lot_principal
       LEFT JOIN communes c ON c.code_commune_insee = p.code_commune_insee
       WHERE lb.balance_cents > 30000
         AND p.id_bail_occupant = b.id_bail
         AND b.liberation_physique_le IS NULL
       ORDER BY (CASE WHEN claim_count > 0 THEN 1 ELSE 0 END) DESC, lb.balance_cents DESC
       LIMIT 14`
    )
    .all()

  const phases = [
    'Plan amiable / EV en cours',
    'Précontentieux',
    'Recouvrement amiable',
    'Commandement de payer',
    'Surendettement en instruction',
    'Recouvrement amiable',
    'Plan amiable / EV en cours',
    'Précontentieux'
  ] as const

  const referentsPool = [
    [CLAIRE, AMELIE],
    [CLAIRE],
    [AMELIE],
    [CLAIRE, HELENE],
    [LUCAS],
    [CLAIRE],
    [AMELIE],
    [CLAIRE]
  ] as const

  const tagsPool = [
    ['FSL en cours', 'Redémarrage APL'],
    ['Ménage fragile'],
    ['Redémarrage APL'],
    ['+65 ans'],
    ['FSL en cours'],
    [],
    ['Ménage fragile'],
    []
  ] as const

  debtors.slice(0, 8).forEach((debtor, idx) => {
    const facets = resolveActivityFacets(db, 'impayes', debtor.id_bail)
    const email = firstListLine(debtor.emails_titulaires)
    const phone = firstListLine(debtor.telephones_titulaires)

    insertActiviteRow(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: debtor.id_bail,
      facets,
      date_heure: isoAt(addCivilDays(today, -28 + idx), 9, 0),
      auteur: CLAIRE,
      objet: 'etape',
      details: { avant: 'Non traités', apres: phases[idx]! }
    })

    insertActiviteRow(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: debtor.id_bail,
      facets,
      date_heure: isoAt(addCivilDays(today, -27 + idx), 9, 15),
      auteur: CLAIRE,
      objet: 'referents',
      details: { avant: [], apres: [...referentsPool[idx]!] }
    })

    if (tagsPool[idx]!.length > 0) {
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'changement',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -25 + idx), 10, 0),
        auteur: AMELIE,
        objet: 'etiquettes',
        details: { avant: [], apres: [...tagsPool[idx]!] }
      })
    }

    if (idx === 0) {
      // Dossier Star 360° : RCS lu + réponse locataire + dossier_impayes brouillon + mention admin non lue
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'message_sortant',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -19), 9, 30),
        auteur: CLAIRE,
        canal: 'rcs',
        statut: 'lu',
        objet: null,
        contenu:
          'Bonjour, votre compte locataire Pierre Habitat présente un solde débiteur. Souhaitez-vous convenir d’un plan d’apurement amiable ?',
        details: {
          destinataire: 'locataire',
          action: 'Envoyer un RCS de relance'
        },
        technique: phone ? { coordonnee_destinataire: phone } : undefined
      })
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'message_entrant',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -18), 11, 20),
        auteur: 'locataire',
        canal: 'rcs',
        objet: null,
        contenu:
          'Je demande un plan — j’ai eu un retard d’indemnités journalières mais mon virement CAF reprend ce mois-ci.',
        details: null,
        technique: phone ? { coordonnee_expediteur: phone } : undefined
      })
      const split = buildCaseFilePayload(debtor, today, 'brouillon')
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'dossier_impayes',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -4), 16, 10),
        auteur: AMELIE,
        statut: 'brouillon',
        objet: 'Plan d’apurement 6 mensualités',
        contenu: split.contenu,
        details: split.details,
        technique: { formulaire: split.formulaire }
      })
      // Pastille bleue Impayés #1 : mention non lue par Amélie sur le dossier Star
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'note',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(today, 8, 15),
        auteur: AMELIE,
        contenu: `${adminHandle} j’ai complété le diagnostic social et préparé le plan d’apurement en 6 mensualités (reste à vivre conforme). Tu peux le valider avant l’envoi du courrier ?`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
      // Brouillon IA prêt à relire
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'brouillon_ia',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -1), 17, 0),
        auteur: DESKTOP_AGENT_ACTOR,
        canal: 'email',
        statut: 'brouillon',
        objet: `Confirmation de votre plan d’apurement — ${debtor.id_bail}`,
        contenu:
          'Bonjour,\n\nSuite à votre entretien avec notre conseillère sociale, vous trouverez ci-joint la proposition d’échéancier sur 6 mensualités.',
        details: { competence: 'repayment', mission: 'reponse' }
      })
    } else if (idx === 1) {
      // Dossier Impayés #2 : LRAR distribuée + note de l'admin avec BOOST non lu de Claire (pastille bleue #2!)
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'message_sortant',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -11), 10, 0),
        auteur: CLAIRE,
        canal: 'lettre_recommandee_avec_accuse_de_reception',
        statut: 'distribue',
        objet: 'Mise en demeure R2 — Impayé locatif',
        contenu: 'Mise en demeure R2 avant transmission au commissaire de justice.',
        details: {
          destinataire: 'locataire',
          action: 'Envoyer la mise en demeure R2'
        },
        technique: email ? { coordonnee_destinataire: email } : undefined
      })
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'note',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -1), 14, 30),
        auteur: adminHandle,
        contenu:
          'Point fait avec le service social : on attend le retour de la CAF sous 48 h avant de saisir la CCAPEX.',
        details: null,
        technique: {
          interactions: unreadBoost(CLAIRE, '🔥', isoAt(today, 8, 55))
        }
      })
    } else if (idx === 2) {
      // Dossier avec plan finalisé
      const split = buildCaseFilePayload(debtor, today, 'finalise')
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'dossier_impayes',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -9), 15, 0),
        auteur: CLAIRE,
        statut: 'finalise',
        objet: 'Plan d’apurement signé',
        contenu: split.contenu,
        details: split.details,
        technique: { formulaire: split.formulaire }
      })
    } else if (idx === 3) {
      // Échec d'envoi courriel pour varier les statuts
      insertActiviteRow(db, {
        module: 'impayes',
        type: 'message_sortant',
        id_dossier: debtor.id_bail,
        facets,
        date_heure: isoAt(addCivilDays(today, -6), 11, 0),
        auteur: CLAIRE,
        canal: 'email',
        statut: 'echoue',
        objet: `Votre compte locataire — ${debtor.id_bail}`,
        contenu: 'Relance amiable de solde débiteur.',
        details: {
          destinataire: 'locataire',
          action: 'Envoyer un e-mail de relance',
          motif_echec: 'Boîte mail destinataire pleine (soft bounce)'
        },
        technique: email ? { coordonnee_destinataire: email } : undefined
      })
    }
  })

  return {
    starDebtor: debtors[0] ?? null,
    debtorIds: debtors.map((d) => d.id_bail)
  }
}

type ClaimRow = {
  id_reclamation: string
  id_bail: string | null
  id_lot: string | null
  date_heure_cloture: string | null
}

function seedTickets(
  db: Database,
  today: string,
  adminHandle: string,
  starBailId: string | null
): string[] {
  const claims = db
    .query<ClaimRow, []>(
      `SELECT id_reclamation, id_bail, id_lot, date_heure_cloture
       FROM reclamations
       ORDER BY (CASE WHEN date_heure_cloture IS NULL THEN 0 ELSE 1 END) ASC,
                date_heure_creation DESC
       LIMIT 12`
    )
    .all()

  if (starBailId) {
    claims.sort((a, b) => (a.id_bail === starBailId ? -1 : b.id_bail === starBailId ? 1 : 0))
  }

  claims.slice(0, 6).forEach((claim, idx) => {
    const facets = resolveActivityFacets(db, 'reclamations', claim.id_reclamation)
    const referent = idx % 2 === 0 ? SOPHIE : THOMAS

    insertActiviteRow(db, {
      module: 'reclamations',
      type: 'changement',
      id_dossier: claim.id_reclamation,
      facets,
      date_heure: isoAt(addCivilDays(today, -10 + idx), 10, 0),
      auteur: SOPHIE,
      objet: 'referents',
      details: { avant: [], apres: idx === 0 ? [SOPHIE, THOMAS] : [referent] }
    })

    if (idx < 3) {
      const tags =
        idx === 0
          ? ['Urgent', 'Attente prestataire']
          : idx === 1
            ? ['Récidive', 'Personne vulnérable']
            : ['Attente locataire']
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'changement',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(addCivilDays(today, -9 + idx), 10, 30),
        auteur: SOPHIE,
        objet: 'etiquettes',
        details: { avant: [], apres: tags }
      })
    }

    if (idx === 0) {
      // Pastille bleue Réclamations #1 : mention non lue de Thomas Mercier
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'note',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(today, 8, 30),
        auteur: THOMAS,
        contenu: `${adminHandle} le plombier n’a pas pu accéder au logement ce matin malgré le bon d’intervention. On valide une relance SMS + passage gardien ?`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
      // Brouillon IA réponse locataire
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'brouillon_ia',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(addCivilDays(today, -1), 16, 40),
        auteur: DESKTOP_AGENT_ACTOR,
        canal: 'email',
        statut: 'brouillon',
        objet: `Suivi de votre réclamation ${claim.id_reclamation}`,
        contenu:
          'Bonjour,\n\nNotre technicien patrimoine suit personnellement l’intervention en cours. Pouvez-vous nous confirmer vos disponibilités pour la reprise du rendez-vous ?',
        details: { competence: 'replies', mission: 'reponse' }
      })
    } else if (idx === 1) {
      // Pastille bleue Réclamations #2 : boost non lu de Sophie sur note de l'admin
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'note',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(addCivilDays(today, -2), 11, 0),
        auteur: adminHandle,
        contenu:
          'Dossier priorisé en réunion d’agence : merci de tenir la locataire informée avant vendredi.',
        details: null,
        technique: {
          interactions: unreadBoost(SOPHIE, '👍', isoAt(today, 9, 5))
        }
      })
      // Note IA @agent signalée pour montrer la modération admin
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'note',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(addCivilDays(today, -3), 15, 0),
        auteur: DESKTOP_AGENT_ACTOR,
        statut: 'signale',
        contenu:
          'Proposition initiale mentionnant une indemnisation forfaitaire sans validation préalable de la direction.',
        details: null,
        technique: {
          signalement: {
            par: SOPHIE,
            le: isoAt(addCivilDays(today, -3), 15, 25),
            motif: 'Engagement de dédommagement contraire aux consignes Pierre Habitat'
          }
        }
      })
    } else if (idx === 2) {
      // Réponse IA @agent qui mentionne l'admin (non lue!)
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'note',
        id_dossier: claim.id_reclamation,
        facets,
        date_heure: isoAt(today, 7, 50),
        auteur: DESKTOP_AGENT_ACTOR,
        contenu: `${adminHandle} synthèse demandée : 2 bons de travaux liés sont déjà clôturés sur cet immeuble au cours des 6 derniers mois, ce qui confirme un sujet récurrent de colonne d’eau.`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
    }
  })

  return claims.slice(0, 6).map((c) => c.id_reclamation)
}

function seedRelocation(db: Database, today: string, adminHandle: string): string[] {
  const { rotations } = listRelocationRotations({ today })
  const targets = rotations.slice(0, 6)

  targets.forEach((rotation, idx) => {
    const facets = resolveActivityFacets(db, 'relocation', rotation.id_dossier)

    insertActiviteRow(db, {
      module: 'relocation',
      type: 'changement',
      id_dossier: rotation.id_dossier,
      facets,
      date_heure: isoAt(addCivilDays(today, -12 + idx), 9, 0),
      auteur: KARIM,
      objet: 'referents',
      details: { avant: [], apres: idx % 2 === 0 ? [KARIM, THOMAS] : [KARIM] }
    })

    if (idx < 3) {
      insertActiviteRow(db, {
        module: 'relocation',
        type: 'changement',
        id_dossier: rotation.id_dossier,
        facets,
        date_heure: isoAt(addCivilDays(today, -11 + idx), 9, 30),
        auteur: KARIM,
        objet: 'etiquettes',
        details: {
          avant: [],
          apres:
            idx === 0 ? ['Prioritaire'] : idx === 1 ? ['Attente diagnostic'] : ['Litige sortant']
        }
      })
    }

    if (idx === 0) {
      // Pastille bleue Relocation #1 : mention non lue de Karim
      insertActiviteRow(db, {
        module: 'relocation',
        type: 'note',
        id_dossier: rotation.id_dossier,
        facets,
        date_heure: isoAt(today, 8, 25),
        auteur: KARIM,
        contenu: `${adminHandle} la fin des travaux peinture risque de déborder sur la date d’entrée prévue. On décale la remise des clés de 48 h ou on met la pression au prestataire ?`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
    } else if (idx === 1) {
      // Pastille bleue Relocation #2 : mention non lue de Thomas
      insertActiviteRow(db, {
        module: 'relocation',
        type: 'note',
        id_dossier: rotation.id_dossier,
        facets,
        date_heure: isoAt(today, 9, 20),
        auteur: THOMAS,
        contenu: `${adminHandle} diagnostic plomb/amiante réceptionné conforme, le logement est prêt à passer en CALEOL dès cette semaine.`,
        details: null,
        technique: { interactions: unreadMention(adminHandle) }
      })
    }
  })

  return targets.map((r) => r.id_dossier)
}

function seedAdminTasks(
  db: Database,
  today: string,
  adminHandle: string,
  targets: {
    debtors: string[]
    claims: string[]
    relocations: string[]
    insurances: string[]
  }
): void {
  function addTask(opts: {
    module: ActivityModule
    targetRef: string
    author: string
    assignees: string[]
    dueOn: string
    subject: string
    content: string
    status?: 'ouvert' | 'termine'
    result?: string
    createdDaysAgo: number
    interactions?: TeamInteractions
  }) {
    const status = opts.status ?? 'ouvert'
    const facets = resolveActivityFacets(db, opts.module, opts.targetRef)
    insertActiviteRow(db, {
      module: opts.module,
      type: 'tache',
      id_dossier: opts.targetRef,
      facets,
      date_heure:
        status === 'termine'
          ? isoAt(opts.dueOn, 12, 0)
          : isoAt(addCivilDays(today, -opts.createdDaysAgo), 10, 0),
      echeance_le: opts.dueOn,
      auteur: opts.author,
      statut: status,
      objet: opts.subject,
      contenu: opts.content,
      details: {
        assignes: opts.assignees,
        ...(status === 'termine' && opts.result ? { resultat: opts.result } : {})
      },
      technique: opts.interactions ? { interactions: opts.interactions } : undefined
    })
  }

  const d0 = targets.debtors[0]
  const d1 = targets.debtors[1] ?? d0
  const d2 = targets.debtors[2] ?? d0
  const c0 = targets.claims[0]
  const c1 = targets.claims[1] ?? c0
  const r0 = targets.relocations[0]
  const r1 = targets.relocations[1] ?? r0
  const i0 = targets.insurances[0]

  // 3 tâches EN RETARD assignées à l'admin (J-5, J-2, J-1, dont 1 non lue)
  if (d0) {
    addTask({
      module: 'impayes',
      targetRef: d0,
      author: CLAIRE,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, -5),
      subject: 'Proposer un plan',
      content: 'Valider l’échéancier de 6 mensualités préparé avec Amélie Laurent.',
      createdDaysAgo: 9,
      interactions: unreadAssignation(adminHandle)
    })
  }
  if (c0) {
    addTask({
      module: 'reclamations',
      targetRef: c0,
      author: THOMAS,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, -2),
      subject: 'Relancer le prestataire',
      content: 'Arbitrer la pénalité de retard sur le bon de travaux plomberie.',
      createdDaysAgo: 6,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -5), 11, 0))
    })
  }
  if (r0) {
    addTask({
      module: 'relocation',
      targetRef: r0,
      author: KARIM,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, -1),
      subject: 'Inscrire en CALEOL',
      content: 'Confirmer le rang des 3 candidatures avant la commission de jeudi.',
      createdDaysAgo: 4,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -3), 16, 0))
    })
  }

  // 2 tâches AUJOURD'HUI assignées à l'admin
  if (i0) {
    addTask({
      module: 'assurances',
      targetRef: i0,
      author: JULIEN,
      assignees: [adminHandle],
      dueOn: today,
      subject: 'Appeler le locataire',
      content: 'Demander l’attestation MACIF originale suite à l’alerte PÉPIN.',
      createdDaysAgo: 2,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -1), 17, 30))
    })
  }
  if (d1) {
    addTask({
      module: 'impayes',
      targetRef: d1,
      author: HELENE,
      assignees: [adminHandle],
      dueOn: today,
      subject: 'Saisir la CCAPEX',
      content: 'Vérifier les pièces avant transmission du dossier précontentieux.',
      createdDaysAgo: 3,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -2), 14, 0))
    })
  }

  // 3 tâches À VENIR assignées à l'admin (J+2, J+5, J+9)
  if (r1) {
    addTask({
      module: 'relocation',
      targetRef: r1,
      author: KARIM,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, 2),
      subject: 'Planifier la signature du bail',
      content: 'Valider le bail entrant après réception du dépôt de garantie.',
      createdDaysAgo: 2,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -1), 10, 0))
    })
  }
  if (c1) {
    addTask({
      module: 'reclamations',
      targetRef: c1,
      author: SOPHIE,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, 5),
      subject: 'Vérifier la levée de réserve',
      content: 'Contre-visite qualité suite aux travaux de menuiserie.',
      createdDaysAgo: 1,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -1), 15, 0))
    })
  }
  if (d2) {
    addTask({
      module: 'impayes',
      targetRef: d2,
      author: AMELIE,
      assignees: [adminHandle],
      dueOn: addCivilDays(today, 9),
      subject: 'Contacter la CAF',
      content: 'Contrôler le versement du rappel d’APL suite à la signature du plan.',
      createdDaysAgo: 1,
      interactions: readAssignation(adminHandle, isoAt(addCivilDays(today, -1), 16, 0))
    })
  }

  // 3 tâches DÉLÉGUÉES par l'admin à l'équipe (dont 1 en retard !)
  if (d1) {
    addTask({
      module: 'impayes',
      targetRef: d1,
      author: adminHandle,
      assignees: [CLAIRE],
      dueOn: addCivilDays(today, -3),
      subject: 'Transmettre un dossier FSL',
      content: 'Compléter l’attestation de loyer à jour pour le conseil départemental.',
      createdDaysAgo: 7,
      interactions: readAssignation(CLAIRE, isoAt(addCivilDays(today, -6), 9, 0))
    })
  }
  if (r0) {
    addTask({
      module: 'relocation',
      targetRef: r0,
      author: adminHandle,
      assignees: [KARIM],
      dueOn: addCivilDays(today, 1),
      subject: 'Planifier l’état des lieux d’entrée',
      content: 'Bloquer le créneau avec le nouvel entrant dès validation des travaux.',
      createdDaysAgo: 2,
      interactions: readAssignation(KARIM, isoAt(addCivilDays(today, -1), 11, 0))
    })
  }
  if (c0) {
    addTask({
      module: 'reclamations',
      targetRef: c0,
      author: adminHandle,
      assignees: [THOMAS],
      dueOn: addCivilDays(today, 3),
      subject: 'Planifier une visite technique',
      content: 'Contrôler l’état de la colonne montante avec l’entreprise titulaire.',
      createdDaysAgo: 1,
      interactions: readAssignation(THOMAS, isoAt(addCivilDays(today, -1), 14, 0))
    })
  }

  // 2 tâches TERMINÉES pour enrichir les frises
  if (d0) {
    addTask({
      module: 'impayes',
      targetRef: d0,
      author: CLAIRE,
      assignees: [AMELIE],
      dueOn: addCivilDays(today, -14),
      subject: 'Visiter à domicile',
      content: 'Diagnostic social réalisé au domicile du locataire.',
      status: 'termine',
      result: 'Ménage rencontré, budget établi et dossier FSL engagé.',
      createdDaysAgo: 20
    })
  }
  if (c0) {
    addTask({
      module: 'reclamations',
      targetRef: c0,
      author: SOPHIE,
      assignees: [LUCAS],
      dueOn: addCivilDays(today, -6),
      subject: 'Contacter le locataire',
      content: 'Prise de rendez-vous confirmée par téléphone.',
      status: 'termine',
      result: 'Créneau validé avec le locataire.',
      createdDaysAgo: 8
    })
  }
}

async function seedOperations(
  today: string,
  adminEmail: string,
  adminHandle: string
): Promise<void> {
  function emailOf(handle: string) {
    return `${handle.slice(1)}@demo.pierre-habitat.fr`
  }

  // 3 automatisations + rapports passés (dont 1 qui mentionne l'admin)
  const auto1 = await createAutomation(adminEmail, {
    type: 'report',
    name: 'Veille hebdomadaire des impayés > 2 mois',
    description: 'Synthèse des nouveaux débiteurs critiques et plans d’apurement à relancer.',
    mentions: [emailOf(CLAIRE), emailOf(AMELIE), emailOf(HELENE)],
    schedule: { frequency: 'weekly', days: [1], hour: 8, minute: 0 },
    prompt:
      'Liste les 10 baux actifs dont la dette compte 411 dépasse 2 mois de loyer et qui n’ont pas encore de plan d’apurement finalisé.'
  })
  const auto2 = await createAutomation(adminEmail, {
    type: 'report',
    name: 'Alerte vacances longues (> 45 jours)',
    description: 'Suivi hebdomadaire des logements vacants sans candidature ou bloqués en travaux.',
    mentions: [emailOf(KARIM), emailOf(THOMAS)],
    schedule: { frequency: 'weekly', days: [3], hour: 8, minute: 30 },
    prompt:
      'Identifie les logements vacants depuis plus de 45 jours avec le détail des bons de travaux ouverts et candidatures en cours.'
  })
  await createAutomation(adminEmail, {
    type: 'report',
    name: 'Point mensuel conformité assurances MRH',
    description: 'État des renouvellements MRH et anomalies PÉPIN en attente d’arbitrage.',
    mentions: [emailOf(JULIEN), emailOf(SOPHIE)],
    schedule: { frequency: 'monthly', dayOfMonth: 1, hour: 9, minute: 0 },
    prompt:
      'Synthétise le taux de couverture MRH par agence et les dossiers en attente de validation.'
  })

  const run1At = isoAt(addCivilDays(today, -1), 8, 0)
  {
    using db = openDatastore()
    db.run(
      `UPDATE automations SET last_run_at = ?, last_run_status = 'success' WHERE id IN (?, ?)`,
      [run1At, auto1.id, auto2.id]
    )

    insertActiviteRow(db, {
      module: 'automatisations',
      type: 'automatisation',
      id_dossier: auto1.id,
      facets: {
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null
      },
      date_heure: run1At,
      auteur: 'automatisation',
      objet: auto1.name,
      contenu: `### Synthèse impayés — ${addCivilDays(today, -1)}\n\n- **14 dossiers** dépassent 2 mois de loyer sans plan signé.\n- **3 dossiers** présentent un rejet SEPA récent nécessitant un appel amiable.\n- Mention ${adminHandle} ${CLAIRE} : 2 plans préparés par ${AMELIE} attendent validation.`,
      details: null,
      technique: { interactions: unreadMention(adminHandle) }
    })

    insertActiviteRow(db, {
      module: 'automatisations',
      type: 'automatisation',
      id_dossier: auto2.id,
      facets: {
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null
      },
      date_heure: isoAt(addCivilDays(today, -3), 8, 30),
      auteur: 'automatisation',
      objet: auto2.name,
      contenu:
        '### Vacance longue\n\n- **6 logements** dépassent 45 jours de vacance.\n- 2 bons de travaux peinture/électricité présentent un retard sur leur fin théorique.',
      details: null
    })
  }

  // 1 collecte publiée + soumission visible dans la timeline
  const intake = createIntake(adminEmail, {
    name: 'Enquête satisfaction après travaux',
    description:
      'Recueil rapide de la satisfaction locataire suite à une intervention prestataire.',
    tableName: 'satisfaction_travaux',
    publishToKnowledge: false,
    mentions: [emailOf(SOPHIE), emailOf(THOMAS)],
    config: {
      form: {
        title: 'Votre avis suite à l’intervention dans votre logement',
        description:
          'Ce questionnaire prend moins de 2 minutes et nous aide à suivre nos prestataires.',
        fields: [
          {
            type: 'single_choice',
            label: 'Qualité globale de l’intervention',
            required: true,
            display: 'radio',
            options: ['Très satisfait', 'Satisfait', 'Peu satisfait', 'Insatisfait']
          },
          {
            type: 'checkbox',
            label: 'Le rendez-vous initial a été respecté'
          },
          {
            type: 'long_text',
            label: 'Commentaire libre'
          }
        ]
      },
      access: { passwords: [], sessionMinutes: 15 },
      notifications: { frequency: 'immediate' }
    }
  })
  publishIntake(intake.id, { email: adminEmail, isAdministrator: true })

  {
    using db = openDatastore()
    insertActiviteRow(db, {
      module: 'collectes',
      type: 'collecte',
      id_dossier: intake.id,
      facets: {
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null
      },
      date_heure: isoAt(addCivilDays(today, -2), 16, 15),
      auteur: 'locataire',
      objet: intake.name,
      contenu: 'Intervention rapide et propre, technicien très ponctuel.',
      details: {
        valeurs: {
          qualite_globale_de_l_intervention: 'Très satisfait',
          le_rendez_vous_initial_a_ete_respecte: true
        }
      }
    })
  }

  // 2 campagnes (bulk_operations + activités campagne)
  const bulk1 = createBulkOperation(adminEmail, {
    name: 'Pré-relance loyers R0 (RCS + e-mail)',
    description: 'Relance amiable mensuelle des soldes supérieurs à 150 €.',
    reportsToKeep: 10,
    definition: {
      source: 'ecritures_locataires',
      bucketId: 'Recouvrement amiable',
      notifyManager: true,
      requiredBuckets: ['Non traités', 'Recouvrement amiable'],
      requiredActions: [],
      requiredTags: [],
      excludedTags: ['Décès'],
      amountRange: { from: '150' },
      delivery: {
        kind: 'fallback',
        steps: [
          {
            medium: 'rcs',
            action: 'Envoyer un RCS de relance',
            body: 'Bonjour, votre compte Pierre Habitat présente un solde à régulariser.',
            placeholderBindings: {}
          },
          {
            medium: 'email',
            action: 'Envoyer un e-mail de relance',
            subject: 'Votre compte locataire Pierre Habitat',
            body: 'Bonjour, nous vous invitons à régulariser votre solde ou à nous contacter.',
            placeholderBindings: {}
          }
        ]
      }
    }
  })

  const bulk2 = createBulkOperation(adminEmail, {
    name: 'Relance précontentieux R2 (e-mail)',
    description:
      'Seconde relance avant transmission contentieux pour les impayés supérieurs à 600 €.',
    reportsToKeep: 10,
    definition: {
      source: 'ecritures_locataires',
      bucketId: 'Précontentieux',
      notifyManager: true,
      requiredBuckets: ['Recouvrement amiable', 'Précontentieux'],
      requiredActions: [],
      requiredTags: [],
      excludedTags: ['Décès'],
      amountRange: { from: '600' },
      delivery: {
        kind: 'fallback',
        steps: [
          {
            medium: 'email',
            action: 'Envoyer la mise en demeure R2',
            subject: 'Relance impayé — action requise sur votre bail Pierre Habitat',
            body: 'Bonjour, malgré notre précédente relance, votre compte locataire reste débiteur.',
            placeholderBindings: {}
          }
        ]
      }
    }
  })

  {
    using db = openDatastore()
    insertActiviteRow(db, {
      module: 'campagnes',
      type: 'campagne',
      id_dossier: bulk1.id,
      facets: {
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null
      },
      date_heure: isoAt(addCivilDays(today, -5), 9, 0),
      auteur: CLAIRE,
      statut: 'reussi',
      objet: bulk1.name,
      contenu: null,
      details: {
        source: 'ecritures_locataires',
        mode: 'envoi',
        totaux: { total: 48, reussis: 46, sans_canal: 2, echecs: 0 }
      }
    })

    insertActiviteRow(db, {
      module: 'campagnes',
      type: 'campagne',
      id_dossier: bulk2.id,
      facets: {
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null
      },
      date_heure: isoAt(addCivilDays(today, -10), 10, 0),
      auteur: JULIEN,
      statut: 'partiel',
      objet: bulk2.name,
      contenu: null,
      details: {
        source: 'ecritures_locataires',
        mode: 'envoi',
        totaux: { total: 18, reussis: 16, sans_canal: 1, echecs: 1 }
      }
    })
  }
}

export async function seedDemoScenarios(today: string): Promise<{
  adminEmail: string
  adminHandle: string
  collaboratorCount: number
}> {
  const { adminEmail, adminHandle } = await seedTeam()

  {
    using db = openDatastore()
    const { starDebtor, debtorIds } = seedRepayment(db, today, adminHandle)
    const insuranceUnreadIds = await seedInsurance(
      db,
      today,
      adminHandle,
      starDebtor?.id_bail ?? null
    )
    const claimIds = seedTickets(db, today, adminHandle, starDebtor?.id_bail ?? null)
    const relocationIds = seedRelocation(db, today, adminHandle)

    seedAdminTasks(db, today, adminHandle, {
      debtors: debtorIds,
      claims: claimIds,
      relocations: relocationIds,
      insurances: insuranceUnreadIds
    })
  }

  await seedOperations(today, adminEmail, adminHandle)

  return {
    adminEmail,
    adminHandle,
    collaboratorCount: DEMO_COLLABORATORS.length
  }
}
