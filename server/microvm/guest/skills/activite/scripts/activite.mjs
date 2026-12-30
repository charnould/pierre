#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { text as readStreamText } from 'node:stream/consumers'

const BASE_URL = (process.env.PIERRE_URL || 'http://100.96.0.1:3000').replace(/\/+$/, '')
const TOKEN_PATH = process.env.PIERRE_TOKEN_PATH || '/work/.runtime/token'
const TIMEOUT_MS = 15_000
const USAGE = [
  'usage:',
  '  activite note [--module <m> --dossier <ref>] [texte | -]',
  '  activite tache [--module <m> --dossier <ref>] --action "<verbe>" --echeance YYYY-MM-DD [--assigne @login[,@login2]] [--note "<texte>"|-]'
].join('\n')

function isCivilDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  )
}

async function readStdin() {
  if (process.stdin.isTTY) return ''
  return readStreamText(process.stdin)
}

async function parseArgs(args) {
  const subcommand = args[0]
  if (subcommand === 'note') {
    let moduleName = null
    let targetRef = null
    const positionals = []

    for (let i = 1; i < args.length; i += 1) {
      const arg = args[i]
      if (arg === '--module') {
        if (moduleName !== null || i + 1 >= args.length) return null
        const value = args[i + 1].trim()
        if (!value || value.startsWith('--')) return null
        moduleName = value
        i += 1
      } else if (arg === '--dossier') {
        if (targetRef !== null || i + 1 >= args.length) return null
        const value = args[i + 1].trim()
        if (!value || value.startsWith('--')) return null
        targetRef = value
        i += 1
      } else if (arg.startsWith('--')) {
        return null
      } else {
        positionals.push(arg)
      }
    }

    if ((moduleName === null) !== (targetRef === null)) return null
    if (positionals.length > 1) return null

    let raw
    if (positionals.length === 0 || positionals[0] === '-') {
      raw = await readStdin()
    } else {
      raw = positionals[0]
    }
    const content = raw.trim()
    if (!content) return null
    return {
      type: 'note',
      ...(moduleName !== null ? { module: moduleName, targetRef } : {}),
      content
    }
  }

  if (subcommand === 'tache') {
    let moduleName = null
    let targetRef = null
    let subject = null
    let dueOn = null
    let assignees = null
    let content = null

    for (let i = 1; i < args.length; i += 1) {
      const flag = args[i]
      if (i + 1 >= args.length) return null
      const value = args[i + 1]
      i += 1

      if (flag === '--module') {
        if (moduleName !== null || !value.trim() || value.trim().startsWith('--')) return null
        moduleName = value.trim()
      } else if (flag === '--dossier') {
        if (targetRef !== null || !value.trim() || value.trim().startsWith('--')) return null
        targetRef = value.trim()
      } else if (flag === '--action') {
        if (subject !== null || !value.trim()) return null
        subject = value.trim()
      } else if (flag === '--echeance') {
        if (dueOn !== null || !isCivilDate(value.trim())) return null
        dueOn = value.trim()
      } else if (flag === '--assigne') {
        if (assignees !== null) return null
        const list = value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
        if (list.length === 0) return null
        assignees = list
      } else if (flag === '--note') {
        if (content !== null) return null
        const resolved = value === '-' ? (await readStdin()).trim() : value.trim()
        if (!resolved) return null
        content = resolved
      } else {
        return null
      }
    }

    if ((moduleName === null) !== (targetRef === null)) return null
    if (!subject || !dueOn) return null
    return {
      type: 'tache',
      ...(moduleName !== null ? { module: moduleName, targetRef } : {}),
      subject,
      dueOn,
      ...(assignees ? { assignees } : {}),
      ...(content ? { content } : {})
    }
  }

  return null
}

function readToken() {
  try {
    const token = readFileSync(TOKEN_PATH, 'utf8').trim()
    if (!token) throw new Error('jeton vide')
    return token
  } catch {
    console.error('Accès à la publication d’activité non autorisé pour cette session.')
    process.exit(1)
  }
}

async function main() {
  const payload = await parseArgs(process.argv.slice(2))
  if (!payload) {
    console.error(USAGE)
    process.exit(1)
  }

  const token = readToken()
  const endpoint = `${BASE_URL}/activities`

  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    const reason = error instanceof Error ? error.cause : null
    const code = reason && typeof reason === 'object' && 'code' in reason ? reason.code : null
    const base = error instanceof Error ? error.message : String(error)
    const detail = typeof code === 'string' ? `${base} (${code})` : base
    console.error(`Impossible de joindre ${BASE_URL}/activities: ${detail}`)
    process.exit(1)
  }

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    console.error(body?.error?.message || `HTTP ${response.status}`)
    process.exit(1)
  }
  if (!body || typeof body !== 'object') {
    console.error('Réponse activities invalide.')
    process.exit(1)
  }

  process.stdout.write(`${JSON.stringify(body)}\n`)
}

main().catch((cause) => {
  console.error(cause instanceof Error ? cause.message : String(cause))
  process.exit(1)
})
