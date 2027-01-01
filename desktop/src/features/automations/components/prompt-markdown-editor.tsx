import {
  Bold,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Quote,
  Table2
} from 'lucide-react'
import { type ComponentType, type RefObject, useEffect, useRef } from 'react'

import { Button } from '@/shared/components/ui/button'
import { ButtonGroup } from '@/shared/components/ui/button-group'
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/shared/components/ui/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'

export type MarkdownReader = { read: () => string }

type Action = {
  label: string
  icon: ComponentType<{ className?: string }>
  apply: (value: string, start: number, end: number) => { value: string; caret: number }
}

function wrapSelection(prefix: string, suffix = prefix): Action['apply'] {
  return (value, start, end) => {
    const selected = value.slice(start, end)
    const next = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`
    return { value: next, caret: start + prefix.length + selected.length }
  }
}

function prefixLine(prefix: string): Action['apply'] {
  return (value, start) => {
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const next = `${value.slice(0, lineStart)}${prefix}${value.slice(lineStart)}`
    return { value: next, caret: start + prefix.length }
  }
}

const TOOLBAR_GROUPS: readonly (readonly Action[])[] = [
  [
    { label: 'Titre 1', icon: Heading1, apply: prefixLine('# ') },
    { label: 'Titre 2', icon: Heading2, apply: prefixLine('## ') },
    { label: 'Titre 3', icon: Heading3, apply: prefixLine('### ') }
  ],
  [
    { label: 'Gras', icon: Bold, apply: wrapSelection('**') },
    { label: 'Italique', icon: Italic, apply: wrapSelection('*') }
  ],
  [
    { label: 'Liste à puces', icon: List, apply: prefixLine('- ') },
    { label: 'Liste numérotée', icon: ListOrdered, apply: prefixLine('1. ') },
    { label: 'Citation', icon: Quote, apply: prefixLine('> ') },
    {
      label: 'Bloc de code',
      icon: Code2,
      apply: wrapSelection('\n```\n', '\n```\n')
    },
    {
      label: 'Tableau',
      icon: Table2,
      apply: (value, start, end) => {
        const snippet = '\n| Colonne 1 | Colonne 2 |\n| --- | --- |\n|  |  |\n'
        return {
          value: `${value.slice(0, start)}${snippet}${value.slice(end)}`,
          caret: start + snippet.length
        }
      }
    }
  ]
]

export function PromptMarkdownEditor({
  id,
  value,
  onChange,
  placeholder,
  className,
  lines,
  readerRef
}: {
  id?: string
  value: string
  onChange?: (markdown: string) => void
  placeholder?: string
  className?: string
  lines?: { min: number; max?: number }
  readerRef?: RefObject<MarkdownReader | null>
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!readerRef) return
    readerRef.current = { read: () => textareaRef.current?.value ?? value }
    return () => {
      readerRef.current = null
    }
  }, [readerRef, value])

  function runAction(action: Action) {
    const el = textareaRef.current
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    const next = action.apply(value, start, end)
    onChange?.(next.value)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    <InputGroup className={cn('h-auto flex-col items-stretch overflow-hidden', className)}>
      <InputGroupAddon align="block-start" className="flex-wrap">
        {TOOLBAR_GROUPS.map((group, groupIndex) => (
          <ButtonGroup key={groupIndex}>
            {group.map((action) => {
              const Icon = action.icon
              return (
                <Tooltip key={action.label}>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={action.label}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => runAction(action)}
                      />
                    }
                  >
                    <Icon />
                  </TooltipTrigger>
                  <TooltipContent>{action.label}</TooltipContent>
                </Tooltip>
              )
            })}
          </ButtonGroup>
        ))}
      </InputGroupAddon>
      <InputGroupTextarea
        ref={textareaRef}
        id={id}
        value={value}
        rows={lines?.min ?? 10}
        data-min-lines={lines?.min}
        placeholder={placeholder}
        onChange={(e) => onChange?.(e.target.value)}
        className="min-h-0 flex-1 resize-none"
      />
    </InputGroup>
  )
}
