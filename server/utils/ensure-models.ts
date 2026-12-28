import { mkdirSync, rmSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { fileSha256 } from '../../shared/crypto'
import { type Channel, fetchChannel } from '../../shared/github-releases'
import {
  finalizeStagedModel,
  isModelName,
  MODEL_NAMES,
  MODEL_SPECS,
  modelFilesReady,
  modelInstalled,
  type ModelName
} from '../../shared/models'
import { modelDir } from './paths'

const ARCHIVE = 'https://github.com/charnould/pierre/releases/download'
const SHA256 = /^[a-f0-9]{64}$/

async function installRelease(name: ModelName, dir: string, release: Channel): Promise<void> {
  const spec = MODEL_SPECS[name]
  const digest = release.assets[spec.asset] ?? ''
  if (!SHA256.test(digest)) throw new Error(`Empreinte absente pour ${spec.asset}.`)
  const parent = dirname(dir)
  mkdirSync(parent, { recursive: true })
  const stage = await mkdtemp(join(parent, `.${name}-`))
  try {
    const response = await fetch(`${ARCHIVE}/${release.tag}/${spec.asset}`, {
      headers: { 'user-agent': 'pierre' }
    })
    if (!response.ok) throw new Error(`Téléchargement de ${release.tag} impossible.`)
    const downloaded = join(stage, spec.asset)
    await Bun.write(downloaded, response)
    if ((await fileSha256(downloaded)) !== digest) {
      throw new Error(`Empreinte incorrecte pour ${spec.asset}.`)
    }
    await finalizeStagedModel(name, stage, dir, release.tag)
  } catch (error) {
    rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

export async function ensureModel(name: ModelName, dir = modelDir(name)): Promise<void> {
  let release: Channel | null
  try {
    release = await fetchChannel(name, async (url) => {
      const response = await fetch(url, {
        headers: { 'user-agent': 'pierre' }
      })
      return { status: response.status, body: await response.text() }
    })
  } catch (error) {
    if (!modelFilesReady(name, dir)) throw error
    const message =
      error instanceof Error ? error.message : 'Impossible de lire les releases GitHub.'
    console.warn(`${message} Le modèle ${name} déjà installé est conservé.`)
    return
  }
  if (!release) {
    if (modelFilesReady(name, dir)) return
    throw new Error(`Aucune version de ${name} n'est publiée.`)
  }
  if (modelInstalled(name, dir, release.tag)) return
  console.log(`Téléchargement de ${release.tag}…`)
  await installRelease(name, dir, release)
}

if (import.meta.main) {
  const args = Bun.argv.slice(2)
  const requested: ModelName[] =
    args.length > 0
      ? args.map((arg) => {
          if (!isModelName(arg)) throw new Error(`Modèle inconnu : ${arg}`)
          return arg
        })
      : [...MODEL_NAMES]
  ;(async () => {
    for (const name of requested) await ensureModel(name)
  })().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Les modèles sont indisponibles.')
    process.exit(1)
  })
}
