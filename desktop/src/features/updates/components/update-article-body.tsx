import { useMemo } from 'react'

import { parseProseMarkdown } from '@/shared/lib/markdown/parse-prose-markdown'

type UpdateArticleBodyProps = {
  markdown: string
}

export function UpdateArticleBody({ markdown }: UpdateArticleBodyProps) {
  const html = useMemo(() => parseProseMarkdown(markdown), [markdown])

  return (
    <div className="typeset typeset-reply text-pretty" dangerouslySetInnerHTML={{ __html: html }} />
  )
}
