import type { ActivitiesListResponse } from '@pierre/shared/activities'
import { session } from 'electron'

import { assertHttpUrl } from '../lib/assert-http-url'
import { netFetch } from '../lib/net-fetch'
import { logMainError } from './logging'
import { countUnreadRows } from './notification-badge-poller'

export async function fetchInboxUnreadCount(
  partition: string,
  url: string
): Promise<number | 'unauthorized' | null> {
  try {
    const safeUrl = assertHttpUrl(url)
    const response = await netFetch(`${safeUrl}/activities?inbox=true&unreadOnly=true`, {
      session: session.fromPartition(partition)
    })
    if (response.status === 401) return 'unauthorized'
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
    const body = (await response.json()) as ActivitiesListResponse
    if (!Array.isArray(body.data)) return null
    return countUnreadRows(body.data)
  } catch (error) {
    logMainError('notification-badge-poll', error)
    return null
  }
}
