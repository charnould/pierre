import type { IntakeReaderContent } from '@/features/activity/lib/feed-entry'

export type ReaderTarget =
  | { kind: 'update'; slug: string; title: string; date: string }
  | {
      kind: 'intake'
      intakeId: string
      title: string
      date: string
      content: IntakeReaderContent
    }
