import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { generateCoreData, writeCoreData } from '../../../etl/demo'
import { BOOTSTRAP_ADMIN_EMAIL, bootstrapAdmin } from '../../utils/auth'
import { openDatastore } from '../../utils/datastore-db'
import { importCoreDataSqlite } from '../../utils/knowledge/core-import'
import { initKnowledgeProjections, scheduleCorePostImport } from '../../utils/knowledge/projection'
import { datastorePaths } from '../../utils/paths'
import { currentCivilDate } from '../../utils/relocation/change-policy'
import { setup } from '../../utils/setup'
import { timezone } from '../../utils/setup-store'
import { seedDemoScenarios } from './scenarios'
import { seedDemoSetup } from './setup'

export type SeedDemoOptions = {
  today?: string
  skipKnowledgeBuild?: boolean
  adminPassword?: string
}

export type SeedDemoResult = {
  today: string
  adminEmail: string
  adminPassword: string | null
  collaboratorCount: number
  datastorePath: string
}

function assertFreshDemoDatabase(): void {
  if (Bun.env['NODE_ENV'] === 'production') {
    throw new Error('Refus : bun run demo ne peut jamais s’exécuter avec NODE_ENV=production.')
  }

  using db = openDatastore({ readonly: true })
  const activityCount = db
    .query<{ count: number }, []>('SELECT COUNT(*) AS count FROM activites')
    .get()!.count
  const nonAdminCount = db
    .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM users WHERE role != 'admin'")
    .get()!.count

  if (activityCount > 0 || nonAdminCount > 0) {
    const { database } = datastorePaths()
    throw new Error(
      `Base non vierge (${activityCount} activités, ${nonAdminCount} collaborateurs). ` +
        `Supprimez manuellement ${database} avant de relancer bun run demo.`
    )
  }
}

async function importDemoCoreData(today: string): Promise<void> {
  const tmpSqlitePath = join(datastorePaths().root, `.demo-core-${Bun.randomUUIDv7()}.sqlite`)
  try {
    await writeCoreData(tmpSqlitePath, generateCoreData(today))
    await importCoreDataSqlite({ path: tmpSqlitePath, schedulePostImport: false })
  } finally {
    rmSync(tmpSqlitePath, { force: true })
  }
}

export async function seedDemo(options: SeedDemoOptions = {}): Promise<SeedDemoResult> {
  await setup()
  assertFreshDemoDatabase()

  const adminPassword = await bootstrapAdmin(
    options.adminPassword ?? (Bun.env['PIERRE_DEV_ADMIN_PASSWORD'] || undefined)
  )

  await seedDemoSetup()

  const today = options.today ?? currentCivilDate(timezone())
  await importDemoCoreData(today)

  const { adminEmail, collaboratorCount } = await seedDemoScenarios(today)

  if (!options.skipKnowledgeBuild) {
    await initKnowledgeProjections()
    await scheduleCorePostImport()
  }

  return {
    today,
    adminEmail,
    adminPassword,
    collaboratorCount,
    datastorePath: datastorePaths().database
  }
}

if (import.meta.main) {
  const started = performance.now()
  const result = await seedDemo()
  const elapsedSec = ((performance.now() - started) / 1000).toFixed(1)
  console.log(`[PIERRE demo] Base prête en ${elapsedSec}s (${result.today})`)
  console.log(`  Base          : ${result.datastorePath}`)
  console.log(
    `  Admin         : ${result.adminEmail}${result.adminPassword ? ` / ${result.adminPassword}` : ` (mot de passe inchangé)`}`
  )
  console.log(
    `  Collaborateurs: ${result.collaboratorCount} comptes (@demo.pierre-habitat.fr / demo-pierre-2026)`
  )
  if (!result.adminPassword && result.adminEmail === BOOTSTRAP_ADMIN_EMAIL) {
    console.log('  Note          : compte admin existant conservé.')
  }
}
