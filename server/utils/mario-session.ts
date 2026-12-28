import { Tokenizer } from '@huggingface/tokenizers'
import type { InferenceSession } from 'onnxruntime-node'

import {
  decodeLogits,
  DEFAULT_MAX_TOKENS,
  HEADS,
  MARIO_DIR,
  type MarioConfig,
  type MarioHead,
  type MarioResult,
  type MarioTaxonomyIndex,
  padTokens,
  unusableResult
} from './mario'
import {
  type FffdTableRaw,
  normalize,
  type PreparedFffdTable,
  prepareFffdTable
} from './mario-normalize'

const THREADS = Math.min(4, navigator.hardwareConcurrency)
const MAX_BATCH_SIZE = 16
const MAX_BATCH_TOKENS = 4096

type OrtModule = typeof import('onnxruntime-node')

type Engine = {
  ort: OrtModule
  config: MarioConfig
  taxonomy: MarioTaxonomyIndex
  fffd: PreparedFffdTable
  tokenizer: Tokenizer
  padId: number
  eosId: number | undefined
  maxTokens: number
  session: InferenceSession
  supportsDynamicBatch: boolean
}

let loading: Promise<Engine> | null = null

async function loadEngine(): Promise<Engine> {
  const ort = await import('onnxruntime-node')
  const [config, taxonomy, rawFffd, tokenizerConfig, tokenizerJson] = await Promise.all([
    Bun.file(`${MARIO_DIR}/labels.json`).json() as Promise<MarioConfig>,
    Bun.file(`${MARIO_DIR}/taxonomy.index.json`).json() as Promise<MarioTaxonomyIndex>,
    Bun.file(`${MARIO_DIR}/fffd_table.json`).json() as Promise<FffdTableRaw>,
    Bun.file(`${MARIO_DIR}/tokenizer_config.json`).json() as Promise<{
      pad_token?: string
      eos_token?: string
    }>,
    Bun.file(`${MARIO_DIR}/tokenizer.json`).json() as Promise<object>
  ])
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig)
  const padToken = tokenizerConfig.pad_token ?? '<pad>'
  const padId = tokenizer.token_to_id(padToken)
  if (padId === undefined) throw new Error(`jeton de padding absent: ${padToken}`)
  const eosToken = tokenizerConfig.eos_token ?? '<eos>'
  const eosId = tokenizer.token_to_id(eosToken)
  const maxTokens = config.max_tokens ?? DEFAULT_MAX_TOKENS
  const session = await ort.InferenceSession.create(`${MARIO_DIR}/model.onnx`, {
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
    taxonomy,
    fffd: prepareFffdTable(rawFffd),
    tokenizer,
    padId,
    eosId,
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

async function runSingle(ready: Engine, ids: readonly number[]): Promise<MarioResult> {
  const { inputIds, attentionMask } = padTokens(ids, ready.padId, ready.maxTokens, ready.eosId)
  // Pass HEADS as fetches so ONNX Runtime skips materializing unused attn_weights [B, 52, seq].
  const outputs = await ready.session.run(
    {
      input_ids: new ready.ort.Tensor('int64', inputIds, [1, inputIds.length]),
      attention_mask: new ready.ort.Tensor('int64', attentionMask, [1, attentionMask.length])
    },
    [...HEADS]
  )
  const logits = {} as Record<MarioHead, Float32Array>
  for (const name of HEADS) {
    const tensor = outputs[name]
    if (!tensor || !(tensor.data instanceof Float32Array)) {
      throw new Error(`sortie ONNX absente: ${name}`)
    }
    logits[name] = tensor.data
  }
  return decodeLogits(logits, ready.config, ready.taxonomy)
}

async function runMicroBatch(
  ready: Engine,
  sequences: readonly (readonly number[])[]
): Promise<MarioResult[]> {
  const batch = sequences.length
  const rawMax = Math.max(1, ...sequences.map((seq) => Math.min(seq.length, ready.maxTokens)))
  const maxLen = Math.min(ready.maxTokens, Math.max(8, Math.ceil(rawMax / 8) * 8))
  const inputIds = new BigInt64Array(batch * maxLen)
  const attentionMask = new BigInt64Array(batch * maxLen)
  inputIds.fill(BigInt(ready.padId))

  for (let b = 0; b < batch; b += 1) {
    const seq = sequences[b]!
    const offset = b * maxLen
    const len = Math.min(seq.length, maxLen)
    const truncated = seq.length > ready.maxTokens && ready.eosId !== undefined
    const copyLen = truncated ? len - 1 : len
    for (let i = 0; i < copyLen; i += 1) {
      inputIds[offset + i] = BigInt(seq[i] ?? ready.padId)
      attentionMask[offset + i] = 1n
    }
    if (truncated) {
      inputIds[offset + len - 1] = BigInt(ready.eosId!)
      attentionMask[offset + len - 1] = 1n
    }
  }

  const outputs = await ready.session.run(
    {
      input_ids: new ready.ort.Tensor('int64', inputIds, [batch, maxLen]),
      attention_mask: new ready.ort.Tensor('int64', attentionMask, [batch, maxLen])
    },
    [...HEADS]
  )

  const headData = HEADS.map((name) => {
    const tensor = outputs[name]
    if (!tensor || !(tensor.data instanceof Float32Array)) {
      throw new Error(`sortie ONNX absente: ${name}`)
    }
    return { name, data: tensor.data, stride: tensor.data.length / batch }
  })

  const results = Array.from<MarioResult>({ length: batch })
  for (let b = 0; b < batch; b += 1) {
    const logits = {} as Record<MarioHead, Float32Array>
    for (const { name, data, stride } of headData) {
      logits[name] = data.subarray(b * stride, (b + 1) * stride)
    }
    results[b] = decodeLogits(logits, ready.config, ready.taxonomy)
  }
  return results
}

export async function classify(text: string): Promise<MarioResult> {
  const ready = await engine()
  const norm = normalize(text, ready.fffd, ready.config.normalization_mode ?? 'N0')
  if (!norm) return unusableResult()
  const encoded = ready.tokenizer.encode(norm)
  return runSingle(ready, encoded.ids)
}

/**
 * Length-sorted, token-budgeted micro-batching for MARIO work orders (up to 2048 tokens).
 * Keeps batch size <= 16 (ONNX export dynamic dim cap is 32) and total padded tokens <= 4096.
 */
export async function classifyBatch(texts: readonly string[]): Promise<MarioResult[]> {
  if (texts.length === 0) return []
  const ready = await engine()
  const mode = ready.config.normalization_mode ?? 'N0'
  const results = Array.from<MarioResult>({ length: texts.length })
  const nonEmpty: Array<{ index: number; ids: number[]; cappedLen: number }> = []

  for (let index = 0; index < texts.length; index += 1) {
    const norm = normalize(texts[index] ?? '', ready.fffd, mode)
    if (!norm) {
      results[index] = unusableResult()
      continue
    }
    const ids = ready.tokenizer.encode(norm).ids
    nonEmpty.push({
      index,
      ids,
      cappedLen: Math.min(ids.length, ready.maxTokens)
    })
  }

  if (nonEmpty.length === 0) return results
  if (!ready.supportsDynamicBatch || nonEmpty.length === 1) {
    for (const item of nonEmpty) results[item.index] = await runSingle(ready, item.ids)
    return results
  }

  nonEmpty.sort((a, b) => a.cappedLen - b.cappedLen)
  let offset = 0
  while (offset < nonEmpty.length) {
    const slice: typeof nonEmpty = [nonEmpty[offset]!]
    offset += 1
    while (offset < nonEmpty.length && slice.length < MAX_BATCH_SIZE) {
      const candidate = nonEmpty[offset]!
      const paddedMax = Math.max(8, Math.ceil(candidate.cappedLen / 8) * 8)
      if ((slice.length + 1) * paddedMax > MAX_BATCH_TOKENS) break
      slice.push(candidate)
      offset += 1
    }
    if (!ready.supportsDynamicBatch || slice.length === 1) {
      for (const item of slice) results[item.index] = await runSingle(ready, item.ids)
      continue
    }
    try {
      const outputs = await runMicroBatch(
        ready,
        slice.map((item) => item.ids)
      )
      for (let i = 0; i < slice.length; i += 1) results[slice[i]!.index] = outputs[i]!
    } catch {
      ready.supportsDynamicBatch = false
      for (const item of slice) results[item.index] = await runSingle(ready, item.ids)
    }
  }
  return results
}
