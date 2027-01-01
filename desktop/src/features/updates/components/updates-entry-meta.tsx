import { formatUpdateDate } from '@/features/updates/lib/github-updates'

export function UpdatesEntryMeta({ date }: { date: string }) {
  return (
    <span className="text-muted-foreground text-xs tabular-nums">{formatUpdateDate(date)}</span>
  )
}
