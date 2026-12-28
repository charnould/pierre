import { describe, expect, test } from 'bun:test'

import { CHANNEL_BASE_URL, channelUrl, fetchChannel, parseChannel } from './github-releases'

const DIGEST = 'a'.repeat(64)

describe('fetchChannel', () => {
  test('lit un canal valide depuis releases/download/channels', async () => {
    let requested = ''
    const channel = await fetchChannel('otto', async (url) => {
      requested = url
      return {
        status: 200,
        body: JSON.stringify({
          tag: 'otto-0.1.0',
          assets: { 'otto-linux-x64': DIGEST }
        })
      }
    })
    expect(requested).toBe(`${CHANNEL_BASE_URL}/otto.json`)
    expect(requested).toBe(channelUrl('otto'))
    expect(channel).toEqual({
      tag: 'otto-0.1.0',
      assets: { 'otto-linux-x64': DIGEST }
    })
  })

  test('retourne null quand le canal est absent (404)', async () => {
    const channel = await fetchChannel('otto', async () => ({
      status: 404,
      body: ''
    }))
    expect(channel).toBeNull()
  })

  test('indique le statut HTTP en cas d’erreur', async () => {
    await expect(fetchChannel('cli', async () => ({ status: 500, body: '' }))).rejects.toThrow(
      'Impossible de lire le canal cli (500).'
    )
  })

  test('refuse un tag d’un autre produit, un JSON cassé ou une empreinte invalide', async () => {
    expect(parseChannel('not-json', 'otto')).toBeNull()
    expect(parseChannel(JSON.stringify({ tag: 'server-1.0.0', assets: {} }), 'otto')).toBeNull()
    expect(
      parseChannel(JSON.stringify({ tag: 'otto-0.1.0-beta.1', assets: {} }), 'otto')
    ).toBeNull()
    expect(
      parseChannel(JSON.stringify({ tag: 'otto-0.1.0', assets: { bin: 'sha256:abc' } }), 'otto')
    ).toBeNull()
    await expect(fetchChannel('server', async () => ({ status: 200, body: 'ok' }))).rejects.toThrow(
      'Le canal server est illisible.'
    )
  })
})
