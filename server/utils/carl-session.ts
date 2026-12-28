import { Tokenizer } from '@huggingface/tokenizers'
import type { InferenceSession } from 'onnxruntime-node'

import {
  CARL_DIR,
  type CarlLabels,
  decodeLogits,
  HEADS,
  type Mention,
  normalize,
  padTokens
} from './carl'

const THREADS = Math.min(4, navigator.hardwareConcurrency)
const DEFAULT_BATCH_SIZE = 24
const SEQUENCE_LENGTH = 128

type OrtModule = typeof import('onnxruntime-node')

type Engine = {
  ort: OrtModule
  labels: CarlLabels
  tokenizer: Tokenizer
  padId: number
  session: InferenceSession
  supportsDynamicBatch: boolean
}

let loading: Promise<Engine> | null = null

async function loadEngine(): Promise<Engine> {
  const ort = await import('onnxruntime-node')
  const [labels, tokenizerConfig, tokenizerJson] = await Promise.all([
    Bun.file(`${CARL_DIR}/labels.json`).json() as Promise<CarlLabels>,
    Bun.file(`${CARL_DIR}/tokenizer_config.json`).json() as Promise<{
      pad_token?: string
    }>,
    Bun.file(`${CARL_DIR}/tokenizer.json`).json() as Promise<object>
  ])
  const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig)
  const padToken = tokenizerConfig.pad_token ?? '[PAD]'
  const padId = tokenizer.token_to_id(padToken)
  if (padId === undefined) throw new Error(`jeton de padding absent: ${padToken}`)
  const session = await ort.InferenceSession.create(`${CARL_DIR}/model.onnx`, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: THREADS,
    interOpNumThreads: 1,
    enableCpuMemArena: true,
    // The length follows the message, so a fixed memory pattern would miss.
    enableMemPattern: false
  })
  return { ort, labels, tokenizer, padId, session, supportsDynamicBatch: true }
}

function engine(): Promise<Engine> {
  loading ??= loadEngine().catch((error: unknown) => {
    loading = null
    throw error
  })
  return loading
}

async function runSingle(ready: Engine, ids: number[]): Promise<Mention> {
  const { inputIds, attentionMask } = padTokens(ids, ready.padId)
  const outputs = await ready.session.run({
    input_ids: new ready.ort.Tensor('int64', inputIds, [1, inputIds.length]),
    attention_mask: new ready.ort.Tensor('int64', attentionMask, [1, attentionMask.length])
  })
  const logits = HEADS.map((name) => {
    const tensor = outputs[name]
    if (!tensor || !(tensor.data instanceof Float32Array)) {
      throw new Error(`sortie ONNX absente: ${name}`)
    }
    return tensor.data
  })
  return decodeLogits(ready.labels, logits)
}

async function runMicroBatch(ready: Engine, sequences: readonly number[][]): Promise<Mention[]> {
  const batch = sequences.length
  const maxLen = Math.max(1, ...sequences.map((seq) => Math.min(seq.length, SEQUENCE_LENGTH)))
  const inputIds = new BigInt64Array(batch * maxLen)
  const attentionMask = new BigInt64Array(batch * maxLen)
  const padBig = BigInt(ready.padId)
  inputIds.fill(padBig)

  for (let b = 0; b < batch; b++) {
    const seq = sequences[b]!
    const offset = b * maxLen
    const len = Math.min(seq.length, maxLen)
    for (let i = 0; i < len; i++) {
      inputIds[offset + i] = BigInt(seq[i] ?? ready.padId)
      attentionMask[offset + i] = 1n
    }
  }

  const outputs = await ready.session.run({
    input_ids: new ready.ort.Tensor('int64', inputIds, [batch, maxLen]),
    attention_mask: new ready.ort.Tensor('int64', attentionMask, [batch, maxLen])
  })

  const headData = HEADS.map((name) => {
    const tensor = outputs[name]
    if (!tensor || !(tensor.data instanceof Float32Array)) {
      throw new Error(`sortie ONNX absente: ${name}`)
    }
    return { data: tensor.data, stride: tensor.data.length / batch }
  })

  const results = Array.from<Mention>({ length: batch })
  for (let b = 0; b < batch; b++) {
    const logits = headData.map(({ data, stride }) => data.subarray(b * stride, (b + 1) * stride))
    results[b] = decodeLogits(ready.labels, logits)
  }
  return results
}

export async function classify(text: string): Promise<Mention> {
  const ready = await engine()
  const encoded = ready.tokenizer.encode(normalize(text))
  return runSingle(ready, encoded.ids)
}

/**
 * Classifies multiple texts with length-sorted micro-batching so ONNX Runtime
 * runs BLAS/SIMD matrix multiplies across batches instead of batch=1 per row.
 * Falls back cleanly to single-item inference if the model has static batch=1.
 */
export async function classifyBatch(
  texts: readonly string[],
  batchSize: number = DEFAULT_BATCH_SIZE
): Promise<Mention[]> {
  if (texts.length === 0) return []
  const ready = await engine()
  const encoded = texts.map((text, index) => ({
    index,
    ids: ready.tokenizer.encode(normalize(text)).ids
  }))
  const results = Array.from<Mention>({ length: texts.length })
  if (!ready.supportsDynamicBatch || texts.length === 1) {
    for (const item of encoded) results[item.index] = await runSingle(ready, item.ids)
    return results
  }

  // Sort by token length so each micro-batch minimizes padding waste.
  encoded.sort((a, b) => a.ids.length - b.ids.length)
  for (let offset = 0; offset < encoded.length; offset += batchSize) {
    const slice = encoded.slice(offset, offset + batchSize)
    if (!ready.supportsDynamicBatch || slice.length === 1) {
      for (const item of slice) results[item.index] = await runSingle(ready, item.ids)
      continue
    }
    try {
      const mentions = await runMicroBatch(
        ready,
        slice.map((item) => item.ids)
      )
      for (let i = 0; i < slice.length; i++) results[slice[i]!.index] = mentions[i]!
    } catch {
      ready.supportsDynamicBatch = false
      for (const item of slice) results[item.index] = await runSingle(ready, item.ids)
    }
  }
  return results
}
