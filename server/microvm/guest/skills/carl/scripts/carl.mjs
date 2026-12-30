#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { text as readStreamText } from 'node:stream/consumers'

const TIMEOUT_MS = 15_000
const USAGE =
  'usage: carl [--registre reclamation|travaux] "texte" | carl [--registre reclamation|travaux] < entree.txt | carl --batch [--registre reclamation|travaux] [fichier]'

async function classifyOne(endpoint, texte, registre) {
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texte, registre }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    const reason = error instanceof Error ? error.cause : null
    const code = reason && typeof reason === 'object' && 'code' in reason ? reason.code : null
    const base = error instanceof Error ? error.message : String(error)
    const detail = typeof code === 'string' ? `${base} (${code})` : base
    return { ok: false, fatal: true, message: `Impossible de joindre ${endpoint}: ${detail}` }
  }

  const payload = await response.json().catch(() => null)
  if (response.ok) {
    if (payload?.data?.output) return { ok: true, output: payload.data.output }
    return { ok: false, fatal: true, message: 'Réponse CARL invalide.' }
  }

  return {
    ok: false,
    fatal: response.status >= 500 || response.status === 404,
    message: payload?.error?.message || `HTTP ${response.status}`
  }
}

function parseBatch(raw) {
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
        return parsed
      }
    } catch {
      // Not a JSON string array: fall back to one item per line.
    }
  }
  return raw.split(/\r?\n/).filter((line) => line.trim().length > 0)
}

function parseArgs(argv) {
  let batch = false
  let registre = 'reclamation'
  const positional = []

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--batch') {
      batch = true
      continue
    }
    if (arg === '--registre') {
      const next = argv[i + 1]
      if (next !== 'reclamation' && next !== 'travaux') {
        throw new Error(USAGE)
      }
      registre = next
      i += 1
      continue
    }
    if (arg.startsWith('--registre=')) {
      const value = arg.slice('--registre='.length)
      if (value !== 'reclamation' && value !== 'travaux') {
        throw new Error(USAGE)
      }
      registre = value
      continue
    }
    positional.push(arg)
  }
  return { batch, registre, positional }
}

const baseUrl = (process.env.PIERRE_URL || 'http://100.96.0.1:3000').replace(/\/+$/, '')
const endpoint = `${baseUrl}/carl`

try {
  const { batch, registre, positional } = parseArgs(process.argv.slice(2))

  if (batch) {
    if (positional.length > 1) {
      console.error(USAGE)
      process.exit(1)
    }
    const file = positional[0]
    const raw = file && file !== '-' ? readFileSync(file, 'utf8') : await readStreamText(process.stdin)
    for (const texte of parseBatch(raw)) {
      const result = await classifyOne(endpoint, texte, registre)
      if (result.ok) {
        process.stdout.write(`${JSON.stringify({ texte, output: result.output })}\n`)
      } else if (result.fatal) {
        console.error(result.message)
        process.exit(1)
      } else {
        process.stdout.write(`${JSON.stringify({ texte, error: result.message })}\n`)
      }
    }
  } else {
    let texte
    if (positional.length > 0) {
      texte = positional.join(' ')
    } else if (process.stdin.isTTY) {
      console.error(USAGE)
      process.exit(1)
    } else {
      texte = await readStreamText(process.stdin)
    }

    const result = await classifyOne(endpoint, texte, registre)
    if (!result.ok) {
      console.error(result.message)
      process.exit(1)
    }
    process.stdout.write(`${JSON.stringify(result.output)}\n`)
  }
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause))
  process.exit(1)
}
