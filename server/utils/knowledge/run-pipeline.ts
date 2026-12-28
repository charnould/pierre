import { link, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { type ActivityModule } from '../../../shared/activities'
import { parseCoreMeta } from '../../../shared/core-data'
import { intakeTableName } from '../../../shared/intakes'
import { openDatastore } from '../datastore-db'
import { datastorePaths } from '../paths'
import {
  qualificationFingerprints,
  qualifyMissingPrestationsTravaux,
  qualifyMissingReclamations
} from '../qualify-model'
import { timezone } from '../setup-store'
import {
  assertNoOutputCollisions,
  assignedKnowledgeItemKeys,
  coreDataFingerprint,
  knowledgeProjections,
  profileBuildFingerprint
} from './catalog-rules'
import type { KnowledgeDiagnostic, KnowledgeProjection } from './catalog-schema'
import {
  getKnowledgeCatalogSnapshot,
  listKnowledgeSourceContents,
  readOttoCoreMetaBytesInDb
} from './knowledge-sources'
import { listKnowledgeProfiles } from './profiles'
import {
  assertProfileDatabase,
  buildProfileDatabase,
  communityDocuments,
  documentParts,
  type ProfileDocument,
  publishedProfileFingerprint
} from './project-profile'
import { sourceTableName } from './source-tables'

export class KnowledgeCatalogChangedError extends Error {
  constructor() {
    super('Knowledge catalog changed during build')
    this.name = 'KnowledgeCatalogChangedError'
  }
}

export class KnowledgePipelineError extends Error {
  readonly diagnostics: KnowledgeDiagnostic[]
  readonly itemKeys: string[]

  constructor(message: string, diagnostics: KnowledgeDiagnostic[], itemKeys: string[]) {
    super(message)
    this.diagnostics = diagnostics
    this.itemKeys = itemKeys
    this.name = 'KnowledgePipelineError'
  }
}

export type KnowledgePipelineResult = {
  catalogFingerprint: string
  coreFingerprint: string
  diagnostics: KnowledgeDiagnostic[]
  itemKeys: string[]
}

async function publishDatabases(
  databases: ReadonlyArray<{ profileId: string; path: string }>,
  knowledgeRoot: string
): Promise<{ commit: () => Promise<void>; rollback: () => Promise<void> }> {
  const published: Array<{ livePath: string; backupPath: string | null }> = []
  async function rollback() {
    for (const publication of published.toReversed()) {
      if (publication.backupPath) await rename(publication.backupPath, publication.livePath)
      else await rm(publication.livePath, { force: true })
    }
  }
  try {
    for (const candidate of databases) {
      const livePath = join(knowledgeRoot, candidate.profileId, 'db.sqlite')
      await mkdir(dirname(livePath), { recursive: true })
      const backupPath = (await Bun.file(livePath).exists())
        ? `${livePath}.previous-${Bun.randomUUIDv7()}`
        : null
      if (backupPath) await link(livePath, backupPath)
      published.push({ livePath, backupPath })
      await rename(candidate.path, livePath)
    }
  } catch (error) {
    await rollback()
    throw error
  }
  return {
    rollback,
    commit: async () => {
      await Promise.allSettled(
        published.map(({ backupPath }) =>
          backupPath ? rm(backupPath, { force: true }) : Promise.resolve()
        )
      )
    }
  }
}

function documentsFor(
  projections: readonly KnowledgeProjection[],
  community: readonly ProfileDocument[],
  sourcesById: ReadonlyMap<string, ReturnType<typeof listKnowledgeSourceContents>[number]>
): ProfileDocument[] {
  const documents = projections.flatMap((projection) => {
    if (projection.fileType !== 'md' && projection.fileType !== 'docx') return []
    const source = sourcesById.get(projection.sourceId)
    if (!source?.content) {
      throw new Error(`Contenu introuvable : ${projection.title}`)
    }
    return projection.outputName
      ? [{ filename: projection.outputName, ...documentParts(source.content) }]
      : []
  })
  return [...documents, ...community]
}

async function pruneKnowledgeDirectories(
  knowledgeRoot: string,
  activeProfileIds: ReadonlySet<string>
): Promise<void> {
  const liveEntries = await readdir(knowledgeRoot, {
    withFileTypes: true
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  await Promise.all(
    liveEntries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(async (entry) => {
        const dir = join(knowledgeRoot, entry.name)
        if (!activeProfileIds.has(entry.name)) {
          await rm(dir, { recursive: true, force: true })
          return
        }
        const entries = await readdir(dir)
        await Promise.all(
          entries
            .filter((name) => name !== 'db.sqlite')
            .map((name) => rm(join(dir, name), { recursive: true, force: true }))
        )
      })
  )
}

function resolveProfileTimeZone(): string {
  const db = openDatastore({ readonly: true })
  try {
    const raw = readOttoCoreMetaBytesInDb(db)
    if (raw) {
      const parsed = parseCoreMeta(new TextDecoder().decode(raw))
      if (parsed.ok) return parsed.meta.fuseau_horaire_iana
    }
  } catch {
    // fallback to instance timezone
  } finally {
    db.close()
  }
  return timezone()
}

function activitesModulesForProfile(
  profileId: string,
  assigned: readonly KnowledgeProjection[]
): ActivityModule[] {
  if (profileId === 'default') return []
  const coreTables = new Set(assigned.map((p) => p.coreDataTable).filter(Boolean))
  if (
    coreTables.size === 0 &&
    profileId !== 'replies' &&
    profileId !== 'repayment' &&
    profileId !== 'relocation' &&
    profileId !== 'insurance'
  ) {
    return []
  }
  const modules: ActivityModule[] = ['bail']
  if (coreTables.has('ecritures_locataires') || profileId === 'repayment') modules.push('impayes')
  if (coreTables.has('reclamations') || profileId === 'replies') modules.push('reclamations')
  if ((coreTables.has('patrimoine') && coreTables.has('baux')) || profileId === 'relocation') {
    modules.push('relocation')
  }
  if (coreTables.has('baux') || profileId === 'insurance') modules.push('assurances')
  return modules
}

function readQualificationFingerprints(): Map<string, string> {
  const db = openDatastore({ readonly: true })
  try {
    return qualificationFingerprints(db)
  } finally {
    db.close()
  }
}

export async function runKnowledgePipeline(buildId: string): Promise<KnowledgePipelineResult> {
  const paths = datastorePaths()
  const stagingRoot = join(paths.knowledge, '.staging', buildId)
  const diagnostics: KnowledgeDiagnostic[] = []
  let itemKeys: string[] = []
  await rm(stagingRoot, { recursive: true, force: true })
  await mkdir(stagingRoot, { recursive: true })

  try {
    const snapshot = getKnowledgeCatalogSnapshot()
    itemKeys = assignedKnowledgeItemKeys(snapshot)
    const profiles = await listKnowledgeProfiles()
    const knownIds = profiles.map((profile) => profile.id)
    assertNoOutputCollisions(snapshot.sources, new Set(knownIds))
    const projections = knowledgeProjections(snapshot, knownIds)
    const nextCore = coreDataFingerprint(snapshot.sources)

    await qualifyMissingReclamations()
    await qualifyMissingPrestationsTravaux()
    const qualStamps = readQualificationFingerprints()

    const needsCommunity = true
    const community = needsCommunity ? await communityDocuments() : []
    const sourcesById = new Map(listKnowledgeSourceContents().map((item) => [item.id, item]))
    const candidates: Array<{ profileId: string; path: string }> = []

    const baseProfile = {
      id: '_base',
      label: '_base',
      kind: 'skill' as const,
      communityKnowledge: true
    }
    const baseFingerprint = profileBuildFingerprint(baseProfile, [])
    const baseLivePath = join(paths.knowledge, '_base', 'db.sqlite')
    if (publishedProfileFingerprint(baseLivePath) !== baseFingerprint) {
      const baseCandidate = join(stagingRoot, '_base', 'db.sqlite')
      await mkdir(dirname(baseCandidate), { recursive: true })
      buildProfileDatabase({
        path: baseCandidate,
        datastorePath: paths.database,
        sqlTables: [],
        documents: community,
        fingerprint: baseFingerprint
      })
      assertProfileDatabase(baseCandidate)
      candidates.push({ profileId: '_base', path: baseCandidate })
    }

    const profileTimeZone = resolveProfileTimeZone()
    for (const profile of profiles) {
      const assigned = projections.filter((projection) => projection.access === profile.id)
      const profileQuals: Record<string, string> = {}
      if (assigned.some((p) => p.coreDataTable === 'reclamations') && qualStamps.has('carl')) {
        profileQuals['carl'] = qualStamps.get('carl')!
      }
      if (
        assigned.some((p) => p.coreDataTable === 'prestations_travaux') &&
        qualStamps.has('mario')
      ) {
        profileQuals['mario'] = qualStamps.get('mario')!
      }
      const activitesModules = activitesModulesForProfile(profile.id, assigned)
      const fingerprint = profileBuildFingerprint(profile, assigned, profileQuals)
      const livePath = join(paths.knowledge, profile.id, 'db.sqlite')
      if (publishedProfileFingerprint(livePath) === fingerprint) continue
      const candidate = join(stagingRoot, profile.id, 'db.sqlite')
      await mkdir(dirname(candidate), { recursive: true })
      const sqlTables = assigned.flatMap((projection) => {
        if (projection.fileType === 'md' || projection.fileType === 'docx') return []
        if (!projection.outputName) return []
        const source =
          projection.fileType === 'intake'
            ? intakeTableName(projection.outputName)
            : (projection.coreDataTable ?? sourceTableName(projection.sourceId))
        return [{ source, target: projection.outputName }]
      })
      const profileDescriptions = new Map<string, string>()
      for (const projection of assigned) {
        if (projection.outputName && projection.description) {
          profileDescriptions.set(projection.outputName, projection.description)
        }
      }
      if (activitesModules.length > 0 && !profileDescriptions.has('activites')) {
        profileDescriptions.set(
          'activites',
          'Journal unifié des activités métier PIERRE (notes, tâches, messages sortants/entrants, changements de suivi/ERP, dossiers impayés). Zéro PII.'
        )
      }
      buildProfileDatabase({
        path: candidate,
        datastorePath: paths.database,
        sqlTables,
        documents: documentsFor(assigned, profile.communityKnowledge ? community : [], sourcesById),
        fingerprint,
        tableDescriptions: profileDescriptions,
        ...(activitesModules.length > 0
          ? {
              activites: {
                allowedModules: activitesModules,
                timeZone: profileTimeZone
              }
            }
          : {})
      })
      assertProfileDatabase(candidate)
      candidates.push({ profileId: profile.id, path: candidate })
    }

    if (getKnowledgeCatalogSnapshot().fingerprint !== snapshot.fingerprint) {
      throw new KnowledgeCatalogChangedError()
    }
    const publication = await publishDatabases(candidates, paths.knowledge)
    try {
      await publication.commit()
    } catch (error) {
      await publication.rollback()
      throw error
    }
    await pruneKnowledgeDirectories(
      paths.knowledge,
      new Set(['_base', ...profiles.map((profile) => profile.id)])
    )
    return {
      catalogFingerprint: snapshot.fingerprint,
      coreFingerprint: nextCore,
      diagnostics,
      itemKeys
    }
  } catch (error) {
    if (error instanceof KnowledgeCatalogChangedError || error instanceof KnowledgePipelineError) {
      throw error
    }
    throw new KnowledgePipelineError(
      error instanceof Error ? error.message : String(error),
      diagnostics,
      itemKeys
    )
  } finally {
    await rm(stagingRoot, { recursive: true, force: true })
  }
}
