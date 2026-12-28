import { loginFromEmail, MENTION_HANDLE_RE } from '@pierre/shared/activities'
import type { OrgUser } from '@pierre/shared/users'

import { filterOrgUsersForPicker } from '@/shared/lib/org-user-list-item'
import { resolveOrgUserDisplayName } from '@/shared/lib/org-users-cache'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'

export type MentionSuggestion =
  { kind: 'agent'; handle: string; name: string } | { kind: 'user'; user: OrgUser }

export type MentionTrigger = { start: number; query: string }

export function filterMentionSuggestions(
  users: OrgUser[],
  query: string,
  agent: { handle: string; name: string }
): MentionSuggestion[] {
  const q = query.trim().toLowerCase()
  const hitAgent = !q || agent.handle.includes(q) || agent.name.toLowerCase().includes(q)
  return [
    ...(hitAgent ? [{ kind: 'agent' as const, ...agent }] : []),
    ...filterOrgUsersForPicker(
      users.filter((u) => u.login.toLowerCase() !== agent.handle),
      query
    ).map((user): MentionSuggestion => ({ kind: 'user', user }))
  ].slice(0, 8)
}

export function getMentionTriggerAtCaret(text: string, caret: number): MentionTrigger | null {
  const match = /(^|[\s(,])@([a-z0-9._-]*)$/i.exec(text.slice(0, caret))
  return match ? { start: caret - (match[2]?.length ?? 0) - 1, query: match[2] ?? '' } : null
}

export function insertMentionAt(
  text: string,
  trigger: MentionTrigger,
  login: string,
  caret: number
): { nextText: string; nextCaret: number } {
  const head = `${text.slice(0, trigger.start)}@${login} `
  return { nextText: `${head}${text.slice(caret)}`, nextCaret: head.length }
}

export function replyAuthorMentionSeed(author: string, currentUser: string): string {
  const parsed = parseActivityAuthor(author)
  if (parsed.kind !== 'user' && parsed.kind !== 'unknown') return ''
  const login = loginFromEmail(parsed.id || parsed.label)
  return login && login !== loginFromEmail(currentUser) ? `@${login} ` : ''
}

export function formatMentionDisplay(raw: string): string {
  const id = raw ? parseActivityAuthor(raw).id : ''
  if (!id) return raw
  const login = loginFromEmail(id)
  const fromOrg = resolveOrgUserDisplayName(id)
  if (fromOrg && fromOrg.toLowerCase() !== login && fromOrg.toLowerCase() !== id.toLowerCase()) {
    return fromOrg
  }
  return login ? login.charAt(0).toUpperCase() + login.slice(1) : raw
}

export function splitTextWithMentions(
  text: string
): Array<{ type: 'text' | 'mention'; value: string }> {
  const parts: Array<{ type: 'text' | 'mention'; value: string }> = []
  let last = 0
  for (const m of text.matchAll(MENTION_HANDLE_RE)) {
    const i = m.index ?? 0
    if (i > last) parts.push({ type: 'text', value: text.slice(last, i) })
    parts.push({ type: 'mention', value: m[1] ?? '' })
    last = i + m[0].length
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) })
  return parts.length ? parts : [{ type: 'text', value: text }]
}
