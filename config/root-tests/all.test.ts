import { test } from 'bun:test'

import { ROOT_SUITES, runSuites } from '../test'

test('all repository suites pass', async () => {
  await runSuites(ROOT_SUITES)
}, 180_000)
