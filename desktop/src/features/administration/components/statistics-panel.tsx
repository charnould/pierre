import {
  LLM_OPERATION_LABELS,
  LLM_RUN_STATUS_LABELS,
  type LlmRun,
  USAGE_PERIOD_LABELS,
  USAGE_PERIODS,
  type UsagePeriod,
  usdToEur
} from '@pierre/shared/llm-usage'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CircleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, CanvasRenderer])

import { serverApi } from '@/shared/api'
import { DocumentPageShell, SettingsSection } from '@/shared/components/document-layout'
import { SelectField } from '@/shared/components/form-fields'
import type { SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { CodeBlock, CodeBlockContent } from '@/shared/components/ui/code-block'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@/shared/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import { FieldDescription } from '@/shared/components/ui/field'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'
import { usePrefersReducedMotion } from '@/shared/lib/dom-utils'
import { isIpcData } from '@/shared/lib/ipc-error'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'

import { AdminEmpty, KeyValueList, useAdminFetch } from './admin-document-layout'

const PERIODS: SelectOption[] = USAGE_PERIODS.map((value) => ({
  value,
  label: USAGE_PERIOD_LABELS[value]
}))
const RUN_HEADERS = [
  'Date',
  'Usage',
  'Modèle',
  'Niveau de réflexion',
  'État',
  'Jetons',
  'Coût',
  'Actions',
  'Durée',
  'Détail'
] as const
const COMPACTION_REASON = {
  manual: 'demandé',
  threshold: 'contexte rempli',
  overflow: 'dépassement',
  unknown: 'inconnu'
} as const
const COMPACTION_STATUS = {
  success: 'réussi',
  error: 'échoué',
  aborted: 'interrompu'
} as const
const INT_FMT = new Intl.NumberFormat('fr-FR')
const EUR_FMT = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})
const UNIT_EUR_FMT = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4
})

function fmt(v: number | null, f: Intl.NumberFormat) {
  return v == null ? 'Non mesuré' : f.format(v)
}
function observedFrom(v: string | null) {
  return v
    ? `Estimation basée sur les données enregistrées depuis le ${formatInspectorTimelineDateline(v).split(' · ')[0]}.`
    : 'Non mesuré'
}
function literal(v: unknown) {
  return typeof v === 'string' ? v : (JSON.stringify(v, null, 2) ?? '')
}

function StatChart(p: {
  title: string
  categories: string[]
  values: number[]
  kind: 'area' | 'bar'
  horizontal?: boolean
  reduced: boolean
  empty?: string
  tall?: boolean
  tooltip?: (i: number) => string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const hasData = !(p.empty && p.categories.length === 0)
  const dataKey = `${p.categories.join('\0')}|${p.values.join(',')}`
  const formatTooltip = useEffectEvent((index: number) => p.tooltip?.(index) ?? '')
  const applyChartOption = useEffectEvent(() => {
    const chart = chartRef.current
    if (!chart || !hasData) return
    const styles =
      typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null
    const [fg, border, muted] = ['--foreground', '--border', '--muted-foreground'].map(
      (v, i) => styles?.getPropertyValue(v).trim() || ['#18181b', '#e4e4e7', '#71717a'][i]
    )
    const axisBase = {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11 }
    }
    const cat = { type: 'category' as const, data: p.categories, ...axisBase }
    const val = {
      type: 'value' as const,
      splitLine: { lineStyle: { color: border } },
      ...axisBase
    }
    chart.setOption(
      {
        animation: !p.reduced,
        grid: { left: p.horizontal ? 160 : 52, right: 12, top: 12, bottom: 24 },
        tooltip: {
          trigger: 'axis',
          ...(p.tooltip
            ? {
                formatter: (params: unknown) => {
                  const items = Array.isArray(params)
                    ? (params as Array<{ dataIndex?: number }>)
                    : [params as { dataIndex?: number }]
                  return formatTooltip(items[0]?.dataIndex ?? 0)
                }
              }
            : {})
        },
        xAxis: p.horizontal ? val : cat,
        yAxis: p.horizontal ? cat : val,
        series: [
          p.kind === 'area'
            ? {
                type: 'line',
                data: p.values,
                showSymbol: false,
                lineStyle: { color: fg, width: 1.5 },
                itemStyle: { color: fg },
                areaStyle: { color: fg, opacity: 0.12 }
              }
            : {
                type: 'bar',
                data: p.values,
                itemStyle: { color: fg, borderRadius: 2 }
              }
        ]
      },
      true
    )
  })

  useEffect(() => {
    const el = ref.current
    if (!el || !hasData) return
    const chart = echarts.init(el)
    chartRef.current = chart
    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(el)
    return () => {
      ro.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [hasData])

  useEffect(() => {
    applyChartOption()
  }, [hasData, dataKey, p.kind, p.horizontal, p.reduced])
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{p.title}</h3>
      {p.empty && p.categories.length === 0 ? (
        <p className="text-muted-foreground text-sm">{p.empty}</p>
      ) : (
        <div ref={ref} className={p.tall ? 'h-80 w-full' : 'h-48 w-full'} />
      )}
    </div>
  )
}

function MetricGrid({
  cols,
  items
}: {
  cols: 'grid-cols-3' | 'grid-cols-4'
  items: ReadonlyArray<readonly [string, string, (string | null)?, string?]>
}) {
  return (
    <div className={`grid ${cols} gap-4`}>
      {items.map(([label, value, sub, note]) => (
        <div key={label}>
          <div className="text-muted-foreground text-xs">{label}</div>
          <div className="text-xl font-medium tabular-nums">{value}</div>
          {sub ? <p className="text-muted-foreground text-xs tabular-nums">{sub}</p> : null}
          {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
        </div>
      ))}
    </div>
  )
}

function CollapsibleSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{title}</CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

export function StatisticsPanel({ url, onBack }: { url: string; onBack: () => void }) {
  const reduced = usePrefersReducedMotion()
  const [period, setPeriod] = useState<UsagePeriod>('30d')
  const {
    data: statistics,
    error,
    setData: setStatistics,
    reload
  } = useAdminFetch(() => serverApi.getAdminStatistics({ url, period }), `${url}:${period}`)
  const [selected, setSelected] = useState<LlmRun | null>(null)
  const [loadingRun, setLoadingRun] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const runSeqRef = useRef(0)
  const moreSeqRef = useRef(0)
  const runs = statistics?.runs ?? null
  const totalRuns = statistics?.totalRuns ?? 0

  async function openRun(id: string) {
    const seq = ++runSeqRef.current
    setLoadingRun(true)
    try {
      const res = await serverApi.getAdminStatisticsRun({ url, id })
      if (seq === runSeqRef.current && isIpcData(res)) setSelected(res.data)
    } finally {
      if (seq === runSeqRef.current) setLoadingRun(false)
    }
  }

  async function loadMoreRuns() {
    if (!runs || loadingMore) return
    const seq = ++moreSeqRef.current
    const activePeriod = period
    setLoadingMore(true)
    try {
      const res = await serverApi.getAdminStatisticsRuns({
        url,
        period: activePeriod,
        offset: runs.length
      })
      if (seq !== moreSeqRef.current || !isIpcData(res)) return
      setStatistics((cur) =>
        cur && period === activePeriod
          ? {
              ...cur,
              runs: [...cur.runs, ...res.data.runs],
              totalRuns: res.data.total
            }
          : cur
      )
    } finally {
      if (seq === moreSeqRef.current) setLoadingMore(false)
    }
  }

  return (
    <DocumentPageShell
      title="Statistiques"
      onBack={onBack}
      headerAction={
        <SelectField
          value={period}
          items={PERIODS}
          size="sm"
          className="w-auto"
          onValueChange={setPeriod}
        />
      }
      afterMain={
        <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
          <DialogContent className="sm:max-w-2xl" viewport="form">
            <DialogHeader>
              <DialogTitle>Traitement</DialogTitle>
              <DialogDescription>
                {selected
                  ? `${LLM_OPERATION_LABELS[selected.operation]} · ${selected.model} · ${LLM_RUN_STATUS_LABELS[selected.status]}`
                  : ''}
              </DialogDescription>
            </DialogHeader>
            {selected ? (
              <div className="flex flex-col gap-4 overflow-auto">
                <KeyValueList
                  rows={[
                    ['Date', formatInspectorTimelineDateline(selected.startedAt)],
                    ['Modèle effectif', selected.details.model],
                    ['Modèle demandé', selected.details.requestedModel ?? selected.details.model],
                    ['Niveau de réflexion', selected.reasoningEffort],
                    ['Jetons', fmt(selected.tokensTotal, INT_FMT)],
                    ['Durée', `${INT_FMT.format(selected.durationMs)} ms`],
                    [
                      'Contexte',
                      selected.details.contextUsage
                        ? `${selected.details.contextUsage.percent ?? '?'} % · ${fmt(selected.details.contextUsage.tokens, INT_FMT)} / ${fmt(selected.details.contextUsage.contextWindow, INT_FMT)}`
                        : 'Non mesuré'
                    ],
                    ['Retries', String(selected.details.retryCount ?? 0)],
                    ['Compactages', String(selected.details.compactions?.length ?? 0)],
                    ['Coût estimé', fmt(usdToEur(selected.details.cost), UNIT_EUR_FMT)],
                    [
                      'Coût fournisseur',
                      selected.details.providerCost == null
                        ? 'Non communiqué'
                        : fmt(usdToEur(selected.details.providerCost), UNIT_EUR_FMT)
                    ]
                  ]}
                />
                {(selected.details.retryCount ?? 0) > 0 ||
                (selected.details.compactions?.length ?? 0) > 0 ? (
                  <CollapsibleSection title="Récupérations automatiques">
                    <div className="flex flex-col gap-2 pt-2 text-sm">
                      <p>
                        {selected.details.retryCount ?? 0}{' '}
                        {(selected.details.retryCount ?? 0) > 1 ? 'reprises' : 'reprise'}{' '}
                        fournisseur
                      </p>
                      {selected.details.compactions?.map((c, i) => (
                        <p key={`${c.reason}-${i}`}>
                          Compactage {COMPACTION_REASON[c.reason]} · {COMPACTION_STATUS[c.status]}
                          {c.tokensBefore != null
                            ? ` · ${fmt(c.tokensBefore, INT_FMT)} → ${fmt(c.estimatedTokensAfter, INT_FMT)} jetons`
                            : ''}
                        </p>
                      ))}
                    </div>
                  </CollapsibleSection>
                ) : null}
                <CollapsibleSection title="Raisonnement du modèle">
                  <p className="pt-2 text-sm leading-5 whitespace-pre-wrap">
                    {selected.details.reasoning || 'Aucun raisonnement enregistré.'}
                  </p>
                </CollapsibleSection>
                <CollapsibleSection title="Actions de l’assistant">
                  <div className="flex flex-col gap-4 pt-2">
                    {selected.details.tools.length === 0 ? (
                      <p className="text-muted-foreground text-sm">Aucune action.</p>
                    ) : (
                      selected.details.tools.map((tool, i) => (
                        <div key={`${tool.name}-${i}`} className="flex flex-col gap-2">
                          <div className="text-sm">
                            {tool.name} · {INT_FMT.format(tool.durationMs)} ms ·{' '}
                            {tool.status === 'ok' ? 'Réussi' : 'Échec'}
                          </div>
                          <CodeBlock size="sm">
                            <CodeBlockContent>{literal(tool.args)}</CodeBlockContent>
                          </CodeBlock>
                          <CodeBlock size="sm">
                            <CodeBlockContent>{literal(tool.result)}</CodeBlockContent>
                          </CodeBlock>
                        </div>
                      ))
                    )}
                  </div>
                </CollapsibleSection>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      }
    >
      {error ? (
        <AdminEmpty icon={CircleAlert} title="Statistiques indisponibles" description={error}>
          <Button type="button" variant="outline" onClick={() => void reload()}>
            Réessayer
          </Button>
        </AdminEmpty>
      ) : !statistics || !runs ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <>
          <SettingsSection id="stats-activity" title="Activité">
            <div className="flex flex-col gap-4">
              <FieldDescription>
                Compteurs d’usage enregistrés localement par brique produit sur la période
                sélectionnée.
              </FieldDescription>
              <MetricGrid
                cols="grid-cols-3"
                items={[
                  ['Actions sur la période', INT_FMT.format(statistics.activity.total)],
                  ['Aujourd’hui', INT_FMT.format(statistics.activity.today)],
                  ['Briques utilisées', INT_FMT.format(statistics.activity.byEvent.length)]
                ]}
              />
              <StatChart
                title="Activité quotidienne"
                kind="area"
                reduced={reduced}
                categories={statistics.activity.daily.map((d) => d.date.slice(8))}
                values={statistics.activity.daily.map((d) => d.count)}
              />
              <StatChart
                title="Activité par brique"
                kind="bar"
                horizontal
                reduced={reduced}
                tall={statistics.activity.byEvent.length > 8}
                empty="Aucune activité sur cette période."
                categories={statistics.activity.byEvent.map((e) => e.event)}
                values={statistics.activity.byEvent.map((e) => e.count)}
              />
            </div>
          </SettingsSection>

          <SettingsSection id="stats-llm" title="Consommation IA">
            <div className="flex flex-col gap-4">
              <FieldDescription>
                Un jeton est l’unité de consommation du modèle de langage ; les montants en euros
                sont estimés depuis les coûts remontés par le fournisseur.
              </FieldDescription>
              <MetricGrid
                cols="grid-cols-4"
                items={[
                  [
                    'Ce mois',
                    fmt(statistics.llm.monthCostEur, EUR_FMT),
                    statistics.llm.monthTokens == null
                      ? 'Jetons non mesurés'
                      : `${INT_FMT.format(statistics.llm.monthTokens)} jetons`
                  ],
                  [
                    'Estimation fin du mois',
                    fmt(statistics.llm.monthCostProjectionEur, EUR_FMT),
                    statistics.llm.monthProjection != null
                      ? `${INT_FMT.format(statistics.llm.monthProjection)} jetons`
                      : null,
                    observedFrom(statistics.llm.monthObservedFrom)
                  ],
                  [
                    'Estimation fin de l’année',
                    fmt(statistics.llm.yearCostProjectionEur, EUR_FMT),
                    statistics.llm.yearProjection != null
                      ? `${INT_FMT.format(statistics.llm.yearProjection)} jetons`
                      : null,
                    observedFrom(statistics.llm.yearObservedFrom)
                  ],
                  [
                    'Coût / 1 M jetons',
                    fmt(statistics.llm.costPerMillionTokensEur, EUR_FMT),
                    null,
                    `Sur la période (${USAGE_PERIOD_LABELS[period].toLowerCase()})`
                  ]
                ]}
              />
              <StatChart
                title="Consommation quotidienne"
                kind="area"
                reduced={reduced}
                categories={statistics.llm.daily.map((d) => d.date.slice(8))}
                values={statistics.llm.daily.map((d) => d.tokens ?? 0)}
                tooltip={(i) => {
                  const d = statistics.llm.daily[i]
                  return d
                    ? `${d.date}<br/>${fmt(d.tokens, INT_FMT)} jetons (${fmt(d.costEur, EUR_FMT)})`
                    : ''
                }}
              />
              <StatChart
                title="Consommation par usage"
                kind="bar"
                reduced={reduced}
                categories={statistics.llm.byOperation.map(
                  (item) => LLM_OPERATION_LABELS[item.operation]
                )}
                values={statistics.llm.byOperation.map((item) => item.tokens ?? 0)}
                tooltip={(i) => {
                  const item = statistics.llm.byOperation[i]
                  return item
                    ? `${LLM_OPERATION_LABELS[item.operation]}<br/>${fmt(item.tokens, INT_FMT)} jetons (${fmt(item.costEur, EUR_FMT)})`
                    : ''
                }}
              />
            </div>
          </SettingsSection>

          <SettingsSection id="stats-runs" title="Journal des traitements IA">
            <div className="flex flex-col gap-4">
              <FieldDescription>
                Chaque ligne est un appel au modèle : une conversation, une génération, une mention
                ou une automatisation.
              </FieldDescription>
              <Table>
                <TableHeader>
                  <TableRow>
                    {RUN_HEADERS.map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow key={run.id}>
                      {[
                        formatInspectorTimelineDateline(run.startedAt),
                        LLM_OPERATION_LABELS[run.operation],
                        run.model,
                        run.reasoningEffort,
                        LLM_RUN_STATUS_LABELS[run.status],
                        fmt(run.tokensTotal, INT_FMT),
                        fmt(run.costEur, UNIT_EUR_FMT),
                        String(run.toolCount),
                        `${INT_FMT.format(run.durationMs)} ms`
                      ].map((cell, i) => (
                        <TableCell key={i}>
                          <span className="tabular-nums">{cell}</span>
                        </TableCell>
                      ))}
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={loadingRun}
                          onClick={() => void openRun(run.id)}
                        >
                          Consulter
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {runs.length < totalRuns ? (
                <div className="pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loadingMore}
                    onClick={() => void loadMoreRuns()}
                  >
                    Afficher la suite
                  </Button>
                </div>
              ) : null}
              {runs.length === 0 ? (
                <p className="text-muted-foreground pt-4 text-sm">
                  Aucun traitement sur cette période.
                </p>
              ) : null}
            </div>
          </SettingsSection>
        </>
      )}
    </DocumentPageShell>
  )
}
