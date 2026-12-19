import {
  type Activity,
  type ActivityModule,
  type CreateActivityBody,
  loginFromEmail
} from '@/shared/types/activities'

import { canonicalizeCaseTags } from './case-workflow-config'

export type CaseAssignment = {
  handle: string | null
  login: string | null
}

const normalizeHandle = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim().toLowerCase()
  if (!trimmed) return null
  if (trimmed.startsWith('@')) return trimmed
  return `@${loginFromEmail(trimmed)}`
}

export function buildCaseAssignmentActivity(params: {
  module: ActivityModule
  ref: string
  user: { login: string; email?: string }
  previousHandles?: readonly string[]
  comment?: string
}): CreateActivityBody | null {
  const login = params.user.login.trim().toLowerCase()
  if (!login) return null
  const handle = login.startsWith('@') ? login : `@${login}`
  const note = params.comment?.trim() || undefined
  return {
    module: params.module,
    targetRef: params.ref,
    type: 'changement',
    field: 'referents',
    after: [handle],
    ...(note ? { content: note } : {})
  }
}

export function deriveCaseAssignment(
  activities: readonly Activity[],
  fallback?: string | null
): CaseAssignment {
  for (const row of activities) {
    if (row.type !== 'changement' || row.subject !== 'referents') continue
    const after = row.details.apres
    const first = Array.isArray(after) ? after[0] : typeof after === 'string' ? after : null
    const handle = normalizeHandle(first)
    return {
      handle,
      login: handle ? handle.slice(1) : null
    }
  }
  const handle = normalizeHandle(fallback)
  return {
    handle,
    login: handle ? handle.slice(1) : null
  }
}

export function buildCaseTagChangeActivity(params: {
  module: ActivityModule
  ref: string
  tags: readonly string[]
  previousTags: readonly string[]
  tagOptions?: readonly string[]
  comment?: string
}): CreateActivityBody | null {
  const options = params.tagOptions ?? [
    ...new Set([...params.previousTags, ...params.tags].map((tag) => tag.trim()).filter(Boolean))
  ]
  const tags = canonicalizeCaseTags(params.tags, options)
  const previousTags = canonicalizeCaseTags(params.previousTags, options)
  if (
    tags.length === previousTags.length &&
    tags.every((tag, index) => tag === previousTags[index])
  ) {
    return null
  }
  const note = params.comment?.trim() || undefined
  return {
    module: params.module,
    targetRef: params.ref,
    type: 'changement',
    field: 'etiquettes',
    after: tags,
    ...(note ? { content: note } : {})
  }
}

export function deriveCaseTags(activities: readonly Activity[]): string[] {
  for (const row of activities) {
    if (row.type !== 'changement' || row.subject !== 'etiquettes') continue
    if (Array.isArray(row.details.apres)) return row.details.apres
  }
  return []
}

export function buildCaseBucketChangeActivity(params: {
  module: ActivityModule
  ref: string
  bucket: string
  previousBucket: string | null
  comment?: string
}): CreateActivityBody | null {
  const bucket = params.bucket.trim()
  if (!bucket || bucket === params.previousBucket) return null
  const note = params.comment?.trim() || undefined
  return {
    module: params.module,
    targetRef: params.ref,
    type: 'changement',
    field: 'etape',
    after: bucket,
    ...(note ? { content: note } : {})
  }
}

export function deriveCaseBucket(
  activities: readonly Activity[],
  fallbackBucket: string,
  isValid: (bucket: string) => boolean = () => true
): string {
  for (const row of activities) {
    if (row.type !== 'changement' || row.subject !== 'etape') continue
    const bucket = typeof row.details.apres === 'string' ? row.details.apres : null
    if (bucket && isValid(bucket)) return bucket
  }
  return fallbackBucket
}
