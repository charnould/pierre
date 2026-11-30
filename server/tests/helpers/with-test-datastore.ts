import { afterAll, afterEach, beforeAll, beforeEach } from 'bun:test'
import { mkdir, rm } from 'node:fs/promises'

import { migrate_datastore } from '../../utils/migrations'
import { setDatastoreRoot, testDatastorePaths } from '../../utils/paths'
import { setup } from '../../utils/setup'

export type TestDatastorePaths = ReturnType<typeof testDatastorePaths>

export interface WithTestDatastoreOptions {
  /** Reset the datastore once per suite (`all`) or before every test (`each`). Default: `'all'`. */
  scope?: 'all' | 'each'
  /** How to initialize SQLite after creating the root directory. Default: `'setup'`. */
  init?: 'setup' | 'migrate' | 'none'
  /** Runs after datastore initialization (in `beforeAll` for `all`, or `beforeEach` for `each`). */
  afterInit?: (paths: TestDatastorePaths) => void | Promise<void>
  /** Runs before datastore cleanup (in `afterAll` for `all`, or `afterEach` for `each`). */
  beforeCleanup?: (paths: TestDatastorePaths) => void | Promise<void>
}

export function withTestDatastore(
  label: string,
  options: WithTestDatastoreOptions = {}
): TestDatastorePaths {
  const { scope = 'all', init = 'setup', afterInit, beforeCleanup } = options
  const paths = testDatastorePaths(label)

  const initialize = async () => {
    setDatastoreRoot(paths.root)
    await rm(paths.root, { recursive: true, force: true })
    await mkdir(paths.root, { recursive: true })
    if (init === 'setup') await setup()
    else if (init === 'migrate') await migrate_datastore(paths.database)
    await afterInit?.(paths)
  }

  const cleanup = async () => {
    await beforeCleanup?.(paths)
    await rm(paths.root, { recursive: true, force: true })
  }

  if (scope === 'each') {
    beforeAll(() => {
      setDatastoreRoot(paths.root)
    })
    beforeEach(initialize)
    afterEach(cleanup)
    afterAll(async () => {
      setDatastoreRoot(null)
      await rm(paths.root, { recursive: true, force: true })
    })
  } else {
    beforeAll(initialize)
    afterAll(async () => {
      await cleanup()
      setDatastoreRoot(null)
    })
  }

  return paths
}
