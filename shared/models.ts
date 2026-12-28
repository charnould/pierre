import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { releaseParts, versionGreater } from './release-tag.ts'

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
  speech: {
    asset: 'model.gguf',
    archive: false,
    files: ['model.gguf']
  }
} as const

export type ModelName = keyof typeof MODEL_SPECS
export const MODEL_NAMES = ['carl', 'mario', 'speech'] as const satisfies readonly ModelName[]

export function isModelName(value: string): value is ModelName {
  return value in MODEL_SPECS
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

export function modelInstalled(name: ModelName, dir: string, tag: string): boolean {
  const stamp = join(dir, 'version')
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8').trim() !== tag) return false
  return modelFilesReady(name, dir)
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
