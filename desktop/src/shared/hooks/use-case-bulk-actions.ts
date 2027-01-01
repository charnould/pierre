import type { ActivityModule, CreateActivityBody } from '@pierre/shared/activities'
import { useCallback, useEffect, useRef, useState } from 'react'

import type {
  CaseBulkAction,
  CaseBulkProgress
} from '@/shared/components/board/case-bulk-action-dialog'
import {
  buildPierreDraftActivity,
  type CaseBulkResult,
  pierreMissionContext,
  runCaseBulk,
  writeCaseActivity
} from '@/shared/lib/board-bulk'
import { generateWorkflowText } from '@/shared/lib/workflow-stream'

export function useCaseBulkActions<T>(input: {
  url: string | undefined
  module: ActivityModule
  skill: string
  missionPrompts: { reponse: string; synthese: string }
  getId: (item: T) => string
  pierrePayload: (item: T, id: string, context: string) => Record<string, unknown>
  applyPhase: (
    item: T,
    id: string,
    phase: string,
    write: (activity: CreateActivityBody) => Promise<boolean>
  ) => Promise<boolean>
  applyTag: (
    item: T,
    id: string,
    operation: 'add' | 'remove',
    tag: string,
    write: (activity: CreateActivityBody) => Promise<boolean>
  ) => Promise<boolean>
  onSucceeded?: (succeededIds: readonly string[]) => void | Promise<void>
}) {
  const abortRef = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<CaseBulkProgress | null>(null)

  const stop = useCallback(() => abortRef.current?.abort(), [])
  useEffect(() => stop, [stop])

  const run = useCallback(
    async (items: readonly T[], action: CaseBulkAction): Promise<CaseBulkResult> => {
      const cfg = input
      const { signal } = (abortRef.current = new AbortController())
      function write(activity: CreateActivityBody) {
        return writeCaseActivity(cfg.url, activity)
      }

      const result = await runCaseBulk({
        items,
        getId: cfg.getId,
        shouldStop: () => signal.aborted,
        onProgress: (index, total) => setProgress({ index, total }),
        apply: async (item, id) => {
          if (action.kind === 'phase') return cfg.applyPhase(item, id, action.phase, write)
          if (action.kind === 'tag') {
            return cfg.applyTag(item, id, action.operation, action.tag, write)
          }
          const context = pierreMissionContext(action, cfg.missionPrompts)
          if (!context || !cfg.url) return false
          const content = await generateWorkflowText(
            cfg.url,
            { skillId: cfg.skill, payload: cfg.pierrePayload(item, id, context) },
            signal
          )
          if (!content) return false
          return write(
            buildPierreDraftActivity({
              module: cfg.module,
              ref: id,
              competence: cfg.skill,
              mission: action.mission,
              content
            })
          )
        }
      })

      setProgress(null)
      if (cfg.url && result.succeeded.length > 0) await cfg.onSucceeded?.(result.succeeded)
      return result
    },
    [input]
  )

  return { progress, running: progress != null, stop, run }
}
