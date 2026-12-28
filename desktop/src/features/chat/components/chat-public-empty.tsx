export function ChatPublicEmpty(p: {
  examples: string[]
  onExample: (text: string) => void
  onPreview?: (text: string | null) => void
}) {
  if (!p.examples.length) return null
  return (
    <div className="border-border bg-popover text-popover-foreground w-full rounded-xl border">
      <ul className="divide-border/60 divide-y" aria-label="Questions proposées">
        {p.examples.map((example) => (
          <li key={example}>
            {/* eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md raw suggestion button */}
            <button
              type="button"
              dir="auto"
              className="hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-ring/50 w-full px-3 py-2.5 text-start text-sm leading-snug outline-none focus-visible:ring-3"
              onMouseEnter={() => p.onPreview?.(example)}
              onMouseLeave={() => p.onPreview?.(null)}
              onFocus={() => p.onPreview?.(example)}
              onBlur={() => p.onPreview?.(null)}
              onClick={() => p.onExample(example)}
            >
              {example}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
