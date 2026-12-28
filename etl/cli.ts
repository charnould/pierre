#!/usr/bin/env bun
// OTTO — outil ETL, audit, schéma et benchmark Core Data HLM (audit, build, push, demo, schema, bench, update).
// Compilable en exécutable autonome : bun build --compile --no-compile-autoload-dotenv etl/cli.ts --outfile otto

import { resolve } from 'node:path'

import { auditBundle, formatReport } from './audit'
import {
  BENCH_FORMATS,
  type BenchDeps,
  type BenchFormat,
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
import { SPEC_RELEASE } from './schema'
import {
  checkPassiveUpdate,
  cleanupOldBinary,
  OTTO_SEMVER,
  OTTO_VERSION,
  runUpdate,
  type UpdateDeps
} from './update'

const USAGE = `otto ${OTTO_SEMVER} — outil ETL, audit, schéma et benchmark Core Data HLM (spec v${SPEC_RELEASE})

Usage :
  otto audit <source> [--strict] [--no-pii] [--json]
  otto build <source> <sortie> [--no-pii] [--date YYYY-MM-DD[THH:MM:SS]] [--json]
  otto push <source> <url> [--strict] [--no-pii] [--json]
  otto pull <url> <sortie> [--tables <a,b>] [--since <iso>] [--no-documents] [--json]
  otto demo [sortie] [--date YYYY-MM-DD]
  otto schema [${SCHEMA_TARGETS.join('|')}]
  otto bench [source] --model <id> [--thinking <niveau>] [--format ${BENCH_FORMATS.join('|')}] [--question <Qxx>] [--concurrency <n>] [--json]
  otto update [--check]
  otto --help | --version

Formats détectés par extension : dossier CSV, archive .zip ou base .sqlite (build/demo en sortie, audit/push en entrée ; push accepte aussi un fichier ou dossier annexe .csv/.md/.docx/.xls/.xlsx/.xlsm/.xlsb ; bench accepte tout dossier, .zip ou fichier).
Authentification push : OTTO_TOKEN ou OTTO_TOKEN_FILE (HTTPS obligatoire hors loopback).
Harnais OTTO-bench : Pi (« pi » dans le PATH ; --format s’applique uniquement à la baseline sans [source]).

Codes de sortie :
  0  Lot conforme (ou commande réussie)
  1  Lot non conforme (au moins une erreur, ou un avertissement avec --strict)
  2  Erreur d’usage ou d’entrée/sortie
`

export type CliIo = {
  cwd?: string
  env?: Record<string, string | undefined>
  tty?: boolean
  stdout: (text: string) => void
  stderr: (text: string) => void
  updateDeps?: UpdateDeps
  pushDeps?: PushDeps
  pullDeps?: PushDeps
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
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
  let tables: string[] | undefined
  let since: string | undefined
  let noDocuments = false
  let json = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--no-documents') {
      noDocuments = true
    } else if (arg === '--json') {
      json = true
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
    } else if (arg === '--since' || arg.startsWith('--since=')) {
      ;[since, i] = readOptValue(args, i, '--since')
    } else if (arg === '--tables' || arg.startsWith('--tables=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--tables')
      i = nextIdx
      const parsed = raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
      if (parsed.length === 0) throw new Error('Option --tables vide.')
      tables = parsed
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
      'Arguments manquants : otto pull <url> <sortie> [--tables <a,b>] [--since <iso>] [--no-documents] [--json]'
    )
  }

  const resolvedOutput = resolve(io.cwd ?? process.cwd(), output)
  const result = await pullBundle(url, resolvedOutput, {
    ...(tables ? { tables } : {}),
    ...(since ? { since } : {}),
    noDocuments,
    env,
    deps: io.pullDeps ?? io.pushDeps
  })
  io.stdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatPullReport(result, { color }))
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
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
  io.stdout(`${resolved}\n`)
  io.stdout(
    `${date} — ${data.patrimoine.length} lots (${housings} logements, ${vacants} vacants), ${data.baux.length} baux, ${data.communes.length} communes, ${data.ecritures_locataires.length} écritures, ${data.reclamations.length} réclamations, ${data.candidatures.length} candidatures, ${data.bons_travaux.length} bons\n`
  )
  await notifyIfUpdateAvailable(io, env, tty, color)
  return 0
}

function runSchema(args: readonly string[], io: CliIo): number {
  let target: SchemaTarget | null = null

  for (const arg of args) {
    if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
    }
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
  let format: BenchFormat | undefined
  let question: string | undefined
  let concurrency: number | undefined
  let json = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--json') {
      json = true
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
    } else if (arg === '--format' || arg.startsWith('--format=')) {
      const [raw, nextIdx] = readOptValue(args, i, '--format')
      i = nextIdx
      if (!(BENCH_FORMATS as readonly string[]).includes(raw)) {
        throw new Error(
          `Format --format invalide : « ${raw} » (attendu : ${BENCH_FORMATS.join(', ')}).`
        )
      }
      format = raw as BenchFormat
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
      'Option --model requise : otto bench [source] --model <id> [--thinking <niveau>] [--format csv|sqlite] [--question <Qxx>] [--concurrency <n>] [--json]'
    )
  }
  if (source !== null && format !== undefined) {
    throw new Error(
      '--format ne s’utilise pas avec une source explicite (le format est détecté depuis la source).'
    )
  }

  const resolvedSource = source !== null ? resolve(io.cwd ?? process.cwd(), source) : undefined
  const report = await runBenchmark({
    model,
    env,
    ...(resolvedSource !== undefined ? { source: resolvedSource } : {}),
    ...(format !== undefined ? { format } : {}),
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
    } else if (arg === '-h' || arg === '--help') {
      io.stdout(USAGE)
      return 0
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
  const color = tty && !env['NO_COLOR']

  const [command, ...rest] = argv
  if (!command) {
    io.stderr(USAGE)
    return 2
  }
  if (command === '-h' || command === '--help') {
    io.stdout(USAGE)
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
    if (command === 'demo') return await runDemo(rest, io, env, tty, color)
    if (command === 'schema') return runSchema(rest, io)
    if (command === 'bench') return await runBench(rest, io, env, tty, color)
    if (command === 'update') return await runUpdateCmd(rest, io, env, color)
    io.stderr(`Commande inconnue : ${command}\n\n${USAGE}`)
    return 2
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    io.stderr(`Erreur : ${message}\n`)
    return 2
  }
}

if (import.meta.main) {
  cleanupOldBinary()
  const code = await runCli(Bun.argv.slice(2), {
    tty: process.stdout.isTTY,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text)
  })
  process.exitCode = code
}
