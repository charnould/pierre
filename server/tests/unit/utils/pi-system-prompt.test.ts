import { describe, expect, it } from 'bun:test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { buildConversationAgentsFile } from '../../../utils/copilot-agent'
import { datastorePaths, SMOLVM_BIN } from '../../../utils/paths'
import { emptyProviders } from '../../../utils/providers'
import {
  buildPiCommand,
  getConversationWorkspacePath,
  guestBaseUrl,
  PI_PACKAGE_PATH,
  PI_SYSTEM_PROMPT_PATH,
  piLaunch,
  providerFingerprint
} from '../../../utils/smolvm'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'

const CONV_ID = '0198f1a0-7b6c-7000-8000-000000000001'
const ORIGINAL_BUN_PORT = Bun.env['BUN_PORT']

const paths = withTestDatastore('pi_system_prompt', {
  scope: 'each',
  afterInit: async (p) => {
    await seedInstanceSetup()
    await mkdir(join(p.knowledge, 'default'), { recursive: true })
  },
  beforeCleanup: () => {
    if (ORIGINAL_BUN_PORT === undefined) delete Bun.env['BUN_PORT']
    else Bun.env['BUN_PORT'] = ORIGINAL_BUN_PORT
  }
})

describe('Pi native system prompt and launch args', () => {
  it('appends the immutable PIERRE prompt, thinking level, and local package to the native Pi command', () => {
    const command = buildPiCommand('vm-test', {
      provider: 'anthropic',
      envArgs: ['-e', 'ANTHROPIC_API_KEY=test'],
      model: 'test-model',
      thinking: 'high'
    })
    expect(command[0]).toBe(SMOLVM_BIN)
    expect(command).toContain('--append-system-prompt')
    expect(command[command.indexOf('--append-system-prompt') + 1]).toBe(PI_SYSTEM_PROMPT_PATH)
    expect(command[command.indexOf('--thinking') + 1]).toBe('high')
    expect(command).toContain('read,bash,edit,write,grep,find,ls,ask_user')
    const piArgs = command.slice(command.indexOf('--') + 1)
    expect(piArgs[piArgs.indexOf('-e') + 1]).toBe(PI_PACKAGE_PATH)
  })

  it('omits ask_user, write, and edit from tools for autonomous runs while keeping the local package', () => {
    const command = buildPiCommand('vm-test', {
      provider: 'anthropic',
      envArgs: ['-e', 'ANTHROPIC_API_KEY=test'],
      model: 'test-model',
      autonomous: true
    })
    expect(command[command.indexOf('--tools') + 1]).toBe('read,bash,grep,find,ls')
    const piArgs = command.slice(command.indexOf('--') + 1)
    expect(piArgs[piArgs.indexOf('-e') + 1]).toBe(PI_PACKAGE_PATH)
  })

  it('injects NODE_COMPILE_CACHE, PIERRE_URL, guestBaseUrl rewrite, and provider env in piLaunch', () => {
    delete Bun.env['BUN_PORT']
    const baseLaunch = piLaunch()
    expect(baseLaunch.envArgs).toContain('NODE_COMPILE_CACHE=/opt/pierre/.node-cache')
    expect(baseLaunch.envArgs).toContain('PIERRE_URL=http://100.96.0.1:3000')

    Bun.env['BUN_PORT'] = '4567'
    expect(piLaunch().envArgs).toContain('PIERRE_URL=http://100.96.0.1:4567')

    expect(guestBaseUrl('http://127.0.0.1:11434/v1/')).toBe('http://host.docker.internal:11434/v1')
    expect(guestBaseUrl('http://localhost:8080/v1')).toBe('http://host.docker.internal:8080/v1')
    expect(guestBaseUrl('http://[::1]:8080/v1')).toBe('http://host.docker.internal:8080/v1')
    expect(guestBaseUrl('http://10.0.1.20:8080/v1/')).toBe('http://10.0.1.20:8080/v1')
    expect(guestBaseUrl('https://api.mistral.ai/v1/')).toBe('https://api.mistral.ai/v1')

    const localCompat = piLaunch({
      ...emptyProviders(),
      llmType: 'openai-compatible',
      llmBaseUrl: 'http://127.0.0.1:11434/v1',
      llmModel: 'qwen3:32b'
    })
    expect(localCompat.provider).toBe('openai-compatible')
    expect(localCompat.envArgs).toContain('PIERRE_WARM_URL=http://host.docker.internal:11434')
    expect(localCompat.envArgs).toContain('PIERRE_LLM_PROVIDER=openai-compatible')
    expect(localCompat.envArgs).toContain(
      'PIERRE_LLM_BASE_URL=http://host.docker.internal:11434/v1'
    )
    expect(localCompat.envArgs).toContain('PIERRE_LLM_MODEL=qwen3:32b')
    expect(localCompat.envArgs.some((arg) => arg.startsWith('PIERRE_LLM_API_KEY='))).toBe(false)
    expect(localCompat.envArgs.some((arg) => arg.startsWith('OPENAI_BASE_URL='))).toBe(false)

    const keyedCompat = piLaunch({
      ...emptyProviders(),
      llmType: 'openai-compatible',
      llmBaseUrl: 'https://api.mistral.ai/v1',
      llmModel: 'mistral-small-latest',
      llmApiKey: 'secret-key'
    })
    expect(keyedCompat.provider).toBe('openai-compatible')
    expect(keyedCompat.envArgs).toContain('PIERRE_WARM_URL=https://api.mistral.ai')
    expect(keyedCompat.envArgs).toContain('PIERRE_LLM_API_KEY=secret-key')

    const anthropicDefault = piLaunch({
      ...emptyProviders(),
      llmType: 'anthropic',
      llmBaseUrl: 'https://api.anthropic.com',
      llmApiKey: 'secret-key'
    })
    expect(anthropicDefault.envArgs).toContain('PIERRE_WARM_URL=https://api.anthropic.com')
    expect(anthropicDefault.envArgs).toContain('ANTHROPIC_API_KEY=secret-key')
    expect(anthropicDefault.envArgs.some((arg) => arg.startsWith('PIERRE_LLM_BASE_URL='))).toBe(
      false
    )

    const anthropicProxy = piLaunch({
      ...emptyProviders(),
      llmType: 'anthropic',
      llmBaseUrl: 'https://proxy.example.org',
      llmApiKey: 'secret-key'
    })
    expect(anthropicProxy.envArgs).toContain('PIERRE_LLM_PROVIDER=anthropic')
    expect(anthropicProxy.envArgs).toContain('PIERRE_LLM_BASE_URL=https://proxy.example.org')
    expect(anthropicProxy.envArgs.some((arg) => arg.startsWith('ANTHROPIC_BASE_URL='))).toBe(false)
  })

  it('computes a sensitive providerFingerprint without leaking the raw API key', () => {
    expect(providerFingerprint(emptyProviders())).toBeNull()

    const secret = 'sk-super-secret-api-key-12345'
    const base = {
      ...emptyProviders(),
      llmType: 'anthropic' as const,
      llmBaseUrl: 'https://api.anthropic.com',
      llmModel: 'claude-sonnet-5-6',
      llmEffort: 'medium',
      llmApiKey: secret
    }
    const fp = providerFingerprint(base)
    expect(fp).toHaveLength(16)
    expect(fp).not.toContain(secret)
    expect(fp).not.toContain('sk-super')

    expect(providerFingerprint({ ...base, llmModel: 'claude-opus-5-6' })).not.toBe(fp)
    expect(providerFingerprint({ ...base, llmEffort: 'high' })).not.toBe(fp)
    expect(providerFingerprint({ ...base, llmApiKey: 'other-key' })).not.toBe(fp)
    expect(
      providerFingerprint({
        ...base,
        llmBaseUrl: 'https://proxy.example.org/v1'
      })
    ).not.toBe(fp)
    expect(providerFingerprint({ ...base, llmType: 'openai' })).not.toBe(fp)
  })

  it('keeps the conversation AGENTS file limited to dynamic context', async () => {
    await buildConversationAgentsFile(CONV_ID, 'default')

    const agents = await Bun.file(
      join(getConversationWorkspacePath('default', CONV_ID), 'AGENTS.md')
    ).text()
    expect(agents).toContain('<session>')
    expect(agents).not.toContain('<environment>')
    expect(agents).not.toContain('Do not install apt')
    expect(agents).not.toContain('<article class="report">')
    expect(datastorePaths().knowledge).toBe(paths.knowledge)
  })

  it('injects the built-in report prompt, automation prompt, and HTML/ECharts reference for report runs only', async () => {
    await mkdir(join(paths.knowledge, 'report'), { recursive: true })
    await buildConversationAgentsFile(CONV_ID, 'report', undefined, 'Analyser les impayés.')

    const agents = await Bun.file(
      join(getConversationWorkspacePath('report', CONV_ID), 'AGENTS.md')
    ).text()
    expect(agents).toContain('Analyser les impayés.')
    expect(agents).toContain('/knowledge/db.sqlite')
    expect(agents).toContain('<article class="report">')
    expect(agents).toContain('data-echarts')
  })
})
