import { Tokenizer } from '@huggingface/tokenizers'
import type { InferenceSession } from 'onnxruntime-node'

import type {
  CarlReclamationResult,
  CarlRegister,
  CarlResult,
  CarlTravauxResult
} from '../../shared/carl'
import {
  CARL_DIR,
  type CarlConfig,
  type CarlHead,
  type CarlLogits,
  type CarlOntologyIndex,
  DEFAULT_MAX_TOKENS,
  HEADS_BY_REGISTER,
  legalize,
  padBatch,
  unusableResult
} from './carl'
import {
  type FffdTableRaw,
  normalize,
  type PreparedFffdTable,
  prepareFffdTable
} from './carl-normalize'

const THREADS = Math.min(4, navigator.hardwareConcurrency)
const MAX_BATCH_SIZE = 16
const MAX_BATCH_TOKENS = 4096

type OrtModule = typeof import('onnxruntime-node')

type Engine = {
  ort: OrtModule
  config: CarlConfig
  ontology: CarlOntologyIndex
  fffd: PreparedFffdTable
  tokenizer: Tokenizer
  padId: number
  maxTokens: number
  session: InferenceSession
  supportsDynamicBatch: boolean
}

let loading: Promise<Engine> | null = null

async function loadEngine(): Promise<Engine> {
  const ort = await import('onnxruntime-node')
  const [config, ontology, rawFffd, tokenizerConfig, tokenizerJson] = await Promise.all([
    Bun.file(`${CARL_DIR}/labels.json`).json() as Promise<CarlConfig>,
    Bun.file(`${CARL_DIR}/ontology.index.json`).json() as Promise<CarlOntologyIndex>,
    Bun.file(`${CARL_DIR}/fffd_table.json`).json() as Promise<FffdTableRaw>,
    Bun.file(`${CARL_DIR}/tokenizer_config.json`).json() as Promise<{ pad_token?: string }>,
    Bun.file(`${CARL_DIR}/tokenizer.json`).json() as Promise<object>
  ])
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig)
  const padToken = tokenizerConfig.pad_token ?? '<pad>'
  const padId = tokenizer.token_to_id(padToken)
  if (padId === undefined) throw new Error(`jeton de padding absent: ${padToken}`)
  const maxTokens = config.max_tokens ?? DEFAULT_MAX_TOKENS
  const session = await ort.InferenceSession.create(`${CARL_DIR}/model.onnx`, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: THREADS,
    interOpNumThreads: 1,
    enableCpuMemArena: true,
    enableMemPattern: false
  })
  return {
    ort,
    config,
    ontology,
    fffd: prepareFffdTable(rawFffd),
    tokenizer,
    padId,
    maxTokens,
    session,
    supportsDynamicBatch: true
  }
}

function engine(): Promise<Engine> {
  loading ??= loadEngine().catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

function encode(ready: Engine, norm: string): number[] {
  return ready.tokenizer.encode(norm, { truncation: true, max_length: ready.maxTokens }).ids
}

async function runBatch(
  ready: Engine,
  sequences: readonly (readonly number[])[],
  registre: CarlRegister
): Promise<CarlResult[]> {
  const { inputIds, attentionMask, batch, seqLen } = padBatch(
    sequences,
    ready.padId,
    ready.maxTokens
  )
  const fetches: CarlHead[] = [...HEADS_BY_REGISTER[registre]]
  const outputs = await ready.session.run(
    {
      input_ids: new ready.ort.Tensor('int64', inputIds, [batch, seqLen]),
      attention_mask: new ready.ort.Tensor('int64', attentionMask, [batch, seqLen])
    },
    fetches
  )

  const headData = fetches.map((name) => {
    const tensor = outputs[name]
    if (!tensor || !(tensor.data instanceof Float32Array)) {
      throw new Error(`sortie ONNX absente: ${name}`)
    }
    return { name, data: tensor.data, stride: tensor.data.length / batch }
  })

  const results = Array.from<CarlResult>({ length: batch })
  for (let b = 0; b < batch; b += 1) {
    const logits: CarlLogits = {}
    for (const { name, data, stride } of headData) {
      logits[name] = data.subarray(b * stride, (b + 1) * stride)
    }
    results[b] = legalize(logits, ready.config, ready.ontology, registre)
  }
  return results
}

export function classify(text: string, registre?: 'reclamation'): Promise<CarlReclamationResult>
export function classify(text: string, registre: 'travaux'): Promise<CarlTravauxResult>
export function classify(text: string, registre: CarlRegister): Promise<CarlResult>
export async function classify(
  text: string,
  registre: CarlRegister = 'reclamation'
): Promise<CarlResult> {
  const ready = await engine()
  const norm = normalize(text, registre, ready.fffd)
  if (!norm) return unusableResult(registre)
  const [result] = await runBatch(ready, [encode(ready, norm)], registre)
  return result!
}

/**
 * Post-normalization deduplicated, length-sorted, token-budgeted micro-batching.
 * Empty normalized inputs short-circuit to `unusableResult` without tokenization or ONNX.
 */
export function classifyBatch(
  texts: readonly string[],
  registre: 'reclamation'
): Promise<CarlReclamationResult[]>
export function classifyBatch(
  texts: readonly string[],
  registre: 'travaux'
): Promise<CarlTravauxResult[]>
export function classifyBatch(
  texts: readonly string[],
  registre: CarlRegister
): Promise<CarlResult[]>
export async function classifyBatch(
  texts: readonly string[],
  registre: CarlRegister
): Promise<CarlResult[]> {
  if (texts.length === 0) return []
  const ready = await engine()
  const results = Array.from<CarlResult>({ length: texts.length })
  const uniqueGroups = new Map<string, number[]>()

  for (let index = 0; index < texts.length; index += 1) {
    const norm = normalize(texts[index] ?? '', registre, ready.fffd)
    if (!norm) {
      results[index] = unusableResult(registre)
      continue
    }
    const indices = uniqueGroups.get(norm)
    if (indices) indices.push(index)
    else uniqueGroups.set(norm, [index])
  }

  if (uniqueGroups.size === 0) return results

  const uniqueItems = [...uniqueGroups.entries()].map(([norm, indices]) => {
    const ids = encode(ready, norm)
    return { indices, ids, seqLen: Math.max(8, ids.length) }
  })

  async function runOne(item: (typeof uniqueItems)[number]): Promise<void> {
    const [output] = await runBatch(ready, [item.ids], registre)
    for (const index of item.indices) results[index] = output!
  }

  if (!ready.supportsDynamicBatch || uniqueItems.length === 1) {
    for (const item of uniqueItems) await runOne(item)
    return results
  }

  uniqueItems.sort((a, b) => a.seqLen - b.seqLen)
  let offset = 0
  while (offset < uniqueItems.length) {
    const slice = [uniqueItems[offset]!]
    offset += 1
    while (offset < uniqueItems.length && slice.length < MAX_BATCH_SIZE) {
      const candidate = uniqueItems[offset]!
      if ((slice.length + 1) * candidate.seqLen > MAX_BATCH_TOKENS) break
      slice.push(candidate)
      offset += 1
    }
    if (!ready.supportsDynamicBatch || slice.length === 1) {
      for (const item of slice) await runOne(item)
      continue
    }
    try {
      const outputs = await runBatch(
        ready,
        slice.map((item) => item.ids),
        registre
      )
      for (let i = 0; i < slice.length; i += 1) {
        const output = outputs[i]!
        for (const index of slice[i]!.indices) results[index] = output
      }
    } catch {
      ready.supportsDynamicBatch = false
      for (const item of slice) await runOne(item)
    }
  }
  return results
}
