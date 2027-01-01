import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { OrgUserListItem } from '@/shared/components/org-user-list-item'
import { AgentAvatar } from '@/shared/components/timeline/timeline-actor-avatar'
import { Command, CommandGroup, CommandItem, CommandList } from '@/shared/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { Textarea } from '@/shared/components/ui/textarea'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import {
  filterMentionSuggestions,
  getMentionTriggerAtCaret,
  insertMentionAt,
  type MentionTrigger
} from '@/shared/lib/activities/mentions'
import { isComposingEnter } from '@/shared/lib/dom-utils'
import { cn } from '@/shared/lib/utils'

export function MentionTextarea(p: {
  id?: string
  'aria-label'?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  rows?: number
  disabled?: boolean
  url?: string
}) {
  const listboxId = useId()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const { users: orgUsers, loading: usersLoading } = useOrgUsers(p.url)
  const agent = useAgentIdentity()
  const suggestions = trigger ? filterMentionSuggestions(orgUsers, trigger.query, agent) : []
  const open = trigger !== null

  function sync(text: string, caret: number) {
    setTrigger(getMentionTriggerAtCaret(text, caret))
    setActiveIndex(0)
  }

  function selectMention(handle: string) {
    if (!trigger || !textareaRef.current) return
    const { nextText, nextCaret } = insertMentionAt(
      p.value,
      trigger,
      handle,
      textareaRef.current.selectionStart ?? p.value.length
    )
    p.onChange(nextText)
    setTrigger(null)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(nextCaret, nextCaret)
    })
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!trigger) return
    if (e.key === 'Escape') {
      e.preventDefault()
      return setTrigger(null)
    }
    if (!suggestions.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex(
        (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length
      )
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !isComposingEnter(e)) {
      e.preventDefault()
      const s = suggestions[activeIndex]
      if (s) selectMention(s.kind === 'agent' ? s.handle : s.user.login)
    }
  }

  useEffect(() => {
    if (open) {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-mention-index="${activeIndex}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIndex, open])

  return (
    <Popover open={open} onOpenChange={(next) => !next && setTrigger(null)} modal={false}>
      <div className="relative">
        <PopoverTrigger
          render={<span />}
          nativeButton={false}
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none absolute inset-0"
        />
        <Textarea
          id={p.id}
          ref={textareaRef}
          role="combobox"
          aria-label={p['aria-label']}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && suggestions[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined
          }
          value={p.value}
          disabled={p.disabled}
          placeholder={p.placeholder}
          rows={p.rows ?? 3}
          className={cn('resize-none', p.className)}
          onChange={(e) => {
            p.onChange(e.target.value)
            sync(e.target.value, textareaRef.current?.selectionStart ?? e.target.value.length)
          }}
          onClick={(e) => sync(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
          onKeyUp={(e) =>
            ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) &&
            sync(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)
          }
          onKeyDown={handleKeyDown}
          onBlur={() => window.setTimeout(() => setTrigger(null), 120)}
        />
      </div>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        initialFocus={false}
        finalFocus={textareaRef}
        className="w-(--anchor-width)"
        onMouseDown={(e) => e.preventDefault()}
      >
        <Command shouldFilter={false}>
          <CommandList
            id={listboxId}
            ref={listRef}
            role="listbox"
            aria-label="Mentionner un collègue"
          >
            {suggestions.length === 0 && !usersLoading ? (
              <p className="text-muted-foreground px-2.5 py-2 text-xs">
                Aucun collaborateur trouvé.
              </p>
            ) : (
              <>
                <CommandGroup>
                  {suggestions.map((s, index) => {
                    const handle = s.kind === 'agent' ? s.handle : s.user.login
                    return (
                      <CommandItem
                        id={`${listboxId}-option-${index}`}
                        key={`${s.kind}:${handle}`}
                        value={handle}
                        data-mention-index={index}
                        aria-selected={index === activeIndex}
                        active={index === activeIndex}
                        onMouseEnter={() => setActiveIndex(index)}
                        onSelect={() => selectMention(handle)}
                      >
                        {s.kind === 'agent' ? (
                          <span className="flex min-w-0 items-center gap-2">
                            <AgentAvatar size="sm" />
                            <span className="flex min-w-0 flex-col items-start">
                              <span className="truncate font-medium">{s.name}</span>
                              <span className="text-muted-foreground truncate text-xs">
                                {s.handle}
                              </span>
                            </span>
                          </span>
                        ) : (
                          <OrgUserListItem user={s.user} />
                        )}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
                {usersLoading && (
                  <p className="text-muted-foreground px-2.5 py-2 text-xs">
                    Chargement des collaborateurs…
                  </p>
                )}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
