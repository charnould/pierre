import type { RepaymentCaseFile } from '@pierre/shared/repayment-case-file'

import { formatTimelineCommunicationPlain } from '@/shared/lib/timeline/timeline-communication'
import type { Activity, RepaymentCaseFileActivity } from '@/shared/types/activities'

import type { RepaymentBucketId } from './repayment-bucket'
import {
  getRepaymentBucketMeta,
  isRepaymentBucketId,
  resolveRepaymentBucket
} from './repayment-bucket'
import { canonicalizeRepaymentTags } from './repayment-tags'

export type RepaymentStatusChangeDisplay =
  | {
      champ: 'bucket'
      avant: RepaymentBucketId
      apres: RepaymentBucketId
      avantUnset: false
    }
  | {
      champ: 'gestionnaire'
      avant: string | null
      apres: string
      login: string | null
      avantUnset: boolean
    }

function formatStatusChangeValue(champ: string, value: unknown): string {
  if (value == null || value === '') {
    if (champ === 'gestionnaire') return 'Non renseigné'
    return getRepaymentBucketMeta(resolveRepaymentBucket(undefined)).label
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value !== 'string') return ''

  if (champ === 'bucket' && isRepaymentBucketId(value)) {
    return getRepaymentBucketMeta(value).label
  }
  return value
}

function loginFromIdentity(raw: string): string {
  const trimmed = raw.trim().replace(/^@/, '')
  const at = trimmed.indexOf('@')
  return at > 0 ? trimmed.slice(0, at) : trimmed
}

function capitalizeLogin(raw: string): string {
  const login = loginFromIdentity(raw)
  if (!login) return raw
  return login.charAt(0).toUpperCase() + login.slice(1)
}

export function parseRepaymentStatusChange(row: Activity): RepaymentStatusChangeDisplay | null {
  if (row.type !== 'changement' || row.module !== 'impayes') return null

  if (row.subject === 'etape') {
    const apresRaw = typeof row.details.apres === 'string' ? row.details.apres : null
    if (!apresRaw || !isRepaymentBucketId(apresRaw)) return null
    const avantRaw = typeof row.details.avant === 'string' ? row.details.avant : undefined
    const avant =
      avantRaw && isRepaymentBucketId(avantRaw) ? avantRaw : resolveRepaymentBucket(avantRaw)
    return { champ: 'bucket', avant, apres: apresRaw, avantUnset: false }
  }

  if (row.subject === 'referents') {
    const apres = Array.isArray(row.details.apres)
      ? row.details.apres[0]
      : typeof row.details.apres === 'string'
        ? row.details.apres
        : null
    if (!apres?.trim()) return null
    const avantRaw = Array.isArray(row.details.avant)
      ? row.details.avant[0]
      : typeof row.details.avant === 'string'
        ? row.details.avant
        : null
    const avantUnset = !avantRaw?.trim()
    const handle = apres.trim().toLowerCase()
    return {
      champ: 'gestionnaire',
      avant: avantUnset ? null : avantRaw!.trim().toLowerCase(),
      apres: handle,
      login: loginFromIdentity(handle),
      avantUnset
    }
  }

  return null
}

export type StatusChangeSentencePart =
  | { type: 'text'; text: string }
  | { type: 'person'; identity: string }
  | { type: 'bucket'; id: RepaymentBucketId }

export function statusChangeTimelineSentence(
  change: RepaymentStatusChangeDisplay
): StatusChangeSentencePart[] {
  if (change.champ === 'gestionnaire') {
    const apres = change.login || loginFromIdentity(change.apres)
    if (change.avantUnset || change.avant == null) {
      return [
        { type: 'text', text: 'a affecté le dossier à' },
        { type: 'person', identity: apres }
      ]
    }
    return [
      { type: 'text', text: 'a réaffecté le dossier de' },
      { type: 'person', identity: loginFromIdentity(change.avant) },
      { type: 'text', text: 'à' },
      { type: 'person', identity: apres }
    ]
  }
  return [
    { type: 'text', text: 'a changé la phase de' },
    { type: 'bucket', id: change.avant },
    { type: 'text', text: 'vers' },
    { type: 'bucket', id: change.apres }
  ]
}

export function parseRepaymentStatusChangeComment(row: Activity): string | null {
  if (parseRepaymentStatusChange(row) == null) return null
  const trimmed = row.content?.trim() ?? ''
  return trimmed || null
}

export function formatStatusChangeTimelineSentence(change: RepaymentStatusChangeDisplay): string {
  return statusChangeTimelineSentence(change)
    .map((part) => {
      if (part.type === 'text') return part.text
      if (part.type === 'person') return capitalizeLogin(part.identity)
      return getRepaymentBucketMeta(part.id).label
    })
    .join(' ')
}

/** Les labels de `customization` peuvent déjà porter des guillemets : ne pas les doubler. */
function quote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.includes('«') || trimmed.includes('»')) return trimmed
  return `« ${trimmed} »`
}

export function formatRepaymentStatusChangeText(row: Activity): string | null {
  const change = parseRepaymentStatusChange(row)
  if (!change) return null

  const avant = change.avantUnset
    ? 'Non renseigné'
    : formatStatusChangeValue(change.champ, change.avant)
  const apres = formatStatusChangeValue(change.champ, change.apres)
  return `${quote(avant)} → ${quote(apres)}`
}

/** Newest active case file that still carries its content, or null. */
export function latestCaseFileActivity(rows: Activity[]): RepaymentCaseFileActivity | null {
  let latest: RepaymentCaseFileActivity | null = null
  for (const row of rows) {
    if (row.type !== 'dossier_impayes' || row.status === 'cloture') continue
    if (latest == null || row.id > latest.id) latest = row
  }
  return latest
}

/** Case file restored from the activity, or null when the row does not carry one. */
export function parseRepaymentCaseFile(row: Activity): RepaymentCaseFile | null {
  if (row.type !== 'dossier_impayes') return null
  return row.caseFile
}

export function formatRepaymentActivityBody(row: Activity): string {
  if (row.type === 'message_sortant' && row.status === 'hors_envoi') {
    const action = row.details.action ?? row.subject ?? 'Action de masse'
    return `L’action « ${action} » a été appliquée sans envoi.`
  }
  if (row.type === 'message_sortant' && row.status === 'impossible') {
    return row.details.motif_echec
      ? `Aucun envoi n’a pu être tenté : ${row.details.motif_echec}.`
      : 'Aucun envoi n’a pu être tenté.'
  }

  const statusChange = formatRepaymentStatusChangeText(row)
  if (statusChange) return statusChange

  if (row.type === 'changement' && row.subject === 'etiquettes') {
    const tags = Array.isArray(row.details.apres)
      ? canonicalizeRepaymentTags(row.details.apres)
      : []
    const snapshot = tags.length > 0 ? tags.join(' · ') : 'Aucun tag'
    return row.content ? `${snapshot}\n${row.content}` : snapshot
  }

  if (row.type === 'dossier_impayes') return 'Plan d’apurement'

  const message = formatTimelineCommunicationPlain(row)
  if (message) return message

  if (row.content?.trim()) return row.content.trim()
  if (row.subject?.trim()) return row.subject.trim()
  return row.type
}
