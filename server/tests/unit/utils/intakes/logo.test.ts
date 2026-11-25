import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { rm } from 'node:fs/promises'

import {
  type CreateIntakeBody,
  INTAKE_MAX_LOGO_BYTES,
  validateTransparentPng
} from '../../../../../shared/intakes'
import { PNG_MAX_DIMENSION } from '../../../../../shared/png'
import { IntakesError } from '../../../../utils/intakes/errors'
import {
  cancelPendingIntakeKnowledgeRebuild,
  setIntakeKnowledgeDebounceForTests
} from '../../../../utils/intakes/knowledge'
import {
  create_intake,
  get_active_intake_logo_by_token,
  get_intake_logo,
  publish_intake,
  update_intake
} from '../../../../utils/intakes/store'
import { setDatastoreRoot, testDatastorePaths } from '../../../../utils/paths'
import { setup } from '../../../../utils/setup'
import { seedInstanceSetup } from '../../../seed-setup'
import { createTestUser } from '../../../test-user'
import { makeTestPng } from './png-fixture'

const paths = testDatastorePaths('intakes_logo')
const alice = { email: 'alice@pierre-ia.org', isAdministrator: false }
const carol = { email: 'carol@pierre-ia.org', isAdministrator: false }

function baseBody(overrides: Partial<CreateIntakeBody> = {}): CreateIntakeBody {
  return {
    name: 'Collecte logo',
    description: 'Description interne',
    tableName: 'collecte_logo',
    publishToKnowledge: false,
    mentions: [],
    config: {
      form: {
        title: 'Collecte logo',
        fields: [{ type: 'short_text', label: 'Nom', required: true }]
      },
      access: { passwords: [] },
      notifications: { frequency: 'immediate' }
    },
    ...overrides
  }
}

describe('intake logos', () => {
  beforeAll(async () => {
    setDatastoreRoot(paths.root)
    setIntakeKnowledgeDebounceForTests(60_000)
    await rm(paths.root, { recursive: true, force: true })
  })

  afterAll(async () => {
    cancelPendingIntakeKnowledgeRebuild()
    await rm(paths.root, { recursive: true, force: true })
  })

  beforeEach(async () => {
    cancelPendingIntakeKnowledgeRebuild()
    await rm(paths.root, { recursive: true, force: true })
    await setup()
    await seedInstanceSetup()
    for (const email of [alice.email, carol.email]) {
      await createTestUser({
        email,
        isAdministrator: false,
        moduleIds: ['intake'],
        chatbotIds: []
      })
    }
  })

  it('validates transparent PNGs and rejects opaque, truncated, invalid-colorType, non-PNG, empty, oversized, and excessive-dimension files', () => {
    const rgbaPng = makeTestPng(6)
    const gaPng = makeTestPng(4)
    const indexedTrnsPng = makeTestPng(3, [{ type: 'tRNS', data: new Uint8Array([0]) }])
    const opaqueRgbPng = makeTestPng(2)
    const truncatedRgbaPng = rgbaPng.slice(0, 33)
    const badColorTypePng = makeTestPng(99, [{ type: 'tRNS', data: new Uint8Array([0]) }])
    const hugeDimensionPng = makeTestPng(6, [], { width: PNG_MAX_DIMENSION + 1, height: 1 })
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const oversizedPng = new Uint8Array(INTAKE_MAX_LOGO_BYTES + 1)
    oversizedPng.set(rgbaPng)

    expect(validateTransparentPng(rgbaPng)).toEqual({ ok: true })
    expect(validateTransparentPng(gaPng)).toEqual({ ok: true })
    expect(validateTransparentPng(indexedTrnsPng)).toEqual({ ok: true })
    expect(validateTransparentPng(opaqueRgbPng).ok).toBe(false)
    expect(validateTransparentPng(truncatedRgbaPng).ok).toBe(false)
    expect(validateTransparentPng(badColorTypePng).ok).toBe(false)
    expect(validateTransparentPng(hugeDimensionPng).ok).toBe(false)
    expect(validateTransparentPng(jpegBytes).ok).toBe(false)
    expect(validateTransparentPng(oversizedPng).ok).toBe(false)
    expect(validateTransparentPng(new Uint8Array(0)).ok).toBe(false)
  })

  it('stores, preserves, replaces, clears, and authorizes intake logos before validating patches', () => {
    const rgbaPng = makeTestPng(6)
    const gaPng = makeTestPng(4)
    const opaqueRgbPng = makeTestPng(2)

    expect(() =>
      create_intake(
        alice.email,
        baseBody({ tableName: 'logo_opaque', logo: opaqueRgbPng.toBase64() })
      )
    ).toThrow(IntakesError)

    const created = create_intake(
      alice.email,
      baseBody({ tableName: 'logo_test', logo: rgbaPng.toBase64() })
    )
    expect(created.logoVersion).toMatch(/^[0-9a-f]{12}$/)
    const storedLogo = get_intake_logo(created.id, alice)
    expect(storedLogo?.version).toBe(created.logoVersion ?? undefined)
    expect(Array.from(storedLogo?.bytes ?? [])).toEqual(Array.from(rgbaPng))
    expect(get_intake_logo(created.id, carol)).toBeNull()

    // Authorization check runs before logo validation on PATCH (non-collaborator gets not_found, not invalid)
    let unauthorizedErr: unknown = null
    try {
      update_intake(created.id, carol, { logo: opaqueRgbPng.toBase64() })
    } catch (err) {
      unauthorizedErr = err
    }
    expect(unauthorizedErr).toBeInstanceOf(IntakesError)
    expect((unauthorizedErr as IntakesError).code).toBe('not_found')

    const untouched = update_intake(created.id, alice, { name: 'Logo conservé' })
    expect(untouched.logoVersion).toBe(created.logoVersion)

    expect(() => update_intake(created.id, alice, { logo: opaqueRgbPng.toBase64() })).toThrow(
      IntakesError
    )

    const replaced = update_intake(created.id, alice, { logo: gaPng.toBase64() })
    expect(replaced.logoVersion).toMatch(/^[0-9a-f]{12}$/)
    expect(replaced.logoVersion).not.toBe(created.logoVersion)

    const published = publish_intake(created.id, alice)
    const publicLogo = get_active_intake_logo_by_token(published.token!)
    expect(publicLogo?.version).toBe(replaced.logoVersion ?? undefined)
    expect(Array.from(publicLogo?.bytes ?? [])).toEqual(Array.from(gaPng))

    const cleared = update_intake(created.id, alice, { logo: null })
    expect(cleared.logoVersion).toBeNull()
    expect(get_intake_logo(created.id, alice)).toBeNull()
    expect(get_active_intake_logo_by_token(published.token!)).toBeNull()
  })
})
