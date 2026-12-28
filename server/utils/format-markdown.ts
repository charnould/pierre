const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/
const HORIZONTAL_RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const ATX_HEADING = /^( {0,3}#{1,6})[ \t]+(.*)$/
const LIST_ITEM = /^([ \t]*(?:[-*+]|\d+[.)]))[ \t]+(.*)$/

function normalizeLine(line: string): string {
  const hasHardBreak = / {2}$/.test(line)
  const trimmed = hasHardBreak ? `${line.replace(/[ \t]+$/, '')}  ` : line.replace(/[ \t]+$/, '')
  if (HORIZONTAL_RULE.test(trimmed)) return trimmed
  const heading = ATX_HEADING.exec(trimmed)
  if (heading) return `${heading[1]} ${heading[2]}`
  const list = LIST_ITEM.exec(trimmed)
  if (list) return `${list[1]} ${list[2]}`
  return trimmed
}

function normalizeMarkdown(source: string): string {
  const cleaned = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!cleaned.trim()) return ''

  const out: string[] = []
  let fenceChar: string | null = null
  let fenceLength = 0

  for (const rawLine of cleaned.split('\n')) {
    if (fenceChar !== null) {
      out.push(rawLine)
      const closeMatch = new RegExp(`^ {0,3}${fenceChar}{${fenceLength},}[ \\t]*$`)
      if (closeMatch.test(rawLine)) {
        fenceChar = null
        fenceLength = 0
      }
      continue
    }

    const open = FENCE_OPEN.exec(rawLine)
    if (open) {
      const marker = open[1]!
      fenceChar = marker[0]!
      fenceLength = marker.length
      out.push(rawLine.replace(/[ \t]+$/, ''))
      continue
    }

    if (!rawLine.trim()) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
      continue
    }

    out.push(normalizeLine(rawLine))
  }

  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  return out.length === 0 ? '' : `${out.join('\n')}\n`
}

export function formatMarkdown(source: string): Promise<string> {
  return Promise.resolve(normalizeMarkdown(source))
}
