import { GeneratedMarkdown } from '@/shared/components/agent-work-trace'

export function UpdateArticleBody({ markdown }: { markdown: string }) {
  return (
    <div className="typeset typeset-reply text-pretty">
      <GeneratedMarkdown>{markdown}</GeneratedMarkdown>
    </div>
  )
}
