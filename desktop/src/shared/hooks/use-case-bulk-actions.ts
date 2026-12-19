import { useCallback, useEffect, useRef, useState } from 'react'

import { useWorkflowGeneration } from '@/features/workflow/hooks/use-workflow-generation'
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
import type { ActivityModule, CreateActivityBody } from '@/shared/types/activities'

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
  const generation = useWorkflowGeneration({ url: input.url })
  const stopRef = useRef(false)
  const [progress, setProgress] = useState<CaseBulkProgress | null>(null)
  const inputRef = useRef(input)
  useEffect(() => {
    inputRef.current = input
  })

  const stop = useCallback(() => {
    stopRef.current = true
    generation.cancel()
  }, [generation])

  const run = useCallback(
    async (items: readonly T[], action: CaseBulkAction): Promise<CaseBulkResult> => {
      const cfg = inputRef.current
      stopRef.current = false
      const write = (activity: CreateActivityBody) => writeCaseActivity(cfg.url, activity)

      const result = await runCaseBulk({
        items,
        getId: cfg.getId,
        shouldStop: () => stopRef.current,
        onProgress: (index, total) => setProgress({ index, total }),
        apply: async (item, id) => {
          if (action.kind === 'phase') return cfg.applyPhase(item, id, action.phase, write)
          if (action.kind === 'tag') {
            return cfg.applyTag(item, id, action.operation, action.tag, write)
          }
          const context = pierreMissionContext(action, cfg.missionPrompts)
          if (!context || !cfg.url) return false
          const generated = await generation.generate({
            url: cfg.url,
            conv_id: crypto.randomUUID(),
            payload: JSON.stringify(cfg.pierrePayload(item, id, context)),
            id_skill: cfg.skill,
            files: []
          })
          if (!generated.ok || !generated.output.trim()) return false
          return write(
            buildPierreDraftActivity({
              module: cfg.module,
              ref: id,
              competence: cfg.skill,
              mission: action.mission,
              content: generated.output.trim()
            })
          )
        }
      })

      setProgress(null)
      if (cfg.url && result.succeeded.length > 0) await cfg.onSucceeded?.(result.succeeded)
      return result
    },
    [generation]
  )

  return { progress, running: progress != null, stop, run }
}
