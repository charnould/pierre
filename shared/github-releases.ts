import { MODEL_NAMES, type ModelName } from './models.ts'
import { releaseParts, versionGreater } from './release-tag.ts'

type ReleaseAsset = { name: string; sha256: string }

export type Release = {
  tag: string
  draft: boolean
  prerelease: boolean
  assets: ReleaseAsset[]
}

export const CHANNEL_PRODUCTS = ['cli', 'otto', 'server', ...MODEL_NAMES] as const
export type ChannelProduct = (typeof CHANNEL_PRODUCTS)[number]

export function isChannelProduct(value: string): value is ChannelProduct {
  return (CHANNEL_PRODUCTS as readonly string[]).includes(value)
}

export type Channel = {
  tag: string
  assets: Record<string, string>
}

export const CHANNEL_BASE_URL = 'https://github.com/charnould/pierre/releases/download/channels'

const SHA256 = /^[a-f0-9]{64}$/
const SEMVER_SUFFIX = /^\d+\.\d+\.\d+$/

export function channelUrl(product: ChannelProduct): string {
  return `${CHANNEL_BASE_URL}/${product}.json`
}

export function parseGitHubRelease(value: unknown): Release | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const tag = record['tag_name']
  if (typeof tag !== 'string' || tag.length === 0) return null
  return {
    tag,
    draft: record['draft'] === true,
    prerelease: record['prerelease'] === true,
    assets: parseAssets(record['assets'])
  }
}

export function parseChannel(body: string, product: ChannelProduct): Channel | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  const tag = record['tag']
  const prefix = `${product}-`
  if (typeof tag !== 'string' || !tag.startsWith(prefix)) return null
  if (!SEMVER_SUFFIX.test(tag.slice(prefix.length))) return null
  const rawAssets = record['assets']
  if (!rawAssets || typeof rawAssets !== 'object' || Array.isArray(rawAssets)) return null
  const assets: Record<string, string> = {}
  for (const [name, digest] of Object.entries(rawAssets as Record<string, unknown>)) {
    if (!name || typeof digest !== 'string' || !SHA256.test(digest)) return null
    assets[name] = digest
  }
  return { tag, assets }
}

export async function fetchChannel(
  product: ChannelProduct,
  load: (url: string) => Promise<{ status: number; body: string }>
): Promise<Channel | null> {
  const response = await load(channelUrl(product))
  if (response.status === 404) return null
  if (response.status !== 200) {
    throw new Error(`Impossible de lire le canal ${product} (${response.status}).`)
  }
  const channel = parseChannel(response.body, product)
  if (!channel) throw new Error(`Le canal ${product} est illisible.`)
  return channel
}

export function latestModelTag(name: ModelName, tags: readonly string[]): string {
  const prefix = `${name}-`
  let best = ''
  for (const tag of tags) {
    if (!tag.startsWith(prefix) || !releaseParts(tag)) continue
    if (!best || versionGreater(tag, best)) best = tag
  }
  return best
}

function parseAssets(value: unknown): ReleaseAsset[] {
  if (!Array.isArray(value)) return []
  const assets: ReleaseAsset[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const name = record['name']
    if (typeof name !== 'string' || name.length === 0) continue
    assets.push({ name, sha256: sha256Digest(record['digest']) })
  }
  return assets
}

function sha256Digest(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('sha256:')) return ''
  const hex = value.slice('sha256:'.length)
  return SHA256.test(hex) ? hex : ''
}
