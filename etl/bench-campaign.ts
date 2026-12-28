#!/usr/bin/env bun
// Playbook exécutable OTTO-bench : éditer CAMPAIGN_MODELS ci-dessous pour changer les modèles,
// puis lancer `bun run --cwd etl bench:campaign [filtre|provider/model|csv|sqlite ...]`.

import { join } from 'node:path'

import {
  BENCH_FORMATS,
  type BenchFormat,
  type BenchmarkResultEntry,
  type BenchmarkSpec,
  type BenchRunReport,
  type PiThinking,
  runBenchmark
} from './bench'

type CampaignModel = {
  model: string
  tier: BenchmarkResultEntry['tier']
  thinking: PiThinking
}

const CAMPAIGN_MODELS: readonly CampaignModel[] = [
  {
    model: 'anthropic/claude-sonnet-5-6',
    tier: 'equilibre',
    thinking: 'medium'
  },
  { model: 'openai/gpt-6.3-astra', tier: 'equilibre', thinking: 'medium' },
  { model: 'mistral/mistral-5-flash', tier: 'equilibre', thinking: 'medium' },
  { model: 'mistral/mistral-5-nano', tier: 'rapide', thinking: 'medium' }
]

const BENCH_JSON_PATH = join(import.meta.dir, '../docs/public/core-data-hlm/otto-bench.json')
const BENCH_MD_PATH = join(import.meta.dir, '../docs/content/core-data-hlm/otto-bench.md')

function splitModel(spec: string): [string, string] {
  const slash = spec.indexOf('/')
  return slash === -1 ? ['', spec] : [spec.slice(0, slash), spec.slice(slash + 1)]
}

function selectTargets(args: readonly string[]): {
  models: CampaignModel[]
  formats: BenchFormat[]
} {
  const formatArgs = args.filter((a): a is BenchFormat =>
    (BENCH_FORMATS as readonly string[]).includes(a)
  )
  const modelArgs = args.filter((a) => !(BENCH_FORMATS as readonly string[]).includes(a))
  const formats: BenchFormat[] = formatArgs.length > 0 ? formatArgs : [...BENCH_FORMATS]
  if (modelArgs.length === 0) return { models: [...CAMPAIGN_MODELS], formats }

  const models: CampaignModel[] = []
  for (const token of modelArgs) {
    const matched = CAMPAIGN_MODELS.filter((m) =>
      m.model.toLowerCase().includes(token.toLowerCase())
    )
    if (matched.length > 0) {
      for (const m of matched) {
        if (!models.some((x) => x.model === m.model)) models.push(m)
      }
    } else if (token.includes('/')) {
      models.push({ model: token, tier: 'equilibre', thinking: 'medium' })
    } else {
      throw new Error(`Aucun modèle correspondant à « ${token} » (ou passer <provider>/<id>).`)
    }
  }
  return { models, formats }
}

function toResultEntry(target: CampaignModel, report: BenchRunReport): BenchmarkResultEntry {
  const [providerPrefix, modelId] = splitModel(target.model)
  return {
    dataset_format: report.dataset_format,
    provider: report.provider ?? providerPrefix,
    model: modelId,
    tier: target.tier,
    ...(report.thinking ? { thinking: report.thinking } : {}),
    harness: report.harness,
    prompt_policy: report.prompt_policy,
    run_date: report.run_date,
    score: report.score,
    total: report.total,
    abstention_score: report.abstention_score,
    abstention_total: report.abstention_total,
    passed_ids: report.passed_ids,
    failed: report.failed,
    avg_question_ms: report.avg_question_ms,
    duration_ms: report.duration_ms,
    ...(report.avg_turns !== undefined ? { avg_turns: report.avg_turns } : {}),
    ...(report.avg_tokens !== undefined ? { avg_tokens: report.avg_tokens } : {}),
    ...(report.cost_usd !== undefined ? { cost_usd: report.cost_usd } : {})
  }
}

function formatDatasetLabel(fmt: string): string {
  if (fmt === 'core_data_hlm_csv') return 'CSV'
  if (fmt === 'core_data_hlm_sqlite') return 'SQLite'
  return fmt
}

function renderBaselineSection(spec: BenchmarkSpec): string {
  const header = [
    `## Baseline OTTO-bench (\`v${spec.benchmark_version}\`)`,
    '',
    `Campagne **OTTO-bench v${spec.benchmark_version}** exécutée via \`otto bench\` sur les deux baselines officielles **CSV** (\`--format csv\`) et **SQLite** (\`--format sqlite\`).`
  ]
  if (spec.results.length === 0) return `${header.join('\n')}\n`

  const harnesses = [...new Set(spec.results.map((r) => r.harness).filter(Boolean))]
  const runDates = [...new Set(spec.results.map((r) => r.run_date).filter(Boolean))].toSorted()
  const harnessLabel = harnesses.length > 0 ? harnesses.map((h) => `\`${h}\``).join(', ') : '`pi`'
  const dateLabel =
    runDates.length > 1 ? `\`${runDates[0]}\` → \`${runDates.at(-1)}\`` : `\`${runDates[0] ?? ''}\``
  const rows = spec.results.map((r) => {
    const speed =
      r.avg_question_ms !== undefined ? `${(r.avg_question_ms / 1000).toFixed(1)} s` : '—'
    const turns = r.avg_turns !== undefined ? `${r.avg_turns}` : '—'
    const tokens = r.avg_tokens !== undefined ? `${r.avg_tokens}` : '—'
    const cost =
      r.cost_usd !== undefined
        ? `$${(r.cost_usd / r.total).toFixed(4)} ($${r.cost_usd.toFixed(2)})`
        : '—'
    return `| ${formatDatasetLabel(r.dataset_format)} | ${r.provider} | \`${r.model}\` | ${r.thinking ?? '—'} | **${r.score}/${r.total}** | ${r.abstention_score}/${r.abstention_total} | ${speed} | ${turns} | ${tokens} | ${cost} |`
  })

  return [
    ...header,
    '',
    `Harnais : ${harnessLabel} · date : ${dateLabel} · prompt canonique zéro-documentation.`,
    '',
    '| Format | Fournisseur | Modèle | Thinking | Score | Abstention | s/Q | t/Q | tok/Q | $/Q (total) |',
    '| --- | --- | --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |',
    ...rows,
    ''
  ].join('\n')
}

let saveQueue = Promise.resolve()

function persistResult(entry: BenchmarkResultEntry): Promise<void> {
  saveQueue = saveQueue.then(async () => {
    const spec = (await Bun.file(BENCH_JSON_PATH).json()) as BenchmarkSpec
    const idx = spec.results.findIndex(
      (r) =>
        r.dataset_format === entry.dataset_format &&
        r.provider === entry.provider &&
        r.model === entry.model
    )
    if (idx === -1) spec.results.push(entry)
    else spec.results[idx] = entry

    spec.results.sort(
      (a, b) =>
        a.dataset_format.localeCompare(b.dataset_format) ||
        b.score - a.score ||
        (a.avg_question_ms ?? 0) - (b.avg_question_ms ?? 0) ||
        a.model.localeCompare(b.model)
    )

    await Bun.write(BENCH_JSON_PATH, `${JSON.stringify(spec, null, 2)}\n`)

    const md = await Bun.file(BENCH_MD_PATH).text()
    const startMarker = `## Baseline OTTO-bench (\`v${spec.benchmark_version}\`)`
    const endMarker = '\n## Les 50 questions et vérités terrain'
    const start = md.indexOf(startMarker)
    const end = md.indexOf(endMarker, start)
    if (start === -1 || end === -1) {
      throw new Error(`Section « ${startMarker} » introuvable dans ${BENCH_MD_PATH}.`)
    }
    const updated = `${md.slice(0, start)}${renderBaselineSection(spec)}${md.slice(end)}`
    await Bun.write(BENCH_MD_PATH, updated)
  })
  return saveQueue
}

async function main(): Promise<void> {
  const { models, formats } = selectTargets(Bun.argv.slice(2))
  const byProvider = new Map<string, CampaignModel[]>()
  for (const target of models) {
    const [provider] = splitModel(target.model)
    const list = byProvider.get(provider)
    if (list) list.push(target)
    else byProvider.set(provider, [target])
  }

  console.log(
    `OTTO-bench campaign : ${models.length} modèle(s) × ${formats.join(', ')} (${byProvider.size} pipeline(s) fournisseur en parallèle)`
  )

  await Promise.all(
    [...byProvider.entries()].map(async ([provider, list]) => {
      for (const target of list) {
        for (const format of formats) {
          const tag = `[${target.model} · ${format}]`
          let done = 0
          console.log(`${tag} démarrage...`)
          const report = await runBenchmark({
            model: target.model,
            thinking: target.thinking,
            format,
            onProgress: (o) => {
              done++
              if (!o.passed || done % 10 === 0 || done === 50) {
                const status = o.passed ? 'OK' : `FAIL (${o.reason ?? 'écart'})`
                console.log(`${tag} ${done}/50 ${o.id} ${status}`)
              }
            }
          })
          const entry = toResultEntry(target, report)
          await persistResult(entry)
          const costPart = entry.cost_usd !== undefined ? ` · $${entry.cost_usd.toFixed(3)}` : ''
          console.log(
            `${tag} terminé (${provider}) : ${entry.score}/${entry.total} (abstention ${entry.abstention_score}/${entry.abstention_total}) · ${(report.avg_question_ms / 1000).toFixed(1)} s/Q${costPart}`
          )
        }
      }
    })
  )
}

await main()
