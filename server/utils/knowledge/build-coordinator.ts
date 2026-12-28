import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { datastorePaths } from '../paths'
import { knowledgeProjections, profileBuildFingerprint } from './catalog-rules'
import type { KnowledgeBuild, KnowledgeBuildTrigger, KnowledgeDiagnostic } from './catalog-schema'
import {
  completeKnowledgeBuild,
  createKnowledgeBuild,
  failInterruptedKnowledgeBuilds,
  getActiveKnowledgeBuild,
  getKnowledgeBuild,
  listKnowledgeBuilds,
  purgeOldKnowledgeBuilds,
  updateKnowledgeBuild
} from './knowledge-builds'
import { getKnowledgeCatalogSnapshot } from './knowledge-sources'
import { pruneExpiredOttoSessions } from './otto-staging'
import { listKnowledgeProfiles } from './profiles'
import { publishedProfileFingerprint } from './project-profile'
import {
  KnowledgeCatalogChangedError,
  KnowledgePipelineError,
  runKnowledgePipeline
} from './run-pipeline'

const PROCESS_ID = Bun.randomUUIDv7()
let worker: Promise<void> | null = null
let currentBuild: KnowledgeBuild | null = null
let pending: {
  trigger: KnowledgeBuildTrigger
  requestedBy: string | null
} | null = null

function changesCatalog(trigger: KnowledgeBuildTrigger): boolean {
  return (
    trigger === 'otto' ||
    trigger === 'patch' ||
    trigger === 'delete' ||
    trigger === 'chatbot' ||
    trigger === 'intake'
  )
}

async function executeBuild(build: KnowledgeBuild): Promise<void> {
  const heartbeat = setInterval(() => {
    try {
      updateKnowledgeBuild(build.id, { heartbeatAt: new Date().toISOString() })
    } catch (error) {
      console.error('[knowledge.heartbeat]', error)
    }
  }, 30_000)
  heartbeat.unref?.()

  try {
    updateKnowledgeBuild(build.id, {
      status: 'running',
      startedAt: new Date().toISOString(),
      ownerId: PROCESS_ID,
      heartbeatAt: new Date().toISOString()
    })
    while (true) {
      updateKnowledgeBuild(build.id, { heartbeatAt: new Date().toISOString() })
      let result: Awaited<ReturnType<typeof runKnowledgePipeline>>
      try {
        result = await runKnowledgePipeline(build.id)
      } catch (error) {
        if (error instanceof KnowledgeCatalogChangedError) continue
        throw error
      }
      completeKnowledgeBuild(build.id, {
        catalogFingerprint: result.catalogFingerprint,
        coreFingerprint: result.coreFingerprint,
        diagnostics: result.diagnostics,
        items: result.itemKeys.map((key) => ({ key, status: 'succeeded' }))
      })
      return
    }
  } catch (error) {
    console.error('❌ Knowledge build failed', error)
    const diagnostics: KnowledgeDiagnostic[] =
      error instanceof KnowledgePipelineError
        ? error.diagnostics
        : [
            {
              level: 'error',
              code: 'build_failed',
              message: error instanceof Error ? error.message : String(error),
              subject: null
            }
          ]
    const items =
      error instanceof KnowledgePipelineError
        ? error.itemKeys.map((key) => ({ key, status: 'failed' as const }))
        : build.items
    updateKnowledgeBuild(build.id, {
      status: 'failed',
      finishedAt: new Date().toISOString(),
      items,
      diagnostics
    })
  } finally {
    clearInterval(heartbeat)
  }
}

function startWorker(build: KnowledgeBuild): void {
  currentBuild = build
  worker = executeBuild(build).finally(() => {
    worker = null
    currentBuild = null
    const next = pending
    pending = null
    if (next) requestKnowledgeBuild(next.trigger, next.requestedBy)
  })
}

export function requestKnowledgeBuild(
  trigger: KnowledgeBuildTrigger,
  requestedBy: string | null
): KnowledgeBuild {
  failInterruptedKnowledgeBuilds()

  if (worker) {
    if (changesCatalog(trigger)) pending = { trigger, requestedBy }
    const active = currentBuild ?? getActiveKnowledgeBuild()
    if (!active) throw new Error('Knowledge build worker is running without a lease')
    return active
  }

  purgeOldKnowledgeBuilds()
  const previous = listKnowledgeBuilds()[0]
  let build: KnowledgeBuild
  try {
    build = createKnowledgeBuild(trigger, requestedBy, PROCESS_ID, previous?.items ?? [])
  } catch (error) {
    const active = getActiveKnowledgeBuild()
    if (!active) throw error
    return active
  }
  startWorker(build)
  return build
}

/** Attend la passe déclenchée par cet appel, y compris celle enchaînée si un build tournait déjà. */
export async function awaitKnowledgeBuild(
  trigger: KnowledgeBuildTrigger,
  requestedBy: string | null
): Promise<void> {
  requestKnowledgeBuild(trigger, requestedBy)
  let run = worker
  while (run) {
    const current = run
    await current
    run = worker !== current ? worker : null
  }
  const latest = listKnowledgeBuilds()[0]
  if (latest?.status === 'failed') {
    throw new Error(latest.diagnostics.at(-1)?.message ?? 'Knowledge build failed')
  }
}

/** Build uniquement si au moins un profil actif n’a pas encore de base à jour. */
export async function syncKnowledgeProfiles(): Promise<void> {
  const profiles = await listKnowledgeProfiles()
  if (profiles.length === 0) return
  const snapshot = getKnowledgeCatalogSnapshot()
  const projections = knowledgeProjections(
    snapshot,
    profiles.map((profile) => profile.id)
  )
  const knowledgeRoot = datastorePaths().knowledge
  const needsBuild = profiles.some((profile) => {
    const assigned = projections.filter((projection) => projection.access === profile.id)
    const expected = profileBuildFingerprint(profile, assigned)
    return publishedProfileFingerprint(join(knowledgeRoot, profile.id, 'db.sqlite')) !== expected
  })
  if (needsBuild) await awaitKnowledgeBuild('chatbot', null)
}

export async function cleanupKnowledgeStaging(): Promise<void> {
  await pruneExpiredOttoSessions()
  const stagingRoot = join(datastorePaths().knowledge, '.staging')
  const entries = await readdir(stagingRoot, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    }
  )
  await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const build = getKnowledgeBuild(entry.name)
        if (build?.status === 'queued' || build?.status === 'running') return
        await rm(join(stagingRoot, entry.name), {
          recursive: true,
          force: true
        })
      })
  )
}

export async function initializeKnowledgeBuildCoordinator(): Promise<KnowledgeBuild> {
  // A fresh process cannot resume work owned by the previous in-memory worker.
  failInterruptedKnowledgeBuilds(new Date(Date.now() + 1))
  await cleanupKnowledgeStaging()
  return requestKnowledgeBuild('startup', null)
}
