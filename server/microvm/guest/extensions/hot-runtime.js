import { readFileSync } from 'node:fs'

const AGENTS_PATH = '/work/AGENTS.md'

export default function hotRuntimeExtension(pi) {
  const llmBaseUrl = process.env.PIERRE_LLM_BASE_URL
  const llmProvider = process.env.PIERRE_LLM_PROVIDER
  if (llmBaseUrl && llmProvider === 'openai-compatible' && process.env.PIERRE_LLM_MODEL) {
    const id = process.env.PIERRE_LLM_MODEL
    pi.registerProvider('openai-compatible', {
      baseUrl: llmBaseUrl,
      apiKey: process.env.PIERRE_LLM_API_KEY ? '$PIERRE_LLM_API_KEY' : 'local',
      api: 'openai-completions',
      models: [
        {
          id,
          name: id,
          reasoning: false,
          input: ['text', 'image'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128_000,
          maxTokens: 16_384,
          compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            supportsUsageInStreaming: true,
            supportsStrictMode: false,
            supportsLongCacheRetention: false,
            maxTokensField: 'max_tokens'
          }
        }
      ]
    })
  } else if (llmBaseUrl && (llmProvider === 'anthropic' || llmProvider === 'openai')) {
    pi.registerProvider(llmProvider, { baseUrl: llmBaseUrl })
  }

  const warmUrl = process.env.PIERRE_WARM_URL
  if (warmUrl) {
    fetch(warmUrl, { method: 'HEAD', signal: AbortSignal.timeout(5_000) }).catch(() => {})
  }

  let cached = null

  pi.on('before_agent_start', (event) => {
    const files = event.systemPromptOptions?.contextFiles
    if (!Array.isArray(files) || files.some((file) => file?.path === AGENTS_PATH)) return
    if (cached === null) {
      try {
        cached = readFileSync(AGENTS_PATH, 'utf8').replace(/^\uFEFF/, '')
      } catch {
        return
      }
    }
    files.push({ path: AGENTS_PATH, content: cached })
  })
}
