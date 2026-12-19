import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'
import {
  type Activity,
  type ActivityPatch,
  isHumanActor,
  loginFromEmail
} from '@/shared/types/activities'

export function activityActorHandle(userLogin: string): string {
  const raw = userLogin.trim().toLowerCase()
  if (!raw) return ''
  if (raw.startsWith('@')) return raw
  return `@${loginFromEmail(raw)}`
}

export function canBoostActivity(
  activity: Pick<Activity, 'author' | 'type'>,
  currentUser: string
): boolean {
  if (!isHumanActor(activity.author)) return false
  const me = activityActorHandle(currentUser)
  return Boolean(me) && activity.author.trim().toLowerCase() !== me
}

export function currentActivityBoost(reaction: string | null | undefined): string | undefined {
  return reaction ?? undefined
}

export function activityBoostPatch(emoji: ActivityBoostEmoji | null): ActivityPatch {
  return { operation: 'setBoost', emoji }
}
