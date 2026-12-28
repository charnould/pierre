import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import type { Channel } from '../../../shared/github-releases.ts'
import {
  finalizeStagedModel,
  installedModelTag,
  MODEL_SPECS,
  modelInstalled,
  type ModelName
} from '../../../shared/models.ts'
import { assetSha256, expectSha256, fetchProductChannel, fetchTo } from './github.ts'
import { CommandFailed, type Context } from './system.ts'

export function modelLabel(name: ModelName): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export type ModelInstall = {
  status: 'current' | 'installed' | 'unchanged' | 'unavailable'
  tag: string
}

async function installModel(ctx: Context, name: ModelName, release: Channel) {
  const spec = MODEL_SPECS[name]
  const parent = join(ctx.runtime.paths.home, 'models')
  const dir = join(parent, name)
  if (modelInstalled(name, dir, release.tag)) return
  mkdirSync(parent, { recursive: true })
  const stage = mkdtempSync(join(parent, `.${name}-`))
  try {
    const file = join(stage, spec.asset)
    const expected = await assetSha256(ctx, release.tag, spec.asset, release)
    await fetchTo(ctx, spec.asset, file, release.tag)
    await expectSha256(spec.asset, file, expected)
    try {
      await finalizeStagedModel(name, stage, dir, release.tag)
    } catch (error) {
      const message = error instanceof Error ? error.message.trim() : ''
      throw new CommandFailed(1, message || `L'archive de ${release.tag} est illisible.`)
    }
  } catch (error) {
    rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

export async function ensureLatestModel(ctx: Context, name: ModelName): Promise<ModelInstall> {
  const dir = join(ctx.runtime.paths.home, 'models', name)
  const release = await fetchProductChannel(ctx, name)
  if (!release) {
    const tag = installedModelTag(name, dir)
    return { status: tag ? 'unchanged' : 'unavailable', tag }
  }
  if (modelInstalled(name, dir, release.tag)) return { status: 'current', tag: release.tag }
  await installModel(ctx, name, release)
  return { status: 'installed', tag: release.tag }
}
