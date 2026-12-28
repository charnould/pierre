const WORDS_OR_WHITESPACE = /\s+|\S+/g
const WHITESPACE_ONLY = /^\s+$/
const SKIPPED_TAGS = new Set(['code', 'pre', 'svg', 'math', 'annotation'])
const STRUCTURAL_TAGS = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'colgroup',
  'ul',
  'ol',
  'dl'
])

type HastNode = {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  position?: { start?: { offset?: number } }
}

function units(v: string) {
  return v.match(WORDS_OR_WHITESPACE) ?? []
}

function countNewWords(node: HastNode, prevLen: number, skipped = false): number {
  const skip = skipped || Boolean(node.tagName && SKIPPED_TAGS.has(node.tagName))
  if (node.type === 'text' && !skip && typeof node.value === 'string') {
    let offset = node.position?.start?.offset ?? 0
    return units(node.value).reduce((n, u) => {
      offset += u.length
      return n + (!WHITESPACE_ONLY.test(u) && offset > prevLen ? 1 : 0)
    }, 0)
  }
  return (node.children ?? []).reduce((n, c) => n + countNewWords(c, prevLen, skip), 0)
}

function transform(
  node: HastNode,
  prevLen: number,
  animateAfter: number,
  state: { count: number; offset: number },
  skipped = false
) {
  const skip = skipped || Boolean(node.tagName && SKIPPED_TAGS.has(node.tagName))
  if (!node.children || skip) return
  node.children = node.children.flatMap<HastNode>((child) => {
    if (child.type === 'text' && node.tagName && STRUCTURAL_TAGS.has(node.tagName)) return child
    if (child.type !== 'text' || typeof child.value !== 'string') {
      transform(child, prevLen, animateAfter, state, skip)
      return child
    }
    let start = child.position?.start?.offset ?? state.offset
    return units(child.value).map((unit) => {
      const end = start + unit.length
      const properties: Record<string, unknown> = {
        'data-pierre-stream-key': `t${start}`
      }
      start = end
      state.offset += unit.length
      if (!WHITESPACE_ONLY.test(unit)) {
        const ordinal = end > prevLen ? state.count++ : -1
        if (ordinal >= animateAfter) {
          properties['data-pierre-stream-animate'] = true
          properties['style'] = `--pierre-stream-delay:${(ordinal - animateAfter) * 40}ms`
        } else properties['data-pierre-stream-shown'] = true
      }
      return {
        type: 'element',
        tagName: 'span',
        properties,
        children: [{ type: 'text', value: unit }]
      }
    })
  })
}

export function createStreamingWordsPlugin(previousLength: number) {
  return () => (tree: HastNode) =>
    transform(tree, previousLength, Math.max(0, countNewWords(tree, previousLength) - 24), {
      count: 0,
      offset: 0
    })
}
