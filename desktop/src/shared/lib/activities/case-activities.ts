import {
  type Activity,
  type ActivityChangeField,
  type ActivityModule,
  type CreateActivityBody,
  loginFromEmail
} from '@pierre/shared/activities'

import { canonicalizeCaseTags, sameCaseTagSet } from './case-workflow-config'

export type CaseAssignment = { handle: string | null; login: string | null }

type ChangeBase = { module: ActivityModule; ref: string; comment?: string }

function toHandle(v: string | null | undefined): string | null {
  const login = v?.trim() ? loginFromEmail(v) : ''
  return login ? `@${login}` : null
}

function makeChange(
  p: ChangeBase,
  field: ActivityChangeField,
  after: string | string[] | null
): CreateActivityBody {
  return {
    module: p.module,
    targetRef: p.ref,
    type: 'changement',
    field,
    after,
    ...(p.comment?.trim() ? { content: p.comment.trim() } : {})
  }
}

function latestChange(activities: readonly Activity[], subject: string) {
  const row = activities.find((a) => a.type === 'changement' && a.subject === subject)
  return row?.type === 'changement' ? row.details.apres : undefined
}

export function buildCaseAssignmentActivity(
  p: ChangeBase & {
    user: { login: string; email?: string }
    previousHandles?: readonly string[]
  }
): CreateActivityBody | null {
  const handle = toHandle(p.user.login)
  return handle ? makeChange(p, 'referents', [handle]) : null
}

export function deriveCaseAssignment(
  activities: readonly Activity[],
  fallback?: string | null
): CaseAssignment {
  const apres = latestChange(activities, 'referents')
  const raw =
    apres === undefined
      ? fallback
      : Array.isArray(apres)
        ? apres[0]
        : typeof apres === 'string'
          ? apres
          : null
  const handle = toHandle(raw)
  return { handle, login: handle ? handle.slice(1) : null }
}

export function buildCaseTagChangeActivity(
  p: ChangeBase & {
    tags: readonly string[]
    previousTags: readonly string[]
    tagOptions?: readonly string[]
  }
): CreateActivityBody | null {
  const options = p.tagOptions ?? [
    ...new Set([...p.previousTags, ...p.tags].map((t) => t.trim()).filter(Boolean))
  ]
  if (sameCaseTagSet(p.tags, p.previousTags, options)) return null
  return makeChange(p, 'etiquettes', canonicalizeCaseTags(p.tags, options))
}

export function deriveCaseTags(activities: readonly Activity[]): string[] {
  const apres = latestChange(activities, 'etiquettes')
  return Array.isArray(apres) ? apres : []
}

export function buildCaseBucketChangeActivity(
  p: ChangeBase & { bucket: string; previousBucket: string | null }
): CreateActivityBody | null {
  const bucket = p.bucket.trim()
  return bucket && bucket !== p.previousBucket ? makeChange(p, 'etape', bucket) : null
}

export function deriveCaseBucket(
  activities: readonly Activity[],
  fallbackBucket: string,
  isValid: (bucket: string) => boolean = () => true
): string {
  for (const row of activities) {
    if (
      row.type === 'changement' &&
      row.subject === 'etape' &&
      typeof row.details.apres === 'string' &&
      row.details.apres &&
      isValid(row.details.apres)
    ) {
      return row.details.apres
    }
  }
  return fallbackBucket
}
