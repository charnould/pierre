#!/usr/bin/env bun
// OTTO — outil ETL, audit, schéma et benchmark Core Data HLM (audit, build, push, pull, demo, schema, bench, update).
// Compilable en exécutable autonome : bun build --compile --no-compile-autoload-dotenv etl/cli.ts --outfile otto

import { resolve } from 'node:path'

import { CORE_DATA_SPEC_RELEASE } from '../shared/core-data'
import { OTTO_SPRITE } from '../shared/sprites'
import {
  createPalette,
  detectTerminal,
  padDisplay,
  renderBanner,
  statusMark,
  type TerminalCapabilities
} from '../shared/terminal-ui'
import { ackActivities, type AckStatus, formatAckReport, parseActivityIds } from './ack'
import { auditBundle, formatReport } from './audit'
import {
  type BenchDeps,
  type BenchMode,
  formatBenchReport,
  formatProgressLine,
  PI_THINKING_LEVELS,
  type PiThinking,
  runBenchmark
} from './bench'
import { buildBundle, formatBuildReport } from './build'
import { isValidCivilDate, isValidLocalDateTime, todayParis } from './dates'
import { generateCoreData, writeCoreData } from './demo'
import { formatSchemaTarget, SCHEMA_TARGETS, type SchemaTarget } from './projections'
import { formatPullReport, pullBundle } from './pull'
import { formatPushReport, pushBundle, type PushDeps } from './push'
import {
  checkPassiveUpdate,
  cleanupOldBinary,
  OTTO_VERSION,
  runUpdate,
  type UpdateDeps
} from './update'

const COMMAND_COLUMN = 8

const COMMANDS: ReadonlyArray<readonly [verb: string, signature: string, description: string]> = [
  [
    'audit',
    '<source> [--strict] [--no-pii] [--json]',
    'Audite la conformité d’un lot (dossier, .zip, .sqlite)'
  ],
  [
    'build',
    '<source> <sortie> [--no-pii] [--date YYYY-MM-DD[THH:MM:SS]] [--json]',
    'Transforme un export brut et publie un lot conforme'
  ],
  [
    'push',
    '<source> <url> [--strict] [--no-pii] [--json]',
    'Audite et pousse un lot ou des annexes (OTTO_TOKEN[_FILE])'
  ],
  [
    'pull',
    '<url> <sortie.sqlite> [--no-documents] [--json]',
    'Synchronise un miroir SQLite atomique et ses pièces validées depuis /otto'
  ],
  [
    'ack',
    '<url> [id ...] [--status envoye|echoue] [--reason <texte>] [--json]',
    'Acquitte les activités ERP transmises (arguments ou stdin)'
  ],
  ['demo', '[sortie] [--date YYYY-MM-DD]', 'Génère le jeu de démonstration Pierre Habitat'],
  [
    'schema',
    `[${SCHEMA_TARGETS.join('|')}]`,
    'Exporte le contrat JSON, Data Package ou le DDL SQL'
  ],
  [
    'bench',
    '[source.sqlite] --model <id> [--readme] [--thinking <niveau>] [--question <Qxx>] [--concurrency <n>] [--json]',
    'Exécute le benchmark IA OTTO-bench (SQLite raw ou + _readme) via Pi'
  ],
  ['update', '[--check]', 'Vérifie et met à jour l’exécutable autonome']
]

function renderHome(terminal: TerminalCapabilities): string {
  const { bold, dim, reset } = createPalette(terminal.colorDepth !== 'none')
  const banner = renderBanner({
    sprite: OTTO_SPRITE,
    lines: [
      `${dim}PIERRE${reset}`,
      `${bold}OTTO${reset}  ${dim}${OTTO_VERSION}${reset}`,
      'ETL, audit, schéma et benchmark',
      `${dim}Core Data HLM v${CORE_DATA_SPEC_RELEASE}${reset}`
    ],
    terminal
  })
  const indent = ' '.repeat(2 + COMMAND_COLUMN)
  const commands = COMMANDS.map(
    ([verb, signature, description]) =>
      `  ${bold}${padDisplay(verb, COMMAND_COLUMN)}${reset}${signature}\n${indent}${dim}${description}${reset}`
  ).join('\n')
  const footer = [
    `  ${bold}--version${reset}  ${dim}Affiche la version (${OTTO_VERSION})${reset}`,
    `  ${dim}Formats : dossier CSV, .zip, .sqlite · Push : OTTO_TOKEN[_FILE] · Codes : 0 ok, 1 non conforme, 2 usage${reset}`
  ].join('\n')
  return `\n${banner}\n\n${commands}\n\n${footer}\n\n`
}

export type CliIo = {
  cwd?: string
  env?: Record<string, string | undefined>
  tty?: boolean
  columns?: number
  stdout: (text: string) => void
  stderr: (text: string) => void
  updateDeps?: UpdateDeps
  pushDeps?: PushDeps
  pullDeps?: PushDeps
  ackDeps?: PushDeps
  stdin?: () => Promise<string>
  benchDeps?: BenchDeps
}

async function notifyIfUpdateAvailable(
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<void> {
  const notice = await checkPassiveUpdate({
    tty,
    env,
    color,
    deps: io.updateDeps
  })
  if (notice) io.stderr(notice)
}

async function runAudit(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let target: string | null = null
  let json = false
  let strict = false
  let noPii = false

  for (const arg of args) {
    if (arg === '--json') {
      json = true
    } else if (arg === '--strict') {
      strict = true
    } else if (arg === '--no-pii') {
      noPii = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (target === null) {
      target = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  if (target === null) {
    throw new Error('Chemin manquant : otto audit <source> [--strict] [--no-pii] [--json]')
  }

  const resolved = resolve(io.cwd ?? process.cwd(), target)
  const report = await auditBundle(resolved, { strict, noPii })
  io.stdout(json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return report.valid ? 0 : 1
}

async function runBuild(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let source: string | null = null
  let output: string | null = null
  let noPii = false
  let json = false
  let date: string | undefined

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--no-pii') {
      noPii = true
    } else if (arg === '--json') {
      json = true
    } else if (arg === '--date') {
      const next = args[++i]
      if (!next) throw new Error('Option --date sans valeur.')
      if (!isValidLocalDateTime(next)) {
        throw new Error(
          `Date invalide pour --date : YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS attendu (« ${next} »).`
        )
      }
      date = next
    } else if (arg.startsWith('--date=')) {
      const value = arg.slice('--date='.length)
      if (!isValidLocalDateTime(value)) {
        throw new Error(
          `Date invalide pour --date : YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS attendu (« ${value} »).`
        )
      }
      date = value
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (source === null) {
      source = arg
    } else if (output === null) {
      output = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  if (source === null || output === null) {
    throw new Error(
      'Arguments manquants : otto build <source> <sortie> [--no-pii] [--date YYYY-MM-DD[THH:MM:SS]] [--json]'
    )
  }

  const cwd = io.cwd ?? process.cwd()
  const resolvedSource = resolve(cwd, source)
  const resolvedOutput = resolve(cwd, output)
  if (resolvedSource === resolvedOutput) {
    throw new Error('La source et la sortie doivent être distinctes.')
  }

  const result = await buildBundle(resolvedSource, resolvedOutput, {
    noPii,
    ...(date !== undefined ? { date } : {})
  })
  io.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatBuildReport(result, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return result.published ? 0 : 1
}

async function runPush(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let source: string | null = null
  let url: string | null = null
  let strict = false
  let noPii = false
  let json = false

  for (const arg of args) {
    if (arg === '--strict') {
      strict = true
    } else if (arg === '--no-pii') {
      noPii = true
    } else if (arg === '--json') {
      json = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (source === null) {
      source = arg
    } else if (url === null) {
      url = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  if (source === null || url === null) {
    throw new Error('Arguments manquants : otto push <source> <url> [--strict] [--no-pii] [--json]')
  }

  const resolvedSource = resolve(io.cwd ?? process.cwd(), source)
  const result = await pushBundle(resolvedSource, url, {
    strict,
    noPii,
    env,
    deps: io.pushDeps
  })
  io.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatPushReport(result, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return result.pushed ? 0 : 1
}

async function runPull(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let url: string | null = null
  let output: string | null = null
  let noDocuments = false
  let json = false

  for (const arg of args) {
    if (arg === '--no-documents') {
      noDocuments = true
    } else if (arg === '--json') {
      json = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (url === null) {
      url = arg
    } else if (output === null) {
      output = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  if (url === null || output === null) {
    throw new Error(
      'Arguments manquants : otto pull <url> <sortie.sqlite> [--no-documents] [--json]'
    )
  }

  const resolvedOutput = resolve(io.cwd ?? process.cwd(), output)
  const result = await pullBundle(url, resolvedOutput, {
    noDocuments,
    env,
    deps: io.pullDeps ?? io.pushDeps
  })
  io.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatPullReport(result, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return 0
}

async function runAck(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let url: string | null = null
  const rawIdTokens: string[] = []
  let status: AckStatus = 'envoye'
  let reason: string | undefined
  let json = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--json') {
      json = true
    } else if (arg === '--status' || arg.startsWith('--status=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--status')
      i = nextIdx
      if (raw !== 'envoye' && raw !== 'echoue') {
        throw new Error(`Statut invalide pour --status : « ${raw} » (attendu : envoye ou echoue).`)
      }
      status = raw
    } else if (arg === '--reason' || arg.startsWith('--reason=')) {
      ;[reason, i] = readOptValue(args, i, '--reason')
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (url === null) {
      url = arg
    } else {
      rawIdTokens.push(arg)
    }
  }

  if (url === null) {
    throw new Error(
      'URL manquante : otto ack <url> [id ...] [--status envoye|echoue] [--reason <texte>] [--json]'
    )
  }

  let ids: number[]
  if (rawIdTokens.length > 0) {
    ids = parseActivityIds(rawIdTokens.join(' '))
  } else if (io.stdin) {
    ids = parseActivityIds(await io.stdin())
  } else if (!process.stdin.isTTY) {
    ids = parseActivityIds(await Bun.stdin.text())
  } else {
    ids = []
  }

  const result = await ackActivities(url, ids, {
    status,
    ...(reason !== undefined ? { reason } : {}),
    env,
    deps: io.ackDeps ?? io.pushDeps
  })
  io.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatAckReport(result, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return 0
}

async function runDemo(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let output: string | null = null
  let date = todayParis()

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--date') {
      const next = args[++i]
      if (!next) throw new Error('Option --date sans valeur.')
      if (!isValidCivilDate(next)) {
        throw new Error(`Date invalide pour --date : YYYY-MM-DD attendu (« ${next} »).`)
      }
      date = next
    } else if (arg.startsWith('--date=')) {
      const value = arg.slice('--date='.length)
      if (!isValidCivilDate(value)) {
        throw new Error(`Date invalide pour --date : YYYY-MM-DD attendu (« ${value} »).`)
      }
      date = value
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (output === null) {
      output = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  const resolved = resolve(io.cwd ?? process.cwd(), output ?? 'core-data-hlm.zip')
  const data = generateCoreData(date)
  await writeCoreData(resolved, data)

  const housings = data.patrimoine.filter((row) => row['nature_du_lot'] === 'logement').length
  const vacants = data.patrimoine.filter(
    (row) =>
      row['nature_du_lot'] === 'logement' &&
      row['statut_patrimonial'] === 'en_exploitation' &&
      row['id_bail_occupant'] === ''
  ).length
  const p = createPalette(color)
  io.stdout(`  ${statusMark(p, 'ok')}  ${resolved}\n`)
  io.stdout(
    `     ${p.dim}${date} · ${data.patrimoine.length} lots (${housings} logements, ${vacants} vacants) · ${data.baux.length} baux · ${data.communes.length} communes · ${data.ecritures_locataires.length} écritures · ${data.reclamations.length} réclamations · ${data.candidatures.length} candidatures · ${data.prestations_travaux.length} prestations${p.reset}\n`
  )
  await notifyIfUpdateAvailable(io, env, tty, color)
  return 0
}

function runSchema(args: readonly string[], io: CliIo): number {
  let target: SchemaTarget | null = null

  for (const arg of args) {
    if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    }
    if (target !== null) {
      throw new Error(`Argument en trop : ${arg}`)
    }
    if (!(SCHEMA_TARGETS as readonly string[]).includes(arg)) {
      throw new Error(
        `Projection de schéma inconnue : « ${arg} » (attendu : ${SCHEMA_TARGETS.join(', ')}).`
      )
    }
    target = arg as SchemaTarget
  }

  io.stdout(formatSchemaTarget(target ?? 'core'))
  return 0
}

function readOptValue(args: readonly string[], index: number, flag: string): [string, number] {
  const arg = args[index]!
  if (arg === flag) {
    const next = args[index + 1]
    if (!next) throw new Error(`Option ${flag} sans valeur.`)
    return [next, index + 1]
  }
  const value = arg.slice(flag.length + 1)
  if (!value) throw new Error(`Option ${flag} sans valeur.`)
  return [value, index]
}

async function runBench(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  tty: boolean,
  color: boolean
): Promise<number> {
  let source: string | null = null
  let model: string | undefined
  let thinking: PiThinking | undefined
  let mode: BenchMode = 'raw'
  let question: string | undefined
  let concurrency: number | undefined
  let json = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--json') {
      json = true
    } else if (arg === '--readme') {
      mode = 'readme'
    } else if (arg === '--model' || arg.startsWith('--model=')) {
      ;[model, i] = readOptValue(args, i, '--model')
    } else if (arg === '--thinking' || arg.startsWith('--thinking=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--thinking')
      i = nextIdx
      if (!(PI_THINKING_LEVELS as readonly string[]).includes(raw)) {
        throw new Error(
          `Niveau --thinking invalide : « ${raw} » (attendu : ${PI_THINKING_LEVELS.join(', ')}).`
        )
      }
      thinking = raw as PiThinking
    } else if (arg === '--question' || arg.startsWith('--question=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--question')
      i = nextIdx
      question = raw.toUpperCase()
    } else if (arg === '--concurrency' || arg.startsWith('--concurrency=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--concurrency')
      i = nextIdx
      const parsed = Number(raw)
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`Valeur invalide pour --concurrency : entier >= 1 attendu (« ${raw} »).`)
      }
      concurrency = parsed
    } else if (arg.startsWith('-')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else if (source === null) {
      source = arg
    } else {
      throw new Error(`Argument en trop : ${arg}`)
    }
  }

  if (!model) {
    throw new Error(
      'Option --model requise : otto bench [source.sqlite] --model <id> [--readme] [--thinking <niveau>] [--question <Qxx>] [--concurrency <n>] [--json]'
    )
  }

  const resolvedSource = source !== null ? resolve(io.cwd ?? process.cwd(), source) : undefined
  const report = await runBenchmark({
    model,
    mode,
    env,
    ...(resolvedSource !== undefined ? { source: resolvedSource } : {}),
    ...(thinking !== undefined ? { thinking } : {}),
    ...(question !== undefined ? { question } : {}),
    ...(concurrency !== undefined ? { concurrency } : {}),
    ...(io.benchDeps ? { deps: io.benchDeps } : {}),
    ...(!json
      ? {
          onProgress: (outcome) => {
            io.stderr(formatProgressLine(outcome, { color }))
          }
        }
      : {})
  })

  io.stdout(json ? `${JSON.stringify(report, null, 2)}\n` : formatBenchReport(report, { color }))
  if (!json) await notifyIfUpdateAvailable(io, env, tty, color)
  return 0
}

async function runUpdateCmd(
  args: readonly string[],
  io: CliIo,
  env: Record<string, string | undefined>,
  color: boolean
): Promise<number> {
  let checkOnly = false
  for (const arg of args) {
    if (arg === '--check') {
      checkOnly = true
    } else {
      throw new Error(`Option ou argument inconnu : ${arg}`)
    }
  }
  return runUpdate({
    checkOnly,
    color,
    env,
    stdout: io.stdout,
    stderr: io.stderr,
    deps: io.updateDeps
  })
}

export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  const env = io.env ?? Bun.env
  const tty = io.tty ?? false
  const columns = io.columns ?? Number(env['COLUMNS'] || 80)
  const terminal = detectTerminal(env, tty, columns)
  const color = terminal.colorDepth !== 'none'
  const palette = createPalette(color)

  const [command, ...rest] = argv
  if (!command) {
    io.stdout(renderHome(terminal))
    return 0
  }
  if (command === '-v' || command === '--version') {
    io.stdout(`${OTTO_VERSION}\n`)
    await notifyIfUpdateAvailable(io, env, tty, color)
    return 0
  }

  try {
    if (command === 'audit') return await runAudit(rest, io, env, tty, color)
    if (command === 'build') return await runBuild(rest, io, env, tty, color)
    if (command === 'push') return await runPush(rest, io, env, tty, color)
    if (command === 'pull') return await runPull(rest, io, env, tty, color)
    if (command === 'ack') return await runAck(rest, io, env, tty, color)
    if (command === 'demo') return await runDemo(rest, io, env, tty, color)
    if (command === 'schema') return runSchema(rest, io)
    if (command === 'bench') return await runBench(rest, io, env, tty, color)
    if (command === 'update') return await runUpdateCmd(rest, io, env, color)
    io.stderr(`  ${statusMark(palette, 'bad')}  Commande inconnue : ${command}\n`)
    io.stderr(`     ${palette.dim}Lancer « otto » pour voir les commandes.${palette.reset}\n`)
    return 2
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    io.stderr(`  ${statusMark(palette, 'bad')}  ${message}\n`)
    return 2
  }
}

if (import.meta.main) {
  cleanupOldBinary()
  const code = await runCli(Bun.argv.slice(2), {
    tty: process.stdout.isTTY,
    columns: Number(Bun.env['COLUMNS'] || process.stdout.columns || 80),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text)
  })
  process.exitCode = code
}
