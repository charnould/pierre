import { existsSync } from 'node:fs'

import { type ModelName } from '../../../shared/models.ts'
import { syncCaddy } from '../lib/caddy.ts'
import { isConfigured } from '../lib/config.ts'
import { commandVersion, releaseParts, versionGreater } from '../lib/github.ts'
import { CLI_MODEL_META, CLI_MODELS, ensureLatestModel, type ModelInstall } from '../lib/models.ts'
import {
  activateServerRelease,
  currentServerRelease,
  findServerRelease,
  publishServerBundle,
  serverInstalled
} from '../lib/server-bundle.ts'
import { printServiceFailure, waitForBody, writeServerUnit } from '../lib/server-service.ts'
import { ensureSmolvm } from '../lib/smolvm-runtime.ts'
import { CommandFailed, type Context, must } from '../lib/system.ts'
import { done, failed, spin } from '../lib/text.ts'
import { restart } from './restart.ts'

async function refreshModel(
  ctx: Context,
  name: ModelName
): Promise<'current' | 'installed' | 'unchanged' | 'unavailable' | 'failed'> {
  const meta = CLI_MODEL_META[name]
  try {
    const result = await spin(
      ctx,
      meta.step,
      () => ensureLatestModel(ctx, name),
      (install: ModelInstall) => {
        if (!install.tag) return meta.step
        return install.status === 'current'
          ? `${install.tag} est déjà à jour.`
          : `${install.tag} est installé.`
      }
    )
    return result.status
  } catch (error) {
    const message = error instanceof Error ? error.message : meta.failed
    failed(ctx, message)
    return 'failed'
  }
}

async function refreshAllModels(ctx: Context): Promise<ModelName[] | null> {
  const installed: ModelName[] = []
  for (const name of CLI_MODELS) {
    const status = await refreshModel(ctx, name)
    if (status === 'failed') return null
    if (status === 'installed') installed.push(name)
  }
  return installed
}

function formatInstalledSummary(installed: readonly ModelName[]): string {
  const labels = installed.map((name) => CLI_MODEL_META[name].installedSubject)
  const first = labels[0]!
  const capitalized = first.charAt(0).toUpperCase() + first.slice(1)
  if (labels.length === 1) {
    const verb = installed[0] === 'speech' ? 'est installée.' : 'est installé.'
    return `${capitalized} ${verb}`
  }
  const rest = labels.slice(1)
  const joined = [capitalized, ...rest.slice(0, -1)].join(', ') + ` et ${rest.at(-1)}`
  return `${joined} sont installés.`
}

async function installedVersion(ctx: Context): Promise<string> {
  if (!existsSync(ctx.runtime.paths.bin)) return ''
  return commandVersion(ctx, ctx.runtime.paths.bin)
}

async function finishCurrent(ctx: Context, current: string): Promise<number> {
  const installed = await refreshAllModels(ctx)
  if (installed === null) return 1
  try {
    await ensureSmolvm(ctx)
  } catch {
    failed(ctx, 'La mise à jour du moteur a échoué. Le serveur est inchangé.')
    return 1
  }
  try {
    await syncCaddy(ctx)
  } catch {
    failed(ctx, 'La mise à jour de Caddy a échoué.')
    return 1
  }
  if (installed.length > 0 && isConfigured(ctx.runtime)) return restart(ctx)
  if (installed.length > 0) {
    done(ctx, formatInstalledSummary(installed))
    return 0
  }
  done(ctx, `${current} est déjà à jour.`)
  return 0
}

export async function updateServer(ctx: Context): Promise<number> {
  if (!serverInstalled(ctx)) {
    failed(ctx, 'Les services ne sont pas installés.')
    return 1
  }
  const current = await installedVersion(ctx)
  if (!releaseParts(current)) {
    failed(ctx, 'La version installée est illisible.')
    return 1
  }
  let tag: string | null
  try {
    tag = await findServerRelease(ctx)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Impossible de connaître la dernière version stable.'
    failed(ctx, message)
    return 1
  }
  if (!tag) {
    failed(ctx, 'Impossible de connaître la dernière version stable.')
    return 1
  }
  if (!versionGreater(tag, current)) {
    return finishCurrent(ctx, current)
  }
  return installServerRelease(ctx, tag)
}

async function installServerRelease(ctx: Context, tag: string): Promise<number> {
  if ((await refreshAllModels(ctx)) === null) return 1
  try {
    await ensureSmolvm(ctx)
  } catch {
    failed(ctx, 'La mise à jour du moteur a échoué. Le serveur est inchangé.')
    return 1
  }
  const configured = isConfigured(ctx.runtime)
  const previous = currentServerRelease(ctx)
  if (!previous) {
    failed(ctx, 'La version installée est illisible.')
    return 1
  }
  let published = ''
  try {
    published = await spin(ctx, tag, () => publishServerBundle(ctx, tag))
  } catch {
    failed(ctx, 'La release est incomplète ou invalide. Le serveur installé est inchangé.')
    return 1
  }
  let transitionStarted = false
  try {
    await spin(ctx, 'Activation', async () => {
      if (configured) await must(ctx.runtime, 'systemctl', ['stop', 'pierre'])
      transitionStarted = true
      activateServerRelease(ctx, published)
      await writeServerUnit(ctx)
      if (!configured) return
      await must(ctx.runtime, 'systemctl', ['start', 'pierre'])
      if (!(await waitForBody(ctx.runtime, 'http://127.0.0.1:3000/up', 120))) {
        throw new CommandFailed(1, 'Le serveur n’a pas répondu sur /up.')
      }
      await syncCaddy(ctx)
    })
  } catch (error) {
    await printServiceFailure(ctx, error)
    if (!transitionStarted) {
      failed(ctx, 'La mise à jour du serveur a échoué. Le serveur installé est inchangé.')
      return 1
    }
    const restored = await restoreServerRelease(ctx, previous, configured)
    failed(
      ctx,
      restored
        ? 'La mise à jour du serveur a échoué. La version précédente a été restaurée.'
        : 'La mise à jour du serveur a échoué et la version précédente n’a pas pu être restaurée.'
    )
    return 1
  }
  done(ctx, configured ? `${tag} est installé et opérationnel.` : `${tag} est installé.`)
  return 0
}

async function restoreServerRelease(
  ctx: Context,
  previous: string,
  configured: boolean
): Promise<boolean> {
  try {
    if (currentServerRelease(ctx) !== previous) activateServerRelease(ctx, previous)
    await writeServerUnit(ctx)
    if (!configured) return true
    await must(ctx.runtime, 'systemctl', ['restart', 'pierre'])
    return waitForBody(ctx.runtime, 'http://127.0.0.1:3000/up', 120)
  } catch {
    return false
  }
}
