import { Database } from 'bun:sqlite'

import { caseStatesCte, parseDetails } from './rows'

export type RepaymentActivityState = {
  bucket: string | null
  derniere_action_realisee: string | null
  date_derniere_action_realisee: string | null
  gestionnaire: string | null
  referents: string[]
  tags: string[]
}

function parseStringArray(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
      : []
  } catch {
    return []
  }
}

function emptyState(): RepaymentActivityState {
  return {
    bucket: null,
    derniere_action_realisee: null,
    date_derniere_action_realisee: null,
    gestionnaire: null,
    referents: [],
    tags: []
  }
}

export function latestRepaymentStates(
  db: Database,
  bailIds: string[]
): Map<string, RepaymentActivityState> {
  const result = new Map<string, RepaymentActivityState>()
  const ids = [...new Set(bailIds.filter(Boolean))]
  if (ids.length === 0) return result

  const latestDates = new Map<string, string>()
  function recordAction(idBail: string, label: string, date: string) {
    const prev = latestDates.get(idBail)
    if (prev && date <= prev) return
    const state = result.get(idBail) ?? emptyState()
    state.derniere_action_realisee = label
    state.date_derniere_action_realisee = date
    latestDates.set(idBail, date)
    result.set(idBail, state)
  }

  const chunkSize = 400
  for (let offset = 0; offset < ids.length; offset += chunkSize) {
    const chunk = ids.slice(offset, offset + chunkSize)
    const placeholders = chunk.map(() => '?').join(', ')

    const caseRows = db
      .query<
        {
          id_dossier: string
          etape: string | null
          referents: string | null
          etiquettes: string | null
        },
        string[]
      >(
        `WITH ${caseStatesCte('impayes', 'case_states', placeholders)}
         SELECT id_dossier, etape, referents, etiquettes
         FROM case_states`
      )
      .all(...chunk)

    for (const row of caseRows) {
      const referents = parseStringArray(row.referents)
      result.set(row.id_dossier, {
        bucket: row.etape ?? null,
        derniere_action_realisee: null,
        date_derniere_action_realisee: null,
        gestionnaire: referents[0] ?? null,
        referents,
        tags: parseStringArray(row.etiquettes)
      })
    }

    const actionRows = db
      .query<
        {
          id_dossier: string
          type: string
          date_heure: string
          objet: string | null
          details: string | null
        },
        string[]
      >(
        `SELECT id_dossier, type, date_heure, objet, details
         FROM activites
         WHERE module = 'impayes'
           AND id_dossier IN (${placeholders})
           AND (
             (type = 'tache' AND statut = 'termine')
             OR (type = 'message_sortant' AND statut != 'impossible')
             OR type = 'dossier_impayes'
           )
         ORDER BY date_heure DESC, id_activite DESC`
      )
      .all(...chunk)

    for (const row of actionRows) {
      if (row.type === 'tache') {
        const label = row.objet?.trim()
        if (label) recordAction(row.id_dossier, label, row.date_heure)
        continue
      }
      if (row.type === 'message_sortant') {
        const details = row.details ? parseDetails('message_sortant', row.details) : null
        const label = details?.action?.trim() || row.objet?.trim()
        if (label) recordAction(row.id_dossier, label, row.date_heure)
        continue
      }
      if (row.type === 'dossier_impayes' && row.details) {
        const details = parseDetails('dossier_impayes', row.details)
        for (const entry of details.chronologie ?? []) {
          recordAction(row.id_dossier, entry.libelle_action, `${entry.realisee_le}T00:00:00Z`)
        }
      }
    }
  }

  return result
}

export function repaymentActionHistory(db: Database, bailIds: string[]): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>()
  const ids = [...new Set(bailIds.filter(Boolean))]
  if (ids.length === 0) return result
  const placeholders = ids.map(() => '?').join(', ')

  const rows = db
    .query<
      {
        id_dossier: string
        type: string
        objet: string | null
        details: string | null
      },
      string[]
    >(
      `SELECT id_dossier, type, objet, details
       FROM activites
       WHERE module = 'impayes'
         AND id_dossier IN (${placeholders})
         AND (
           (type = 'tache' AND statut = 'termine')
           OR (type = 'message_sortant' AND statut != 'impossible')
           OR type = 'dossier_impayes'
         )`
    )
    .all(...ids)

  function add(idBail: string, label: string | undefined | null) {
    const clean = label?.trim()
    if (!clean) return
    const set = result.get(idBail) ?? new Set<string>()
    set.add(clean)
    result.set(idBail, set)
  }

  for (const row of rows) {
    if (row.type === 'tache') {
      add(row.id_dossier, row.objet)
    } else if (row.type === 'message_sortant') {
      const details = row.details ? parseDetails('message_sortant', row.details) : null
      add(row.id_dossier, details?.action ?? row.objet)
    } else if (row.type === 'dossier_impayes' && row.details) {
      const details = parseDetails('dossier_impayes', row.details)
      for (const entry of details.chronologie ?? []) add(row.id_dossier, entry.libelle_action)
    }
  }

  return result
}
