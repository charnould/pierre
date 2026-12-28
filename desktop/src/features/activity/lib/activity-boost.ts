import {
  type Activity,
  type ActivityPatch,
  isHumanActor,
  loginFromEmail
} from '@pierre/shared/activities'

import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'

export function activityActorHandle(login: string) {
  const raw = login.trim().toLowerCase()
  return !raw ? '' : raw.startsWith('@') ? raw : `@${loginFromEmail(raw)}`
}
export function canBoostActivity(a: Pick<Activity, 'author' | 'type'>, user: string) {
  const me = activityActorHandle(user)
  return isHumanActor(a.author) && Boolean(me) && a.author.trim().toLowerCase() !== me
}
export function currentActivityBoost(reaction: string | null | undefined) {
  return reaction ?? undefined
}
export function activityBoostPatch(emoji: ActivityBoostEmoji | null): ActivityPatch {
  return {
    operation: 'setBoost',
    emoji
  }
}
