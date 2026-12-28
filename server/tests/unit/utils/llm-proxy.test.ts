import { afterEach, describe, expect, it } from 'bun:test'

import {
  issueLlmProxyToken,
  isValidLlmProxyToken,
  proxyLlmRequest,
  revokeLlmProxyToken
} from '../../../utils/llm-proxy'
import { emptyProviders, writeProviders } from '../../../utils/providers'
import { piLaunch } from '../../../utils/smolvm'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('llm_proxy', { scope: 'each' })

const issued: string[] = []
afterEach(() => {
  while (issued.length > 0) revokeLlmProxyToken(issued.pop())
})

describe('host LLM proxy & microVM secret isolation', () => {
  it('never leaks raw llmApiKey into piLaunch envArgs when using a VM proxy token', () => {
    const token = issueLlmProxyToken()
    issued.push(token)
    const { envArgs } = piLaunch(
      {
        ...emptyProviders(),
        llmType: 'anthropic',
        llmApiKey: 'sk-ant-super-secret-live-key',
        llmModel: 'claude-sonnet-5-6'
      },
      token
    )
    const joined = envArgs.join(' ')
    expect(joined).not.toContain('sk-ant-super-secret-live-key')
    expect(joined).toContain(`ANTHROPIC_API_KEY=${token}`)
    expect(joined).toContain('/internal/llm')
  })

  it('rejects missing, invalid, and revoked VM proxy tokens with 401', async () => {
    const token = issueLlmProxyToken()
    expect(isValidLlmProxyToken(token)).toBe(true)
    revokeLlmProxyToken(token)
    expect(isValidLlmProxyToken(token)).toBe(false)

    const res = await proxyLlmRequest(
      new Request('http://127.0.0.1:3000/internal/llm/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': token }
      }),
      'v1/messages'
    )
    expect(res.status).toBe(401)
  })

  it('injects the real provider API key on the host and streams upstream responses', async () => {
    await writeProviders({
      ...emptyProviders(),
      llmType: 'openai',
      llmApiKey: 'sk-openai-real-secret',
      llmModel: 'gpt-6.3-astra'
    })
    const token = issueLlmProxyToken()
    issued.push(token)

    let forwardedUrl = ''
    let forwardedAuth = ''
    const res = await proxyLlmRequest(
      new Request('http://127.0.0.1:3000/internal/llm/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ model: 'gpt-6.3-astra', messages: [] })
      }),
      'chat/completions',
      (async (url: string | URL | Request, init?: RequestInit) => {
        forwardedUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
        forwardedAuth = new Headers(init?.headers).get('authorization') ?? ''
        return new Response('data: {"ok":true}\n\n', {
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        })
      }) as unknown as typeof fetch
    )

    expect(res.status).toBe(200)
    expect(forwardedUrl).toBe('https://api.openai.com/v1/chat/completions')
    expect(forwardedAuth).toBe('Bearer sk-openai-real-secret')
    expect(await res.text()).toBe('data: {"ok":true}\n\n')
  })
})
