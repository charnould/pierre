import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

export const MODEL_SPECS = {
  carl: {
    asset: 'model.zip',
    archive: true,
    files: ['model.onnx', 'labels.json', 'tokenizer.json', 'tokenizer_config.json']
  },
  mario: {
    asset: 'model.zip',
    archive: true,
    files: [
      'model.onnx',
      'labels.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'taxonomy.index.json',
      'fffd_table.json'
    ]
  },
  morse: {
    asset: 'model.gguf',
    archive: false,
    files: ['model.gguf']
  }
} as const

export type ModelName = keyof typeof MODEL_SPECS
export const MODEL_NAMES = ['carl', 'mario', 'morse'] as const satisfies readonly ModelName[]

export function isModelName(value: string): value is ModelName {
  return value in MODEL_SPECS
}

export function readModelVersion(dir: string): string {
  try {
    return readFileSync(join(dir, 'version'), 'utf8').trim()
  } catch {
    return ''
  }
}

export function modelFilesReady(name: ModelName, dir: string): boolean {
  return MODEL_SPECS[name].files.every((file) => {
    try {
      return statSync(join(dir, file)).size > 0
    } catch {
      return false
    }
  })
}

export function installedModelTag(name: ModelName, dir: string): string {
  const tag = readModelVersion(dir)
  return tag && modelFilesReady(name, dir) ? tag : ''
}

export function modelInstalled(name: ModelName, dir: string, tag: string): boolean {
  return Boolean(tag) && readModelVersion(dir) === tag && modelFilesReady(name, dir)
}

/** Extracts a downloaded model archive (if needed), validates files, stamps version, and swaps atomically. */
export async function finalizeStagedModel(
  name: ModelName,
  stage: string,
  dir: string,
  tag: string
): Promise<void> {
  const spec = MODEL_SPECS[name]
  if (spec.archive) {
    const file = join(stage, spec.asset)
    try {
      await new Bun.Archive(Bun.file(file)).extract(stage)
    } catch (error) {
      const message = error instanceof Error ? error.message.trim() : ''
      throw new Error(message || `L'archive de ${tag} est illisible.`, { cause: error })
    }
    rmSync(file, { force: true })
    rmSync(join(stage, 'model.sha256'), { force: true })
  }
  for (const required of spec.files) {
    if (!existsSync(join(stage, required))) {
      throw new Error(`L'archive ne contient pas ${required}.`)
    }
  }
  const stamp = join(stage, 'version')
  writeFileSync(stamp, `${tag}\n`)
  chmodSync(stamp, 0o644)

  const previous = `${dir}.previous-${crypto.randomUUID()}`
  const hadCurrent = existsSync(dir)
  if (hadCurrent) renameSync(dir, previous)
  try {
    renameSync(stage, dir)
  } catch (error) {
    if (hadCurrent) renameSync(previous, dir)
    throw error
  }
  if (hadCurrent) rmSync(previous, { recursive: true, force: true })
}
