import { entryRouteKey } from '@cloudflare/nimbus-docs/runtime'

import { getReleaseIndex } from '@/components/changelog/changelog'

export const prerender = true

export async function GET() {
  const { releases } = await getReleaseIndex()
  const items = releases.map((entry) => ({
    slug: entryRouteKey(entry.id),
    title: entry.data.title,
    date: entry.data.date.toISOString().slice(0, 10)
  }))

  return new Response(`${JSON.stringify(items, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  })
}
