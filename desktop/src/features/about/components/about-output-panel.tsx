import { showsThinking, type TraceMode } from '@pierre/shared/chat'
import { Activity, Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AboutDatastoreTables } from '@/features/about/components/about-datastore-tables'
import { ABOUT_OUTPUT_EMPTY } from '@/features/about/lib/about-form'
import {
  type AgentWorkPart,
  AgentWorkTrace,
  GeneratedMarkdown
} from '@/shared/components/agent-work-trace'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Spinner } from '@/shared/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'

export type AboutOutputPanelProps = {
  url?: string
  reasoningDisplay: TraceMode
  workParts: AgentWorkPart[]
  reasoningDuration?: number
  isStreaming: boolean
  isReasoningPhase: boolean
  hasOutput: boolean
  output: string
  title: string
  meta: string | null
  onCopy: (text: string, setCopied: (v: boolean) => void) => void | Promise<void>
}

export function AboutOutputPanel({
  url,
  reasoningDisplay,
  workParts,
  reasoningDuration,
  isStreaming,
  isReasoningPhase,
  hasOutput,
  output,
  title,
  meta,
  onCopy
}: AboutOutputPanelProps) {
  const [copiedFor, setCopiedFor] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const showResponse = isStreaming || hasOutput || workParts.length > 0
  const hasText = !!output.trim()
  const copied = copiedFor === output && hasText

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [output, workParts])

  return (
    <div className="bg-background flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {!showResponse ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 px-6">
            <Empty className="flex-none">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Activity />
                </EmptyMedia>
                <EmptyTitle>{ABOUT_OUTPUT_EMPTY.title}</EmptyTitle>
                <EmptyDescription>{ABOUT_OUTPUT_EMPTY.description}</EmptyDescription>
              </EmptyHeader>
            </Empty>
            <AboutDatastoreTables url={url} />
          </div>
        ) : (
          <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-sm leading-5 font-medium">{title}</h2>
              {meta ? <p className="text-muted-foreground text-xs tabular-nums">{meta}</p> : null}
            </div>
            <AgentWorkTrace
              parts={workParts}
              display={reasoningDisplay}
              active={isStreaming}
              duration={reasoningDuration}
            />
            {hasText ? (
              <div className={cn(isStreaming && 'generated-stream-caret')}>
                <GeneratedMarkdown animated={isStreaming}>{output}</GeneratedMarkdown>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {showResponse ? (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2">
          {isStreaming ? (
            <Badge variant="outline" aria-live="polite" aria-atomic="true">
              <Spinner />
              {showsThinking(reasoningDisplay) && isReasoningPhase ? 'Réflexion…' : 'Rédaction…'}
            </Badge>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={!hasText}
                  aria-label={copied ? 'Copié' : 'Copier'}
                  aria-pressed={copied || undefined}
                  onClick={() => void onCopy(output, (next) => setCopiedFor(next ? output : null))}
                />
              }
            >
              {copied ? <Check /> : <Copy />}
            </TooltipTrigger>
            <TooltipContent>{copied ? 'Copié' : 'Copier'}</TooltipContent>
          </Tooltip>
        </div>
      ) : null}
    </div>
  )
}
