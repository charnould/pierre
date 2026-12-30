import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { version } from './package.json' with { type: 'json' }
import { BOOTSTRAP_ADMIN_EMAIL, bootstrapAdmin, purgeExpiredSessions } from './utils/auth'
import { runDueAutomations } from './utils/automations/run'
import { startBulkScheduler, stopBulkScheduler } from './utils/bulk/scheduler/queue'
import { startMailReconciliation } from './utils/channels/index'
import { refreshStaleSmsContacts } from './utils/contacts'
import { closeReadonlyDatastore, openDatastore } from './utils/datastore-db'
import { runDueIntakeDigests } from './utils/intakes/notify'
import { initKnowledgeProjections, scheduleCorePostImport } from './utils/knowledge/projection'
import { initMasterKey } from './utils/master-key'
import { datastorePaths } from './utils/paths'
import { loadProviders } from './utils/providers'
import { setup } from './utils/setup'
import { flushTelemetry } from './utils/telemetry'
import { initVmPool } from './utils/vm-pool'
import { cleanupOrphanedVms, invalidateAllVms } from './utils/vm-registry'

const MINUTES_30 = 30 * 60

function usage(): never {
  console.error('Usage: pierre [--version] | pierre backup | pierre bootstrap-admin')
  process.exit(1)
}

function backup(): void {
  const { root, database } = datastorePaths()
  if (!existsSync(database)) {
    console.error(`Base introuvable: ${database}`)
    process.exit(1)
  }
  const backups = join(root, 'backups')
  mkdirSync(backups, { recursive: true, mode: 0o700 })
  chmodSync(backups, 0o700)
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const destination = join(backups, `datastore-${stamp}.sqlite`)
  if (existsSync(destination)) {
    console.error(`Sauvegarde déjà présente: ${destination}`)
    process.exit(1)
  }
  const db = openDatastore()
  try {
    db.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`)
  } finally {
    db.close()
  }
  chmodSync(destination, 0o600)
  console.log(destination)
}

const COMMAND = Bun.argv[2]

if (COMMAND === '--version' || COMMAND === '-v') {
  console.log(`server-${version}`)
  process.exit(0)
}

if (COMMAND === 'speech-worker') {
  const { runSpeechWorker } = await import('./utils/speech-worker')
  await runSpeechWorker()
  process.exit(0)
}

if (COMMAND === 'backup') {
  backup()
  process.exit(0)
}

if (COMMAND === 'bootstrap-admin') {
  await setup()
  const password = await bootstrapAdmin()
  if (password !== null) console.log(password)
  process.exit(0)
}

if (COMMAND) {
  usage()
} else {
  await setup()
  await initMasterKey()
  await loadProviders()
  if (Bun.env['NODE_ENV'] !== 'production') {
    const devPassword = await bootstrapAdmin(Bun.env['PIERRE_DEV_ADMIN_PASSWORD'] || undefined)
    if (devPassword !== null) {
      console.log(`[PIERRE] Compte initial créé : ${BOOTSTRAP_ADMIN_EMAIL} / ${devPassword}`)
    }
  }
  startBulkScheduler()
  startMailReconciliation()
  await initKnowledgeProjections()
  void scheduleCorePostImport()
  Bun.cron('0 4 * * *', () => {
    try {
      refreshStaleSmsContacts()
    } catch (error) {
      console.error('[cron.refreshStaleSmsContacts]', error)
    }
  })
  Bun.cron('15 4 * * *', () => {
    try {
      purgeExpiredSessions()
    } catch (error) {
      console.error('[cron.purgeExpiredSessions]', error)
    }
  })
  Bun.cron('* * * * *', async () => {
    try {
      await runDueAutomations()
    } catch (error) {
      console.error('[cron.runDueAutomations]', error)
    }
  })
  Bun.cron('* * * * *', () => {
    try {
      runDueIntakeDigests()
    } catch (error) {
      console.error('[cron.runDueIntakeDigests]', error)
    }
  })
  try {
    await cleanupOrphanedVms()
  } catch (error) {
    console.error(error)
  }
  const { createApp } = await import('./app')
  const application = createApp()
  const httpServer = Bun.serve({
    hostname: '127.0.0.1',
    port: Number(Bun.env['BUN_PORT'] ?? 3000) || 3000,
    idleTimeout: 255,
    fetch(request, server) {
      server.timeout(request, MINUTES_30)
      return application.fetch(request)
    }
  })

  let shuttingDown = false
  function shutdown(signal: string) {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[PIERRE] Arrêt demandé (${signal})…`)
    const hardExit = setTimeout(() => process.exit(1), 10_000)
    hardExit.unref()
    stopBulkScheduler()
    void Promise.allSettled([httpServer.stop(), flushTelemetry(), invalidateAllVms()]).finally(
      () => {
        closeReadonlyDatastore()
        clearTimeout(hardExit)
        process.exit(0)
      }
    )
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))

  void prepareVirtualMachines()
}

async function prepareVirtualMachines(): Promise<void> {
  try {
    await initVmPool()
  } catch (error) {
    console.error(error)
  }
}
