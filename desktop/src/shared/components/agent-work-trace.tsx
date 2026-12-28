import { showsThinking, showsTools, type TraceMode } from '@pierre/shared/chat'
import { CheckCircle2Icon, CircleXIcon, LoaderCircleIcon } from 'lucide-react'
import { type ComponentProps, memo, useLayoutEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton
} from '@/shared/components/ui/code-block'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '@/shared/components/ui/trace'
import { readAskUserAnswers } from '@/shared/lib/read-ask-user-answers'
import { createStreamingWordsPlugin } from '@/shared/lib/rehype-streaming-words'
import { cn } from '@/shared/lib/utils'

const REMARK_PLUGINS = [remarkGfm]
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/
const CONTINUATION_RE = /^(?: {2,}|\t|[-*+] |\d+[.)] |>|\|)/
const ARG_KEYS = 'path,file,filename,filePath,command,cmd,pattern,query,search,url'.split(',')
const MARKDOWN_COMPONENTS = {
  table: ({ node: _node, ...props }: ComponentProps<'table'> & { node?: unknown }) => (
    <div className="typeset-scroll">
      <table {...props} />
    </div>
  )
}

export type AgentToolPart = {
  type: 'tool'
  contentIndex: number
  toolCallId?: string
  name?: string
  arguments?: unknown
  status: 'input-streaming' | 'running' | 'success' | 'error'
  output?: unknown
}
export type AgentWorkPart =
  { type: 'thinking'; contentIndex: number; thinking: string } | AgentToolPart

const StaticMarkdown = memo(function StaticMarkdownInner({ content }: { content: string }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
      {content}
    </ReactMarkdown>
  )
})

export function splitStreamingMarkdownBlocks(source: string) {
  if (source.includes(']: ')) return { committed: [] as string[], tail: source, tailOffset: 0 }
  const committed: string[] = []
  let [blockStart, lastEnd, pos, fenceChar, fenceLen, blank] = [0, 0, 0, '', 0, false]
  for (const raw of source.split('\n')) {
    const end = pos + raw.length
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const fence = FENCE_RE.exec(line)
    const m = fence?.[1]
    if (fence && m) {
      if (!fenceChar) {
        if (blank) {
          committed.push(source.slice(blockStart, lastEnd))
          blockStart = pos
          blank = false
        }
        ;[fenceChar, fenceLen] = [m.charAt(0), m.length]
      } else if (
        m.charAt(0) === fenceChar &&
        m.length >= fenceLen &&
        !line.slice(fence[0].length).trim()
      ) {
        ;[fenceChar, fenceLen] = ['', 0]
      }
      lastEnd = end
    } else if (!fenceChar && !line.trim()) {
      if (pos > blockStart) blank = true
    } else {
      if (!fenceChar && blank) {
        if (!CONTINUATION_RE.test(line)) {
          committed.push(source.slice(blockStart, lastEnd))
          blockStart = pos
        }
        blank = false
      }
      lastEnd = end
    }
    pos = end + 1
  }
  return { committed, tail: source.slice(blockStart), tailOffset: blockStart }
}

export const GeneratedMarkdown = memo(
  function GeneratedMarkdownInner({
    children,
    muted = false,
    animated = false,
    reasoning = false,
    className
  }: {
    children: string
    muted?: boolean
    animated?: boolean
    reasoning?: boolean
    className?: string
  }) {
    'use no memo'
    const committedLength = useRef(0)
    // eslint-disable-next-line react-hooks/refs -- the previous paint frontier selects only new words
    const previousLength = committedLength.current
    useLayoutEffect(() => {
      // eslint-disable-next-line bun/react-no-latest-value-ref -- streaming word-reveal frontier tracks previous paint length during render
      committedLength.current = children.length
    }, [children])
    if (!children.trim()) return null

    const wrapperClass = cn(
      'typeset min-w-0',
      reasoning ? 'typeset-reasoning' : 'typeset-docs',
      muted && 'text-muted-foreground',
      className
    )
    if (!animated) {
      return (
        <div className={wrapperClass}>
          <StaticMarkdown content={children} />
        </div>
      )
    }
    const { committed, tail, tailOffset } = splitStreamingMarkdownBlocks(children)
    return (
      <div className={wrapperClass}>
        {committed.map((block, i) => (
          <StaticMarkdown key={i} content={block} />
        ))}
        {tail ? (
          <ReactMarkdown
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={[createStreamingWordsPlugin(Math.max(0, previousLength - tailOffset))]}
            components={MARKDOWN_COMPONENTS}
          >
            {tail}
          </ReactMarkdown>
        ) : null}
      </div>
    )
  },
  (a, b) =>
    a.children === b.children &&
    a.muted === b.muted &&
    a.reasoning === b.reasoning &&
    a.className === b.className &&
    ((a.animated && !b.animated) || a.animated === b.animated)
)

function ToolPart({ part }: { part: AgentToolPart }) {
  const answers =
    part.name === 'ask_user' && part.status === 'success' ? readAskUserAnswers(part.output) : null
  if (answers) {
    return (
      <div className="typeset typeset-reasoning px-1.5">
        <ol>
          {answers.map((e) => (
            <li key={e.question}>
              <span className="text-muted-foreground">{e.question}</span>{' '}
              <span className="text-foreground font-medium">{e.answer}</span>
            </li>
          ))}
        </ol>
      </div>
    )
  }

  const running = part.status === 'running' || part.status === 'input-streaming'
  const failed = part.status === 'error'
  let raw: string | undefined
  if (part.output !== undefined) {
    try {
      raw = typeof part.output === 'string' ? part.output : JSON.stringify(part.output, null, 2)
    } catch {
      raw = typeof part.output === 'bigint' ? part.output.toString() : '[unserializable]'
    }
  }
  const shown = raw && raw.length > 20_000 ? `${raw.slice(0, 20_000)}\n…` : raw
  const args =
    part.arguments && typeof part.arguments === 'object'
      ? (part.arguments as Record<string, unknown>)
      : null
  const arg = args ? ARG_KEYS.map((k) => args[k]).find((v) => typeof v === 'string') : undefined
  const title = [failed ? 'Échec' : '', part.name?.replaceAll('_', ' ') || 'Outil', arg]
    .filter(Boolean)
    .join(' · ')
  const line = (
    <TraceLine status={running ? 'running' : failed ? 'error' : undefined}>
      <TraceIcon>
        {running ? (
          <LoaderCircleIcon className="animate-spin" />
        ) : failed ? (
          <CircleXIcon />
        ) : (
          <CheckCircle2Icon />
        )}
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
    </TraceLine>
  )
  return !shown ? (
    line
  ) : (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm" variant={failed ? 'destructive' : 'default'}>
          <CodeBlockActions>
            <CodeBlockCopyButton value={shown} />
          </CodeBlockActions>
          <CodeBlockContent className="max-h-64">{shown}</CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function workSummary(parts: AgentWorkPart[], active: boolean, duration?: number): string {
  const tools = parts.filter((p) => p.type === 'tool').length
  if (active) return tools > 0 ? 'Travail en cours' : 'Réflexion'
  const hasThinking = parts.some((p) => p.type === 'thinking' && p.thinking.trim())
  return [
    hasThinking
      ? duration !== undefined
        ? `Réflexion pendant ${duration} seconde${duration > 1 ? 's' : ''}`
        : 'Réflexion terminée'
      : '',
    tools > 0 ? `${tools} outil${tools > 1 ? 's' : ''} utilisé${tools > 1 ? 's' : ''}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

function WorkTraceHeader({ active, label }: { active: boolean; label: string }) {
  return (
    <TraceLine status={active ? 'running' : undefined}>
      {active ? (
        <TraceIcon>
          <LoaderCircleIcon className="animate-spin" />
        </TraceIcon>
      ) : null}
      <TraceTitle>{label}</TraceTitle>
    </TraceLine>
  )
}

export function AgentWorkTrace({
  parts,
  display,
  active,
  duration,
  hold = false
}: {
  parts: AgentWorkPart[]
  display: TraceMode
  active: boolean
  duration?: number
  hold?: boolean
}) {
  const visible = parts.filter((p) =>
    p.type === 'thinking' ? showsThinking(display) && p.thinking.trim() : showsTools(display)
  )
  const [open, setOpen] = useState(display === 'expanded')
  const [syncKey, setSyncKey] = useState(display)
  if (syncKey !== display) {
    setSyncKey(display)
    setOpen(display === 'expanded')
  }
  if (visible.length === 0)
    return active && hold ? (
      <Trace>
        <WorkTraceHeader active={active} label="Réflexion" />
      </Trace>
    ) : null

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <WorkTraceHeader active={active} label={workSummary(visible, active, duration)} />
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {visible.map((part) =>
            part.type === 'thinking' ? (
              <GeneratedMarkdown key={part.contentIndex} muted reasoning animated={active}>
                {part.thinking}
              </GeneratedMarkdown>
            ) : (
              <ToolPart key={`${part.contentIndex}-${part.toolCallId ?? 'pending'}`} part={part} />
            )
          )}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}
