import { type ActivityModule } from '../../../shared/activities'
import { asciiCompare, isRecord } from '../../../shared/primitives'
import type {
  TimelineCaseTracking,
  TimelineOpenCommunication,
  TimelineOpenTask
} from '../../../shared/timeline'
import {
  type ActivityTimelineRow,
  asText,
  compactObject,
  INBOUND_EXCERPT_MAX,
  parseJsonObject,
  type RankedEvent,
  RECENT_COMM_DAYS,
  subtractDaysTimestamp,
  truncateText
} from './helpers'

// ---------------------------------------------------------------------------
// 4. Activity projection (17 public columns only — ZERO PII, ZERO technique)
// ---------------------------------------------------------------------------

function compactCaseFilePublicDetails(
  row: ActivityTimelineRow,
  details: Record<string, unknown>,
  includeActiveFields: boolean
): Record<string, unknown> {
  const { chronologie: _chronologie, historique_statuts: _history, ...rest } = details
  const cleaned = compactObject(rest)
  if (row.contenu?.trim()) {
    const diag = isRecord(cleaned['diagnostic']) ? { ...cleaned['diagnostic'] } : {}
    diag['observations_bailleur'] = row.contenu.trim()
    cleaned['diagnostic'] = diag
  }
  const history = Array.isArray(details['historique_statuts'])
    ? (details['historique_statuts'] as Array<{
        statut?: string
        date_heure?: string
      }>)
    : []
  const lastHistoryAt = history.at(-1)?.date_heure
  return {
    ...(includeActiveFields && row.statut ? { statut: row.statut } : {}),
    cree_le: history[0]?.date_heure ?? row.date_heure,
    ...(includeActiveFields && lastHistoryAt && lastHistoryAt !== row.date_heure
      ? { modifie_le: lastHistoryAt }
      : {}),
    ...cleaned
  }
}

function lastStatusTimestamp(details: Record<string, unknown>): string | undefined {
  const history = Array.isArray(details['historique_statuts'])
    ? (details['historique_statuts'] as Array<{ date_heure?: unknown }>)
    : []
  const last = history.at(-1)?.date_heure
  return typeof last === 'string' && last.length > 0 ? last : undefined
}

function assignThreadLabels(rows: readonly ActivityTimelineRow[]): Map<number, string> {
  const counts = new Map<number, number>()
  const ordered = [...rows].toSorted(
    (a, b) => asciiCompare(a.date_heure, b.date_heure) || a.id_activite - b.id_activite
  )
  for (const row of ordered) {
    if ((row.type === 'message_sortant' || row.type === 'message_entrant') && row.id_fil !== null) {
      counts.set(row.id_fil, (counts.get(row.id_fil) ?? 0) + 1)
    }
  }
  const labels = new Map<number, string>()
  let seq = 1
  for (const row of ordered) {
    if (
      (row.type === 'message_sortant' || row.type === 'message_entrant') &&
      row.id_fil !== null &&
      (counts.get(row.id_fil) ?? 0) >= 2 &&
      !labels.has(row.id_fil)
    ) {
      labels.set(row.id_fil, `F${seq}`)
      seq += 1
    }
  }
  return labels
}

export function projectActivityRows(input: {
  rows: readonly ActivityTimelineRow[]
  activeCaseFileRow: ActivityTimelineRow | null
  asOf: string
  asOfDate: string
  includeDesktopMeta: boolean
}): {
  events: RankedEvent[]
  openTasks: TimelineOpenTask[]
  openComms: TimelineOpenCommunication[]
  caseTrackingByKey: Map<string, TimelineCaseTracking>
  moratoriumEndDate?: string
} {
  const { rows, activeCaseFileRow, asOf, asOfDate, includeDesktopMeta } = input
  const events: RankedEvent[] = []
  const openTasks: TimelineOpenTask[] = []
  const openComms: TimelineOpenCommunication[] = []
  const caseTrackingByKey = new Map<string, TimelineCaseTracking>()

  // Deduplicate activeCaseFileRow if already inside rows
  const allRows =
    activeCaseFileRow && !rows.some((r) => r.id_activite === activeCaseFileRow.id_activite)
      ? [...rows, activeCaseFileRow]
      : [...rows]

  const orderedAsc = [...allRows].toSorted(
    (a, b) => asciiCompare(a.date_heure, b.date_heure) || a.id_activite - b.id_activite
  )
  const threadLabels = assignThreadLabels(orderedAsc)
  const recentCutoff = subtractDaysTimestamp(asOf, RECENT_COMM_DAYS)

  // Track latest message timestamps per thread for unresolved-failure / unanswered-inbound detection
  const latestNonFailedOutboundByThread = new Map<number, string>()
  const latestOutboundByThread = new Map<number, string>()
  for (const row of orderedAsc) {
    if (row.type !== 'message_sortant' || row.id_fil === null) continue
    const prevOut = latestOutboundByThread.get(row.id_fil)
    if (!prevOut || row.date_heure > prevOut) {
      latestOutboundByThread.set(row.id_fil, row.date_heure)
    }
    if (row.statut !== 'echoue' && row.statut !== 'impossible') {
      const prevOk = latestNonFailedOutboundByThread.get(row.id_fil)
      if (!prevOk || row.date_heure > prevOk) {
        latestNonFailedOutboundByThread.set(row.id_fil, row.date_heure)
      }
    }
  }

  let moratoriumEndDate: string | undefined

  function emitCaseFileChronology(
    row: ActivityTimelineRow,
    details: Record<string, unknown>
  ): void {
    const chronologie = Array.isArray(details['chronologie'])
      ? (details['chronologie'] as Array<{
          realisee_le?: unknown
          libelle_action?: unknown
          commentaire?: unknown
        }>)
      : []
    for (const entry of chronologie) {
      const date = asText(entry.realisee_le)
      const action = asText(entry.libelle_action)
      if (!date || !action || date.slice(0, 10) > asOfDate) continue
      const commentaire = asText(entry.commentaire)
      events.push({
        order: row.id_activite,
        event: {
          date,
          type: 'dossier_impayes.action',
          module: row.module as ActivityModule,
          acteur: row.auteur,
          ref: row.id_dossier,
          action,
          ...(commentaire ? { commentaire } : {})
        }
      })
    }
  }

  for (const row of orderedAsc) {
    const details = parseJsonObject(row.details)
    const module = row.module as ActivityModule
    const desktopId = includeDesktopMeta ? { id_activite: row.id_activite } : {}

    if (row.type === 'changement') {
      // Reconstruct current case tracking (`etape`, `referents`, `etiquettes`) in chronological order
      if (row.objet === 'etape' || row.objet === 'referents' || row.objet === 'etiquettes') {
        const key = `${row.module}\0${row.id_dossier}`
        const current = caseTrackingByKey.get(key) ?? {}
        const apres = details['apres']
        if (row.objet === 'etape') {
          const val = asText(apres)
          if (val) current.etape = val
          else delete current.etape
        } else if (row.objet === 'referents') {
          const list = Array.isArray(apres)
            ? apres.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            : []
          if (list.length > 0) current.referents = list
          else delete current.referents
        } else if (row.objet === 'etiquettes') {
          const list = Array.isArray(apres)
            ? apres.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            : []
          if (list.length > 0) current.etiquettes = list
          else delete current.etiquettes
        }
        caseTrackingByKey.set(key, current)
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'changement',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.objet ? { objet: row.objet } : {}),
          avant: details['avant'] ?? null,
          apres: details['apres'] ?? null,
          ...(row.contenu ? { contenu: row.contenu } : {})
        }
      })
      continue
    }

    if (row.type === 'note') {
      if (row.statut === 'signale') continue
      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'note',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.contenu ? { contenu: row.contenu } : {})
        }
      })
      continue
    }

    if (row.type === 'tache') {
      const assignes = Array.isArray(details['assignes'])
        ? details['assignes'].filter((v): v is string => typeof v === 'string')
        : []
      if (row.statut === 'ouvert') {
        const overdue = row.echeance_le != null && row.echeance_le < asOfDate
        openTasks.push({
          ...desktopId,
          module,
          ref: row.id_dossier,
          objet: row.objet ?? '',
          assignes,
          cree_le: row.date_heure,
          ...(row.echeance_le ? { echeance_le: row.echeance_le } : {}),
          ...(overdue ? { en_retard: true } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {})
        })
      } else {
        const eventType = row.statut === 'ignore' ? 'tache.ignore' : 'tache.termine'
        events.push({
          order: row.id_activite,
          event: {
            date: row.date_heure,
            type: eventType,
            module,
            acteur: row.auteur,
            ref: row.id_dossier,
            ...desktopId,
            ...(row.objet ? { objet: row.objet } : {}),
            ...(assignes.length > 0 ? { assignes } : {}),
            ...(row.echeance_le ? { echeance_le: row.echeance_le } : {}),
            ...(row.contenu ? { contenu: row.contenu } : {}),
            ...(typeof details['resultat'] === 'string' ? { resultat: details['resultat'] } : {}),
            ...(typeof details['motif'] === 'string' ? { motif: details['motif'] } : {})
          }
        })
      }
      continue
    }

    if (row.type === 'dossier_impayes') {
      emitCaseFileChronology(row, details)
      if (row.statut === 'brouillon' || row.statut === 'finalise') {
        const key = `${row.module}\0${row.id_dossier}`
        const current = caseTrackingByKey.get(key) ?? {}
        current.dossier = compactCaseFilePublicDetails(row, details, true)
        caseTrackingByKey.set(key, current)

        const bailPart = isRecord(details['bail']) ? details['bail'] : null
        if (bailPart && bailPart['situation_banque_de_france'] === 'moratoire') {
          const end = asText(bailPart['date_fin_moratoire'])
          if (end) moratoriumEndDate = end
        }
      } else {
        events.push({
          order: row.id_activite,
          event: {
            date: row.date_heure,
            type: 'dossier_impayes.cloture',
            module,
            acteur: row.auteur,
            ref: row.id_dossier,
            ...desktopId,
            ...compactCaseFilePublicDetails(row, details, false)
          }
        })
      }
      continue
    }

    if (row.type === 'message_sortant') {
      const fil = row.id_fil !== null ? threadLabels.get(row.id_fil) : undefined
      const statutLe = lastStatusTimestamp(details)
      const { historique_statuts: _history, ...publicDetails } = details

      if (row.statut === 'soumis' || row.statut === 'envoye') {
        openComms.push({
          etat: 'en_transit',
          date: row.date_heure,
          module,
          ref: row.id_dossier,
          ...(fil ? { fil } : {}),
          canal: row.canal ?? 'email',
          acteur: row.auteur,
          ...(typeof details['action'] === 'string' ? { action: details['action'] } : {})
        })
      } else if (
        (row.statut === 'echoue' || row.statut === 'impossible') &&
        row.date_heure >= recentCutoff
      ) {
        const laterResolved =
          row.id_fil !== null &&
          (latestNonFailedOutboundByThread.get(row.id_fil) ?? '') > row.date_heure
        if (!laterResolved) {
          openComms.push({
            etat: 'echoue_non_resolu',
            date: statutLe ?? row.date_heure,
            module,
            ref: row.id_dossier,
            ...(fil ? { fil } : {}),
            canal: row.canal ?? 'email',
            acteur: row.auteur,
            ...(typeof details['action'] === 'string' ? { action: details['action'] } : {}),
            ...(typeof details['motif_echec'] === 'string'
              ? { motif_echec: details['motif_echec'] }
              : {})
          })
        }
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'message_sortant',
          module,
          ...(fil ? { fil } : {}),
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.canal ? { canal: row.canal } : {}),
          ...(row.statut ? { statut: row.statut } : {}),
          ...(statutLe ? { statut_le: statutLe } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(publicDetails)
        }
      })
      continue
    }

    if (row.type === 'message_entrant') {
      const fil = row.id_fil !== null ? threadLabels.get(row.id_fil) : undefined
      const isAutoReply = details['est_reponse_automatique'] === true
      if (!isAutoReply && row.date_heure >= recentCutoff) {
        const laterReply =
          row.id_fil !== null && (latestOutboundByThread.get(row.id_fil) ?? '') > row.date_heure
        if (!laterReply) {
          openComms.push({
            etat: 'entrant_sans_reponse',
            date: row.date_heure,
            module,
            ref: row.id_dossier,
            ...(fil ? { fil } : {}),
            canal: row.canal ?? 'email',
            acteur: row.auteur,
            ...(row.contenu ? { extrait: truncateText(row.contenu, INBOUND_EXCERPT_MAX) } : {})
          })
        }
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'message_entrant',
          module,
          ...(fil ? { fil } : {}),
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.canal ? { canal: row.canal } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(details)
        }
      })
      continue
    }

    if (row.type === 'attestation_assurance') {
      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'attestation_assurance',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.statut ? { statut: row.statut } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(details)
        }
      })
      continue
    }

    // Other public activity types (collecte, campagne, automatisation)
    events.push({
      order: row.id_activite,
      event: {
        date: row.date_heure,
        type: row.type,
        module,
        acteur: row.auteur,
        ref: row.id_dossier,
        ...desktopId,
        ...(row.canal ? { canal: row.canal } : {}),
        ...(row.statut ? { statut: row.statut } : {}),
        ...(row.objet ? { objet: row.objet } : {}),
        ...(row.contenu ? { contenu: row.contenu } : {}),
        ...compactObject(details)
      }
    })
  }

  openTasks.sort(
    (a, b) =>
      asciiCompare(a.echeance_le ?? '9999-12-31', b.echeance_le ?? '9999-12-31') ||
      asciiCompare(a.cree_le, b.cree_le) ||
      asciiCompare(a.ref, b.ref)
  )
  openComms.sort((a, b) => asciiCompare(a.date, b.date) || asciiCompare(a.ref, b.ref))

  return { events, openTasks, openComms, caseTrackingByKey, moratoriumEndDate }
}
