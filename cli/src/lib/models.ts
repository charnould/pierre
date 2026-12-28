import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

import type { Channel } from '../../../shared/github-releases.ts'
import { MODEL_NAMES, MODEL_SPECS, modelInstalled, type ModelName } from '../../../shared/models.ts'
import { assetSha256, expectSha256, fetchProductChannel, fetchTo } from './github.ts'
import { CommandFailed, type Context } from './system.ts'

export { MODEL_NAMES as CLI_MODELS }

export const CLI_MODEL_META: Record<
  ModelName,
  {
    step: string
    unavailable: string
    failed: string
    installedSubject: string
  }
> = {
  carl: {
    step: 'Carl',
    unavailable: "Aucune version de carl n'est disponible.",
    failed: 'L’installation de carl a échoué.',
    installedSubject: 'Carl'
  },
  mario: {
    step: 'Mario',
    unavailable: "Aucune version de mario n'est disponible.",
    failed: 'L’installation de mario a échoué.',
    installedSubject: 'Mario'
  },
  speech: {
    step: 'Speech',
    unavailable: "Aucune version de dictée vocale n'est disponible.",
    failed: 'L’installation de la dictée vocale a échoué.',
    installedSubject: 'la dictée vocale'
  }
}

export type ModelInstall = {
  status: 'current' | 'installed' | 'unchanged' | 'unavailable'
  tag: string
}

function installedTag(name: ModelName, dir: string): string {
  const stamp = join(dir, 'version')
  if (!existsSync(stamp)) return ''
  const tag = readFileSync(stamp, 'utf8').trim()
  return tag && modelInstalled(name, dir, tag) ? tag : ''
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
    if (spec.archive) {
      try {
        await new Bun.Archive(Bun.file(file)).extract(stage)
      } catch (error) {
        const message = error instanceof Error ? error.message.trim() : ''
        throw new CommandFailed(1, message || `L'archive de ${release.tag} est illisible.`)
      }
      rmSync(file, { force: true })
      rmSync(join(stage, 'model.sha256'), { force: true })
    }
    for (const required of spec.files) {
      if (!existsSync(join(stage, required))) {
        throw new CommandFailed(1, `L'archive ne contient pas ${required}.`)
      }
    }
    const stamp = join(stage, 'version')
    writeFileSync(stamp, `${release.tag}\n`)
    chmodSync(stamp, 0o644)
    const previous = join(parent, `.${name}-previous-${crypto.randomUUID()}`)
    const hadCurrent = existsSync(dir)
    if (hadCurrent) renameSync(dir, previous)
    try {
      renameSync(stage, dir)
    } catch (error) {
      if (hadCurrent) renameSync(previous, dir)
      throw error
    }
    if (hadCurrent) rmSync(previous, { recursive: true, force: true })
  } catch (error) {
    rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

export async function ensureLatestModel(ctx: Context, name: ModelName): Promise<ModelInstall> {
  const dir = join(ctx.runtime.paths.home, 'models', name)
  const release = await fetchProductChannel(ctx, name)
  if (!release) {
    const tag = installedTag(name, dir)
    return { status: tag ? 'unchanged' : 'unavailable', tag }
  }
  if (modelInstalled(name, dir, release.tag)) return { status: 'current', tag: release.tag }
  await installModel(ctx, name, release)
  return { status: 'installed', tag: release.tag }
}
