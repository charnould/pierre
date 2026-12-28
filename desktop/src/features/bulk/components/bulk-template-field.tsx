import { type ChangeEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'

import * as cmd from '@/features/bulk/lib/bulk-template-command'
import { Command, CommandGroup, CommandItem, CommandList } from '@/shared/components/ui/command'
import { Input } from '@/shared/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { Textarea } from '@/shared/components/ui/textarea'
import { isComposingEnter } from '@/shared/lib/dom-utils'

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

export function BulkTemplateField(p: {
  id: string
  value: string
  fields: Array<{ value: string; label: string }>
  fieldsLoading: boolean
  fieldsError: string | null
  onChange: (value: string) => void
  multiline?: boolean
}) {
  const multiline = p.multiline ?? true
  const listboxId = useId()
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [trigger, setTrigger] = useState<cmd.SlashFieldTrigger | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const suggestions = trigger ? cmd.filterSlashFields(p.fields, trigger.query) : []

  function sync(next: string, caret: number | null) {
    setTrigger(caret === null ? null : cmd.getSlashFieldTrigger(next, caret))
    setActiveIndex(0)
  }

  function selectField(field: string) {
    const el = fieldRef.current
    if (!el || !trigger) return
    const res = cmd.insertSlashField(p.value, trigger, field, el.selectionStart ?? p.value.length)
    setTrigger(null)
    p.onChange(res.value)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(res.caret, res.caret)
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (!trigger) return
    if (e.key === 'Escape') {
      e.preventDefault()
      setTrigger(null)
      return
    }
    if (suggestions.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex(
        (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length
      )
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !isComposingEnter(e)) {
      e.preventDefault()
      const f = suggestions[activeIndex]
      if (f) selectField(f.value)
    }
  }

  useEffect(() => {
    if (trigger)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-field-index="${activeIndex}"]`)
        ?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, trigger])

  const fieldProps = {
    id: p.id,
    ref: fieldRef,
    value: p.value,
    placeholder: 'Tapez / pour insérer un champ',
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': trigger !== null,
    'aria-controls': listboxId,
    'aria-activedescendant':
      trigger && suggestions[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = multiline ? e.target.value : e.target.value.replace(/\s*\n+\s*/g, ' ')
      p.onChange(next)
      sync(next, e.target.selectionStart)
    },
    onClick: () => sync(p.value, fieldRef.current?.selectionStart ?? null),
    onKeyUp: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (NAV_KEYS.has(e.key)) sync(p.value, fieldRef.current?.selectionStart ?? null)
    },
    onKeyDown,
    onBlur: () => window.setTimeout(() => setTrigger(null), 120)
  }

  return (
    <Popover open={trigger !== null} onOpenChange={(o) => !o && setTrigger(null)} modal={false}>
      <div className="relative" data-slot="bulk-template-field">
        <PopoverTrigger
          render={<span />}
          nativeButton={false}
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none absolute inset-0"
        />
        {multiline ? <Textarea {...fieldProps} rows={4} /> : <Input {...fieldProps} type="text" />}
      </div>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        initialFocus={false}
        finalFocus={fieldRef}
        className="w-(--anchor-width)"
        onMouseDown={(e) => e.preventDefault()}
      >
        <Command shouldFilter={false}>
          <CommandList ref={listRef} id={listboxId} role="listbox" aria-label="Insérer un champ">
            {p.fieldsLoading ? (
              <p className="text-muted-foreground px-2.5 py-2 text-xs">Chargement…</p>
            ) : p.fieldsError ? (
              <p className="text-destructive px-2.5 py-2 text-xs">{p.fieldsError}</p>
            ) : suggestions.length === 0 ? (
              <p className="text-muted-foreground px-2.5 py-2 text-xs">Aucun champ trouvé.</p>
            ) : (
              <CommandGroup>
                {suggestions.map((field, index) => (
                  <CommandItem
                    id={`${listboxId}-option-${index}`}
                    key={field.value}
                    value={field.value}
                    data-field-index={index}
                    aria-selected={index === activeIndex}
                    active={index === activeIndex}
                    onMouseEnter={() => setActiveIndex(index)}
                    onSelect={() => selectField(field.value)}
                  >
                    /{field.value}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
