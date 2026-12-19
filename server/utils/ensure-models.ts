import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { type Channel, fetchChannel } from '../../shared/github-releases'
import {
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

async function sha256(file: string): Promise<string> {
  const hasher = new Bun.CryptoHasher('sha256')
  for await (const chunk of Bun.file(file).stream()) hasher.update(chunk)
  return hasher.digest('hex')
}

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
    if ((await sha256(downloaded)) !== digest) {
      throw new Error(`Empreinte incorrecte pour ${spec.asset}.`)
    }
    if (spec.archive) {
      const unzip = Bun.spawn(['unzip', '-oq', downloaded, '-d', stage], {
        stdout: 'ignore',
        stderr: 'pipe'
      })
      const stderr = await new Response(unzip.stderr).text()
      if ((await unzip.exited) !== 0) {
        throw new Error(stderr.trim() || `L'archive de ${release.tag} est illisible.`)
      }
      rmSync(downloaded, { force: true })
      rmSync(join(stage, 'model.sha256'), { force: true })
    }
    for (const file of spec.files) {
      if (!existsSync(join(stage, file))) {
        throw new Error(`L'archive ne contient pas ${file}.`)
      }
    }
    const stamp = join(stage, 'version')
    writeFileSync(stamp, `${release.tag}\n`)
    chmodSync(stamp, 0o644)

    const previous = `${dir}.previous`
    rmSync(previous, { recursive: true, force: true })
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

export async function ensureModel(name: ModelName, dir = modelDir(name)): Promise<void> {
  let release: Channel | null
  try {
    release = await fetchChannel(name, async (url) => {
      const response = await fetch(url, { headers: { 'user-agent': 'pierre' } })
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
