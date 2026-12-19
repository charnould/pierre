import { serverApi } from '@/shared/api'
import type { CaseBulkAction } from '@/shared/components/board/case-bulk-action-dialog'
import { toast } from '@/shared/components/ui/toast'
import type { ActivityModule, CreateActivityBody } from '@/shared/types/activities'

export type CaseBulkResult = {
  succeeded: string[]
  failed: string[]
  stopped: boolean
}

export type PierreMission = Extract<CaseBulkAction, { kind: 'pierre' }>['mission']

export function pierreArtifactTitle(mission: PierreMission): string {
  if (mission === 'reponse') return 'Réponse possible'
  if (mission === 'synthese') return 'Synthèse'
  return 'Note de Pierre'
}

export function pierreMissionContext(
  action: Extract<CaseBulkAction, { kind: 'pierre' }>,
  prompts: { reponse: string; synthese: string }
): string {
  if (action.mission === 'reponse') return prompts.reponse
  if (action.mission === 'synthese') return prompts.synthese
  return action.instruction.trim()
}

export function applyTagOperation(
  previous: readonly string[],
  operation: 'add' | 'remove',
  tag: string,
  canonicalize?: (tags: readonly string[]) => string[]
): string[] {
  const current = canonicalize ? canonicalize(previous) : [...new Set(previous)]
  const next = operation === 'add' ? [...current, tag] : current.filter((entry) => entry !== tag)
  return canonicalize ? canonicalize(next) : [...new Set(next)]
}

export function buildPierreDraftActivity(input: {
  module: ActivityModule
  ref: string
  competence: string
  mission: PierreMission
  content: string
}): CreateActivityBody {
  return {
    module: input.module,
    targetRef: input.ref,
    type: 'brouillon_ia',
    subject: pierreArtifactTitle(input.mission),
    content: input.content,
    competence: input.competence,
    mission: input.mission
  }
}

export async function runCaseBulk<T>(input: {
  items: readonly T[]
  getId: (item: T) => string
  shouldStop: () => boolean
  onProgress: (index: number, total: number) => void
  apply: (item: T, id: string) => Promise<boolean>
}): Promise<CaseBulkResult> {
  const succeeded: string[] = []
  const failed: string[] = []
  let stopped = false
  const total = input.items.length

  for (let index = 0; index < total; index += 1) {
    if (input.shouldStop()) {
      stopped = true
      failed.push(...input.items.slice(index).map(input.getId))
      break
    }
    const item = input.items[index]
    const id = input.getId(item)
    input.onProgress(index + 1, total)
    let ok = false
    if (id) {
      try {
        ok = await input.apply(item, id)
      } catch {
        ok = false
      }
    }
    if (input.shouldStop() && !ok) {
      stopped = true
      failed.push(id, ...input.items.slice(index + 1).map(input.getId))
      break
    }
    if (ok) succeeded.push(id)
    else failed.push(id)
  }

  return { succeeded, failed, stopped }
}

export async function writeCaseActivity(
  url: string | undefined,
  activity: CreateActivityBody
): Promise<boolean> {
  if (!url || !serverApi.createActivity) return false
  try {
    return (await serverApi.createActivity({ url, ...activity })) != null
  } catch {
    return false
  }
}

export function toastBulkResult(
  result: CaseBulkResult,
  noun: { singular: string; plural: string; feminine?: boolean }
) {
  const done = result.succeeded.length
  const missed = result.failed.length
  const label = (count: number) => (count > 1 ? noun.plural : noun.singular)
  const treated = (count: number) =>
    noun.feminine ? `traitée${count > 1 ? 's' : ''}` : `traité${count > 1 ? 's' : ''}`

  if (result.stopped) {
    toast.add({
      title: done === 0 ? 'Action interrompue' : `Interrompu après ${done} ${label(done)}`,
      type: 'error'
    })
    return
  }
  if (missed === 0) {
    toast.add({ title: `${done} ${label(done)} ${treated(done)}`, type: 'success' })
    return
  }
  toast.add({
    title:
      done === 0
        ? `${missed} ${label(missed)} en échec`
        : `${done} ${treated(done)}, ${missed} en échec`,
    type: 'error'
  })
}
