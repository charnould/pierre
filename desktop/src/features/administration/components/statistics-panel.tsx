import { ArrowLeft, CircleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'

import { serverApi } from '@/shared/api'
import { SelectItems, type SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent
} from '@/shared/components/ui/chart'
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { FieldDescription } from '@/shared/components/ui/field'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { Spinner } from '@/shared/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'
import { usePrefersReducedMotion } from '@/shared/lib/prefers-reduced-motion'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import {
  type AdminStatistics,
  LLM_OPERATION_LABELS,
  LLM_RUN_STATUS_LABELS,
  type LlmRun,
  type LlmRunSummary,
  USAGE_PERIOD_LABELS,
  USAGE_PERIODS,
  type UsagePeriod,
  usdToEur
} from '@/shared/types/admin-insights'

const activityChartConfig = {
  count: { label: 'Actions', color: 'var(--foreground)' }
} satisfies ChartConfig

const llmChartConfig = {
  tokens: { label: 'Jetons', color: 'var(--foreground)' }
} satisfies ChartConfig

const periods: SelectOption[] = USAGE_PERIODS.map((period) => ({
  value: period,
  label: USAGE_PERIOD_LABELS[period]
}))

const integerFormat = new Intl.NumberFormat('fr-FR')
const totalEuroFormat = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})
const unitEuroFormat = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4
})

function formatTokens(value: number | null) {
  return value == null ? 'Non mesuré' : integerFormat.format(value)
}

function formatTotalEur(value: number | null) {
  return value == null ? 'Non mesuré' : totalEuroFormat.format(value)
}

function formatUnitEur(value: number | null) {
  return value == null ? 'Non mesuré' : unitEuroFormat.format(value)
}

function observedFrom(value: string | null) {
  if (!value) return 'Non mesuré'
  return `Estimation basée sur les données enregistrées depuis le ${formatInspectorTimelineDateline(value).split(' · ')[0]}.`
}

const compactionReason = {
  manual: 'demandé',
  threshold: 'contexte rempli',
  overflow: 'dépassement',
  unknown: 'inconnu'
} as const

const compactionStatus = {
  success: 'réussi',
  error: 'échoué',
  aborted: 'interrompu'
} as const

function literal(value: unknown) {
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2) ?? ''
}

function renderLlmTooltip(value: unknown, _name: unknown, item: { payload?: unknown }) {
  const point = (item.payload ?? {}) as { tokens?: number | null; costEur?: number | null }
  const tokenCount = typeof value === 'number' ? value : (point.tokens ?? null)
  return (
    <div className="flex flex-1 flex-col gap-1">
      <div className="flex items-center justify-between gap-4">
        <span className="text-muted-foreground">Jetons</span>
        <span className="text-foreground font-mono font-medium tabular-nums">
          {formatTokens(tokenCount)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-muted-foreground">Coût</span>
        <span className="text-foreground font-mono font-medium tabular-nums">
          {formatUnitEur(point.costEur ?? null)}
        </span>
      </div>
    </div>
  )
}

export function StatisticsPanel({ url, onBack }: { url: string; onBack: () => void }) {
  const reduced = usePrefersReducedMotion()
  const [period, setPeriod] = useState<UsagePeriod>('30d')
  const [statistics, setStatistics] = useState<AdminStatistics | null>(null)
  const [runs, setRuns] = useState<LlmRunSummary[] | null>(null)
  const [totalRuns, setTotalRuns] = useState(0)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<LlmRun | null>(null)
  const [loadingRun, setLoadingRun] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    void serverApi.getAdminStatistics({ url, period }).then((response) => {
      if (!active) return
      if (!response || 'error' in response) {
        setError(
          (response && 'error' in response && response.error.message) ||
            'Impossible de joindre le serveur.'
        )
        return
      }
      setError('')
      setStatistics(response.data)
      setRuns(response.data.runs)
      setTotalRuns(response.data.totalRuns)
    })
    return () => {
      active = false
    }
  }, [period, reload, url])

  async function openRun(id: string) {
    setLoadingRun(true)
    const response = await serverApi.getAdminStatisticsRun({ url, id })
    setLoadingRun(false)
    if (!response || 'error' in response) return
    setSelected(response.data)
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-8">
      <div className="max-w-document mx-auto flex w-full flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Retour"
              onClick={onBack}
            >
              <ArrowLeft />
            </Button>
            <h1 className="font-serif text-4xl leading-tight font-normal">Statistiques</h1>
          </div>
          <Select
            value={period}
            items={periods}
            onValueChange={(value) => setPeriod(value as UsagePeriod)}
          >
            <SelectTrigger size="sm" aria-label="Période">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItems items={periods} />
            </SelectContent>
          </Select>
        </div>
        {error ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleAlert />
              </EmptyMedia>
              <EmptyTitle>Statistiques indisponibles</EmptyTitle>
              <EmptyDescription>{error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReload((current) => current + 1)}
              >
                Réessayer
              </Button>
            </EmptyContent>
          </Empty>
        ) : !statistics || !runs ? (
          <div className="flex h-48 items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Activité</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <FieldDescription>
                    Compteurs d’usage enregistrés localement par brique produit sur la période
                    sélectionnée.
                  </FieldDescription>
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <div className="text-muted-foreground text-xs">Actions sur la période</div>
                      <div className="text-xl font-medium tabular-nums">
                        {integerFormat.format(statistics.activity.total)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Aujourd’hui</div>
                      <div className="text-xl font-medium tabular-nums">
                        {integerFormat.format(statistics.activity.today)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Briques utilisées</div>
                      <div className="text-xl font-medium tabular-nums">
                        {integerFormat.format(statistics.activity.byEvent.length)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Activité quotidienne</h3>
                    <ChartContainer config={activityChartConfig} className="h-48 w-full">
                      <AreaChart accessibilityLayer data={statistics.activity.daily}>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis
                          dataKey="date"
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(value: string) => value.slice(8)}
                        />
                        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={48} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Area
                          dataKey="count"
                          stroke="var(--foreground)"
                          fill="var(--foreground)"
                          fillOpacity={0.12}
                          isAnimationActive={!reduced}
                        />
                      </AreaChart>
                    </ChartContainer>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Activité par brique</h3>
                    {statistics.activity.byEvent.length === 0 ? (
                      <p className="text-muted-foreground text-sm">
                        Aucune activité sur cette période.
                      </p>
                    ) : (
                      <ChartContainer
                        config={activityChartConfig}
                        className={
                          statistics.activity.byEvent.length > 8 ? 'h-80 w-full' : 'h-48 w-full'
                        }
                      >
                        <BarChart
                          accessibilityLayer
                          layout="vertical"
                          data={statistics.activity.byEvent}
                        >
                          <CartesianGrid horizontal={false} stroke="var(--border)" />
                          <XAxis
                            type="number"
                            allowDecimals={false}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="event"
                            tickLine={false}
                            axisLine={false}
                            width={160}
                          />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar
                            dataKey="count"
                            fill="var(--foreground)"
                            isAnimationActive={!reduced}
                          />
                        </BarChart>
                      </ChartContainer>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Consommation IA</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <FieldDescription>
                    Un jeton est l’unité de consommation du modèle de langage ; les montants en
                    euros sont estimés depuis les coûts remontés par le fournisseur.
                  </FieldDescription>
                  <div className="grid grid-cols-4 gap-4">
                    <div>
                      <div className="text-muted-foreground text-xs">Ce mois</div>
                      <div className="text-xl font-medium tabular-nums">
                        {formatTotalEur(statistics.llm.monthCostEur)}
                      </div>
                      <p className="text-muted-foreground text-xs tabular-nums">
                        {statistics.llm.monthTokens == null
                          ? 'Jetons non mesurés'
                          : `${integerFormat.format(statistics.llm.monthTokens)} jetons`}
                      </p>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Estimation fin du mois</div>
                      <div className="text-xl font-medium tabular-nums">
                        {formatTotalEur(statistics.llm.monthCostProjectionEur)}
                      </div>
                      {statistics.llm.monthProjection != null ? (
                        <p className="text-muted-foreground text-xs tabular-nums">
                          {integerFormat.format(statistics.llm.monthProjection)} jetons
                        </p>
                      ) : null}
                      <p className="text-muted-foreground text-xs">
                        {observedFrom(statistics.llm.monthObservedFrom)}
                      </p>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Estimation fin de l’année</div>
                      <div className="text-xl font-medium tabular-nums">
                        {formatTotalEur(statistics.llm.yearCostProjectionEur)}
                      </div>
                      {statistics.llm.yearProjection != null ? (
                        <p className="text-muted-foreground text-xs tabular-nums">
                          {integerFormat.format(statistics.llm.yearProjection)} jetons
                        </p>
                      ) : null}
                      <p className="text-muted-foreground text-xs">
                        {observedFrom(statistics.llm.yearObservedFrom)}
                      </p>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Coût / 1 M jetons</div>
                      <div className="text-xl font-medium tabular-nums">
                        {formatTotalEur(statistics.llm.costPerMillionTokensEur)}
                      </div>
                      <p className="text-muted-foreground text-xs">
                        Sur la période ({USAGE_PERIOD_LABELS[period].toLowerCase()})
                      </p>
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Consommation quotidienne</h3>
                    <ChartContainer config={llmChartConfig} className="h-48 w-full">
                      <AreaChart accessibilityLayer data={statistics.llm.daily}>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis
                          dataKey="date"
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(value: string) => value.slice(8)}
                        />
                        <YAxis tickLine={false} axisLine={false} width={48} />
                        <ChartTooltip
                          content={<ChartTooltipContent formatter={renderLlmTooltip} />}
                        />
                        <Area
                          dataKey="tokens"
                          stroke="var(--foreground)"
                          fill="var(--foreground)"
                          fillOpacity={0.12}
                          isAnimationActive={!reduced}
                        />
                      </AreaChart>
                    </ChartContainer>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Consommation par usage</h3>
                    <ChartContainer config={llmChartConfig} className="h-48 w-full">
                      <BarChart
                        accessibilityLayer
                        data={statistics.llm.byOperation.map((item) => ({
                          usage: LLM_OPERATION_LABELS[item.operation],
                          tokens: item.tokens,
                          costEur: item.costEur
                        }))}
                      >
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="usage" tickLine={false} axisLine={false} />
                        <YAxis tickLine={false} axisLine={false} width={48} />
                        <ChartTooltip
                          content={<ChartTooltipContent formatter={renderLlmTooltip} />}
                        />
                        <Bar
                          dataKey="tokens"
                          fill="var(--foreground)"
                          isAnimationActive={!reduced}
                        />
                      </BarChart>
                    </ChartContainer>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Journal des traitements IA</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4">
                  <FieldDescription>
                    Chaque ligne est un appel au modèle : une conversation, une génération, une
                    mention ou une automatisation.
                  </FieldDescription>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Usage</TableHead>
                        <TableHead>Modèle</TableHead>
                        <TableHead>Niveau de réflexion</TableHead>
                        <TableHead>État</TableHead>
                        <TableHead>Jetons</TableHead>
                        <TableHead>Coût</TableHead>
                        <TableHead>Actions</TableHead>
                        <TableHead>Durée</TableHead>
                        <TableHead>Détail</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {runs.map((run) => (
                        <TableRow key={run.id}>
                          <TableCell>
                            <span className="tabular-nums">
                              {formatInspectorTimelineDateline(run.startedAt)}
                            </span>
                          </TableCell>
                          <TableCell>{LLM_OPERATION_LABELS[run.operation]}</TableCell>
                          <TableCell>{run.model}</TableCell>
                          <TableCell>{run.reasoningEffort}</TableCell>
                          <TableCell>{LLM_RUN_STATUS_LABELS[run.status]}</TableCell>
                          <TableCell>
                            <span className="tabular-nums">{formatTokens(run.tokensTotal)}</span>
                          </TableCell>
                          <TableCell>
                            <span className="tabular-nums">{formatUnitEur(run.costEur)}</span>
                          </TableCell>
                          <TableCell>
                            <span className="tabular-nums">{run.toolCount}</span>
                          </TableCell>
                          <TableCell>
                            <span className="tabular-nums">
                              {integerFormat.format(run.durationMs)} ms
                            </span>
                          </TableCell>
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
                        onClick={() => {
                          void serverApi
                            .getAdminStatisticsRuns({ url, period, offset: runs.length })
                            .then((response) => {
                              if (!response || 'error' in response) return
                              setTotalRuns(response.data.total)
                              setRuns((current) => [...(current ?? []), ...response.data.runs])
                            })
                        }}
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
              </CardContent>
            </Card>
          </>
        )}
      </div>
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
              <div className="flex flex-col gap-2 text-sm">
                {(
                  [
                    ['Date', formatInspectorTimelineDateline(selected.startedAt)],
                    ['Modèle effectif', selected.details.model],
                    ['Modèle demandé', selected.details.requestedModel ?? selected.details.model],
                    ['Niveau de réflexion', selected.reasoningEffort],
                    ['Jetons', formatTokens(selected.tokensTotal)],
                    ['Durée', `${integerFormat.format(selected.durationMs)} ms`],
                    [
                      'Contexte',
                      selected.details.contextUsage
                        ? `${selected.details.contextUsage.percent ?? '?'} % · ${formatTokens(selected.details.contextUsage.tokens)} / ${formatTokens(selected.details.contextUsage.contextWindow)}`
                        : 'Non mesuré'
                    ],
                    ['Retries', String(selected.details.retryCount ?? 0)],
                    ['Compactages', String(selected.details.compactions?.length ?? 0)],
                    ['Coût estimé', formatUnitEur(usdToEur(selected.details.cost))],
                    [
                      'Coût fournisseur',
                      selected.details.providerCost == null
                        ? 'Non communiqué'
                        : formatUnitEur(usdToEur(selected.details.providerCost))
                    ]
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex gap-4">
                    <div className="text-muted-foreground w-40">{label}</div>
                    <div className="tabular-nums">{value}</div>
                  </div>
                ))}
              </div>
              {(selected.details.retryCount ?? 0) > 0 ||
              (selected.details.compactions?.length ?? 0) > 0 ? (
                <Collapsible>
                  <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
                    Récupérations automatiques
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-col gap-2 pt-2 text-sm">
                      <p>
                        {selected.details.retryCount ?? 0}{' '}
                        {(selected.details.retryCount ?? 0) > 1 ? 'reprises' : 'reprise'}{' '}
                        fournisseur
                      </p>
                      {selected.details.compactions?.map((compaction, index) => (
                        <p key={`${compaction.reason}-${index}`}>
                          Compactage {compactionReason[compaction.reason]} ·{' '}
                          {compactionStatus[compaction.status]}
                          {compaction.tokensBefore != null
                            ? ` · ${formatTokens(compaction.tokensBefore)} → ${formatTokens(compaction.estimatedTokensAfter)} jetons`
                            : ''}
                        </p>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              ) : null}
              <Collapsible>
                <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
                  Raisonnement du modèle
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <p className="pt-2 text-sm leading-5 whitespace-pre-wrap">
                    {selected.details.reasoning || 'Aucun raisonnement enregistré.'}
                  </p>
                </CollapsibleContent>
              </Collapsible>
              <Collapsible>
                <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
                  Actions de l’assistant
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="flex flex-col gap-4 pt-2">
                    {selected.details.tools.length === 0 ? (
                      <p className="text-muted-foreground text-sm">Aucune action.</p>
                    ) : (
                      selected.details.tools.map((tool, index) => (
                        <div key={`${tool.name}-${index}`} className="flex flex-col gap-2">
                          <div className="text-sm">
                            {tool.name} · {integerFormat.format(tool.durationMs)} ms ·{' '}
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
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
