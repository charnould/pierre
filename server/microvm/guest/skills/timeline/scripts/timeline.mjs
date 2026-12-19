#!/usr/bin/env node
import { readFileSync } from 'node:fs'

const BASE_URL = (process.env.PIERRE_URL || 'http://100.96.0.1:3000').replace(/\/+$/, '')
const TOKEN_PATH = process.env.PIERRE_TIMELINE_TOKEN_PATH || '/work/.pierre-timeline-token'
const TIMEOUT_MS = 15_000
const USAGE = 'usage: timeline <bail|reclamation|lot> <id> [--comptes] [--depuis YYYY-MM-DD]'

const ANCHOR_PARAM = {
  bail: 'id_bail',
  reclamation: 'id_reclamation',
  lot: 'id_lot'
}

function parseArgs(args) {
  if (args.length < 2) return null
  const param = ANCHOR_PARAM[args[0]]
  if (!param) return null
  const id = args[1]?.trim()
  if (!id || id.startsWith('--')) return null

  let includeComptes = false
  let depuis = null

  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--comptes') {
      if (includeComptes) return null
      includeComptes = true
    } else if (arg === '--depuis') {
      if (depuis !== null || i + 1 >= args.length) return null
      const date = args[i + 1]?.trim()
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
      depuis = date
      i += 1
    } else {
      return null
    }
  }

  return { param, id, includeComptes, depuis }
}

function readToken() {
  try {
    const token = readFileSync(TOKEN_PATH, 'utf8').trim()
    if (!token) throw new Error('jeton vide')
    return token
  } catch {
    console.error('Accès à la chronologie non autorisé pour cette session.')
    process.exit(1)
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed) {
    console.error(USAGE)
    process.exit(1)
  }

  const token = readToken()
  const params = new URLSearchParams({
    [parsed.param]: parsed.id,
    comptes: parsed.includeComptes ? '1' : '0'
  })
  if (parsed.depuis) params.set('depuis', parsed.depuis)
  const endpoint = `${BASE_URL}/timeline?${params.toString()}`

  let response
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    const reason = error instanceof Error ? error.cause : null
    const code = reason && typeof reason === 'object' && 'code' in reason ? reason.code : null
    const base = error instanceof Error ? error.message : String(error)
    const detail = typeof code === 'string' ? `${base} (${code})` : base
    console.error(`Impossible de joindre ${BASE_URL}/timeline: ${detail}`)
    process.exit(1)
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    console.error(payload?.error?.message || `HTTP ${response.status}`)
    process.exit(1)
  }
  if (!payload || typeof payload !== 'object') {
    console.error('Réponse timeline invalide.')
    process.exit(1)
  }

  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

main().catch((cause) => {
  console.error(cause instanceof Error ? cause.message : String(cause))
  process.exit(1)
})
