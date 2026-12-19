import { getMarkdownPayload } from '@cloudflare/nimbus-docs/agent-endpoints'
import { entryRouteKey } from '@cloudflare/nimbus-docs/runtime'
import type { APIRoute, GetStaticPaths } from 'astro'

import { getReleaseIndex, type Release } from '@/components/changelog/changelog'

export const prerender = true

export const getStaticPaths = (async () => {
  const { releases } = await getReleaseIndex()
  return releases.map((entry) => ({
    params: { slug: entryRouteKey(entry.id) },
    props: { entry }
  }))
}) satisfies GetStaticPaths

export const GET: APIRoute<{ entry: Release }> = async ({ props: { entry }, request }) => {
  const payload = await getMarkdownPayload({
    collection: entry.collection,
    surface: 'markdown',
    reference: {
      collection: entry.collection,
      id: entry.id,
      surface: 'markdown'
    },
    context: { request }
  })
  if (!payload) return new Response('Not found', { status: 404 })

  const body = payload.content.endsWith('\n') ? payload.content : `${payload.content}\n`

  return new Response(body, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' }
  })
}
