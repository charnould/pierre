import type { ActivityModule, CreateActivityBody } from '@pierre/shared/activities'

import { serverApi } from '@/shared/api'
import type { CaseBulkAction } from '@/shared/components/board/case-bulk-action-dialog'
import { toast } from '@/shared/components/ui/toast'

export type CaseBulkResult = {
  succeeded: string[]
  failed: string[]
  stopped: boolean
}
export type PierreMission = Extract<CaseBulkAction, { kind: 'pierre' }>['mission']

const MISSION_TITLES: Record<PierreMission, string> = {
  reponse: 'Réponse possible',
  synthese: 'Synthèse',
  autre: 'Note de Pierre'
}

export function pierreArtifactTitle(mission: PierreMission): string {
  return MISSION_TITLES[mission]
}

export function pierreMissionContext(
  action: Extract<CaseBulkAction, { kind: 'pierre' }>,
  prompts: { reponse: string; synthese: string }
): string {
  return action.mission === 'autre' ? action.instruction.trim() : prompts[action.mission]
}

export function applyTagOperation(
  previous: readonly string[],
  operation: 'add' | 'remove',
  tag: string,
  canonicalize?: (tags: readonly string[]) => string[]
): string[] {
  const norm = canonicalize ?? ((tags: readonly string[]) => [...new Set(tags)])
  const cur = norm(previous)
  return norm(operation === 'add' ? [...cur, tag] : cur.filter((entry) => entry !== tag))
}

export function buildPierreDraftActivity(i: {
  module: ActivityModule
  ref: string
  competence: string
  mission: PierreMission
  content: string
}): CreateActivityBody {
  return {
    module: i.module,
    targetRef: i.ref,
    type: 'brouillon_ia',
    subject: pierreArtifactTitle(i.mission),
    content: i.content,
    competence: i.competence,
    mission: i.mission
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
  const total = input.items.length
  for (let i = 0; i < total; i += 1) {
    const item = input.items[i]
    if (!item) continue
    if (input.shouldStop()) {
      failed.push(...input.items.slice(i).map(input.getId))
      return { succeeded, failed, stopped: true }
    }
    const id = input.getId(item)
    input.onProgress(i + 1, total)
    const ok = id ? await input.apply(item, id).catch(() => false) : false
    if (input.shouldStop() && !ok) {
      failed.push(id, ...input.items.slice(i + 1).map(input.getId))
      return { succeeded, failed, stopped: true }
    }
    ;(ok ? succeeded : failed).push(id)
  }
  return { succeeded, failed, stopped: false }
}

export async function writeCaseActivity(
  url: string | undefined,
  activity: CreateActivityBody
): Promise<boolean> {
  return url && serverApi.createActivity
    ? serverApi.createActivity({ url, ...activity }).then(
        (r) => r != null,
        () => false
      )
    : false
}

export function toastBulkResult(
  result: CaseBulkResult,
  noun: { singular: string; plural: string; feminine?: boolean }
) {
  const done = result.succeeded.length
  const missed = result.failed.length
  function label(n: number) {
    return n > 1 ? noun.plural : noun.singular
  }
  function treated(n: number) {
    return `traité${noun.feminine ? 'e' : ''}${n > 1 ? 's' : ''}`
  }
  const title = result.stopped
    ? done === 0
      ? 'Action interrompue'
      : `Interrompu après ${done} ${label(done)}`
    : missed === 0
      ? `${done} ${label(done)} ${treated(done)}`
      : done === 0
        ? `${missed} ${label(missed)} en échec`
        : `${done} ${treated(done)}, ${missed} en échec`
  toast.add({
    title,
    type: !result.stopped && missed === 0 ? 'success' : 'error'
  })
}
