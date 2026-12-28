import { describe, expect, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

import {
  type AgentWorkPart,
  AgentWorkTrace,
  splitStreamingMarkdownBlocks
} from './agent-work-trace'

const parts: AgentWorkPart[] = [
  { type: 'thinking', contentIndex: 0, thinking: 'Analyse du dossier.' },
  {
    type: 'tool',
    contentIndex: 1,
    toolCallId: 'call-1',
    name: 'sqlite3',
    status: 'success',
    output: '1 ligne'
  }
]

describe('AgentWorkTrace', () => {
  test('hides the whole trace in none mode', () => {
    const markup = renderToStaticMarkup(
      <AgentWorkTrace parts={parts} display="none" active={false} duration={2} />
    )
    expect(markup).toBe('')
  })

  test('shows tools only in tools mode', () => {
    const markup = renderToStaticMarkup(
      <AgentWorkTrace parts={parts} display="tools" active={false} duration={2} />
    )
    expect(markup).toContain('1 outil utilisé')
    expect(markup).not.toContain('Analyse du dossier.')
    expect(markup).not.toContain('Réflexion pendant')
  })

  test('keeps collapsed traces closed', () => {
    const markup = renderToStaticMarkup(
      <AgentWorkTrace parts={parts} display="collapsed" active={false} duration={2} />
    )
    expect(markup).toContain('Réflexion pendant 2 secondes · 1 outil utilisé')
    expect(markup).not.toContain('data-open')
  })

  test('keeps Réflexion while active with no visible parts', () => {
    const waiting = renderToStaticMarkup(
      <AgentWorkTrace parts={[]} display="expanded" active hold duration={undefined} />
    )
    const emptyThinking = renderToStaticMarkup(
      <AgentWorkTrace
        parts={[{ type: 'thinking', contentIndex: 0, thinking: '  ' }]}
        display="expanded"
        active
        hold
      />
    )
    const withoutHold = renderToStaticMarkup(
      <AgentWorkTrace parts={[]} display="expanded" active />
    )
    const hidden = renderToStaticMarkup(
      <AgentWorkTrace parts={[]} display="expanded" active={false} hold />
    )
    expect(waiting).toContain('Réflexion')
    expect(waiting).toContain('animate-spin')
    expect(waiting).toContain('lucide-')
    expect(waiting).not.toContain('Réflexion pendant')
    expect(emptyThinking).toContain('Réflexion')
    expect(emptyThinking).not.toContain('Analyse')
    expect(withoutHold).toBe('')
    expect(hidden).toBe('')
  })

  test('keeps expanded traces open after the turn ends', () => {
    const markup = renderToStaticMarkup(
      <AgentWorkTrace parts={parts} display="expanded" active={false} duration={2} />
    )
    expect(markup).toContain('Réflexion pendant 2 secondes · 1 outil utilisé')
    expect(markup).toContain('Analyse du dossier.')
    expect(markup).toContain('sqlite3')
    expect(markup).toContain('lucide-')
    expect(markup).toContain('typeset-reasoning')
    expect(markup).toContain('data-slot="trace-collapsible-trigger"')
    expect(markup).toContain('sqlite3')
    expect(markup).not.toContain('Afficher le résultat')
    expect(markup).not.toContain('Terminé')
  })
})

describe('splitStreamingMarkdownBlocks', () => {
  test('commits completed paragraphs and keeps only the active tail', () => {
    const source = 'First paragraph.\n\nSecond paragraph.\n\nActive tail'
    const result = splitStreamingMarkdownBlocks(source)
    expect(result.committed).toEqual(['First paragraph.', 'Second paragraph.'])
    expect(result.tail).toBe('Active tail')
    expect(source.slice(result.tailOffset)).toBe('Active tail')
  })

  test('never splits inside an open fenced code block', () => {
    const source = 'Intro\n\n```ts\nconst a = 1\n\nconst b = 2'
    const result = splitStreamingMarkdownBlocks(source)
    expect(result.committed).toEqual(['Intro'])
    expect(result.tail).toBe('```ts\nconst a = 1\n\nconst b = 2')
  })

  test('keeps loose lists together as a single block', () => {
    const source = '- item 1\n\n- item 2\n\nClosing paragraph'
    const result = splitStreamingMarkdownBlocks(source)
    expect(result.committed).toEqual(['- item 1\n\n- item 2'])
    expect(result.tail).toBe('Closing paragraph')
  })

  test('falls back to single block when reference link definitions exist', () => {
    const source = 'See [doc][1].\n\n[1]: https://example.test'
    const result = splitStreamingMarkdownBlocks(source)
    expect(result).toEqual({ committed: [], tail: source, tailOffset: 0 })
  })
})
