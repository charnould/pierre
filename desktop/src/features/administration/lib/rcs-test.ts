import { serverApi } from '@/shared/api'
import type { ActivityListItem, ActivityModule } from '@/shared/types/activities'

function channelLine(items: ActivityListItem[], channel: 'rcs' | 'sms'): string | null {
  const sent = items.find((item) => item.type === 'message_sortant' && item.channel === channel)
  if (!sent || sent.type !== 'message_sortant') return null
  const name = channel === 'rcs' ? 'RCS' : 'SMS'
  if (sent.status === 'distribue' || sent.status === 'lu') {
    return `${name} envoyé, webhook ok`
  }
  if (sent.status === 'echoue') {
    return `${name} envoyé, webhook échec`
  }
  return `${name} envoyé`
}

function rcsReply(items: ActivityListItem[]): 'Oui' | 'Non' | null {
  for (const item of items) {
    if (item.type !== 'message_entrant') continue
    if (item.content.includes('« Oui »')) return 'Oui'
    if (item.content.includes('« Non »')) return 'Non'
  }
  return null
}

function rcsTestReport(items: ActivityListItem[]): { text: string; done: boolean } {
  const reply = rcsReply(items)
  const lines = [channelLine(items, 'rcs'), channelLine(items, 'sms')]
  if (reply) lines.push(`Réponse : ${reply}`)
  return { text: lines.filter((line) => line != null).join(' · '), done: reply != null }
}

export async function followRcsTest(params: {
  url: string
  module: ActivityModule
  ref: string
  isCurrent: () => boolean
  onStatus: (text: string) => void
}): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    if (!params.isCurrent()) return
    const listed = await serverApi.getActivities({
      url: params.url,
      module: params.module,
      targetRef: params.ref,
      limit: 20
    })
    const report = rcsTestReport(listed?.data ?? [])
    params.onStatus(report.text || 'RCS envoyé')
    if (report.done) return
  }
  if (!params.isCurrent()) return
  params.onStatus('Aucune réponse reçue')
}
