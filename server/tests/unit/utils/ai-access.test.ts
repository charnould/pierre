import { describe, expect, it } from 'bun:test'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_INTERNAL_CAPABILITIES,
  DEFAULT_PUBLIC_CAPABILITIES
} from '../../../../shared/access'
import type { AutomationRecord } from '../../../../shared/automations'
import type { ChatbotConfig, User } from '../../../utils/_schema'
import { prepareAiSession } from '../../../utils/ai-access'
import { createAutomation, updateAutomation } from '../../../utils/automations/store'
import { buildConversationAgentsContent } from '../../../utils/copilot-agent'
import {
  insertKnowledgeSource,
  updateKnowledgeSourceMetadata
} from '../../../utils/knowledge/knowledge-sources'
import {
  AI_CAPABILITIES_SETUP_ID,
  moduleCapabilities,
  writeSetup
} from '../../../utils/setup-store'
import {
  getConversationKnowledgePath,
  getConversationUploadsPath,
  getConversationWorkspacePath
} from '../../../utils/smolvm'
import {
  acquireVm,
  type AcquireVmDependencies,
  destroyVm,
  releaseVm
} from '../../../utils/vm-registry'
import { parseWorkflowPayload } from '../../../utils/workflow-payload'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const paths = withTestDatastore('ai_access', {
  scope: 'each',
  afterInit: async () => {
    await seedInstanceSetup()
  }
})

const PUBLIC_CHATBOT: ChatbotConfig = {
  id: 'default',
  display: 'PIERRE',
  capabilities: [...DEFAULT_PUBLIC_CAPABILITIES],
  trace: 'none',
  attachments: false
}

const INTERNAL_CHATBOT: ChatbotConfig = {
  id: 'astreinte',
  display: 'Astreinte',
  access: 'all',
  capabilities: [...DEFAULT_INTERNAL_CAPABILITIES, 'activities:write'],
  trace: 'collapsed',
  attachments: true
}

const TICKETS_USER: User = {
  email: 'tickets@example.org',
  isAdministrator: false,
  moduleIds: ['tickets', 'intake', 'automations'],
  profileId: null
}

const REPAYMENT_USER: User = {
  email: 'repayment@example.org',
  isAdministrator: false,
  moduleIds: ['repayment'],
  profileId: null
}

const NO_MODULE_USER: User = {
  email: 'viewer@example.org',
  isAdministrator: false,
  moduleIds: [],
  profileId: null
}

describe('prepareAiSession — Agent ∩ Caller attenuation & zero Confused Deputy', () => {
  it('keeps default chatbot hermetically public even when invoked by a staff user', () => {
    const restricted = insertKnowledgeSource({
      originalName: 'Secret.md',
      fileType: 'md',
      sizeBytes: 10,
      title: 'Secret',
      visibility: 'restricted'
    })
    const pubDoc = insertKnowledgeSource({
      originalName: 'Pub.md',
      fileType: 'md',
      sizeBytes: 10,
      title: 'Pub',
      visibility: 'public'
    })

    // Even if a tampered config attempted forbidden capabilities or restricted source
    const tamperedPublic: ChatbotConfig = {
      ...PUBLIC_CHATBOT,
      capabilities: [
        'records',
        'activities:write',
        'knowledge:internal',
        'knowledge:reference',
        'knowledge:public',
        `source:${restricted.id}`,
        `source:${pubDoc.id}`
      ]
    }
    const session = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000401',
      surface: { kind: 'chatbot', config: tamperedPublic },
      caller: { kind: 'staff', user: REPAYMENT_USER }
    })

    expect(session.projection.projectionKey).toBe('public')
    expect(session.projection.includeRecords).toBe(false)
    expect(session.projection.allowedActivitesModules).toEqual([])
    expect(session.projection.visibilities).toEqual(['public'])
    expect(session.projection.restrictedSourceIds).toEqual([])
    expect(session.runtimeTools).toEqual({
      tools: ['read', 'sql', 'ask_user'],
      skills: []
    })
    expect(session.vmGrant).toBeNull()
    expect(session.ownerKey).toBe('staff:repayment@example.org')
  })

  it('attenuates records & activities:write against caller modules and excludes impayes/collectes/automatisations', () => {
    const ticketsSession = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000402',
      surface: { kind: 'chatbot', config: INTERNAL_CHATBOT },
      caller: { kind: 'staff', user: TICKETS_USER }
    })
    expect(ticketsSession.capabilities).toContain('records')
    expect(ticketsSession.capabilities).toContain('activities:write')
    expect(ticketsSession.projection.includeRecords).toBe(true)
    expect(ticketsSession.projection.allowedActivitesModules).toContain('reclamations')
    expect(ticketsSession.projection.allowedActivitesModules).toContain('bail')
    expect(ticketsSession.projection.allowedActivitesModules).not.toContain('impayes')
    expect(ticketsSession.projection.allowedActivitesModules).not.toContain('collectes')
    expect(ticketsSession.projection.allowedActivitesModules).not.toContain('automatisations')
    expect(ticketsSession.vmGrant?.activity?.anchor).toBeUndefined()
    expect([...(ticketsSession.vmGrant?.activity?.allowedModules ?? [])].toSorted()).toEqual([
      'bail',
      'reclamations'
    ])
    expect(ticketsSession.vmGrant?.activity?.invoker).toBe('@tickets')
    expect(ticketsSession.vmGrant?.activity?.maxNotes).toBe(5)
    expect(ticketsSession.vmGrant?.activity?.maxTasks).toBe(10)
    expect(ticketsSession.runtimeTools.skills).toEqual(['carl', 'mario', 'timeline', 'activite'])

    // Staff with zero business modules has records & activities:write stripped
    const noModuleSession = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000403',
      surface: { kind: 'chatbot', config: INTERNAL_CHATBOT },
      caller: { kind: 'staff', user: NO_MODULE_USER }
    })
    expect(noModuleSession.capabilities).not.toContain('records')
    expect(noModuleSession.capabilities).not.toContain('activities:write')
    expect(noModuleSession.projection.includeRecords).toBe(false)
    expect(noModuleSession.vmGrant).toBeNull()
    expect(noModuleSession.runtimeTools.skills).toEqual(['carl', 'mario'])
  })

  it('silently ignores orphan source:<id> and sources reclassified from restricted to internal/public', () => {
    const restricted = insertKnowledgeSource({
      originalName: 'Spec.md',
      fileType: 'md',
      sizeBytes: 10,
      title: 'Spec',
      visibility: 'restricted'
    })
    const bot: ChatbotConfig = {
      ...INTERNAL_CHATBOT,
      capabilities: ['knowledge:reference', `source:${restricted.id}`, 'source:deleted-id']
    }

    const before = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000404',
      surface: { kind: 'chatbot', config: bot },
      caller: { kind: 'staff', user: REPAYMENT_USER }
    })
    expect(before.projection.restrictedSourceIds).toEqual([restricted.id])
    expect(before.projection.visibilities).toEqual([])

    // Reclassify to internal -> source:<id> silently ignored
    updateKnowledgeSourceMetadata(restricted.id, { visibility: 'internal' })
    const after = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000404',
      surface: { kind: 'chatbot', config: bot },
      caller: { kind: 'staff', user: REPAYMENT_USER }
    })
    expect(after.projection.restrictedSourceIds).toEqual([])
    expect(after.accessFingerprint).not.toBe(before.accessFingerprint)
  })

  it('validates automation capabilities against the owner even when edited by an administrator', async () => {
    await createTestUser({
      email: 'nomod@example.org',
      isAdministrator: false,
      moduleIds: [],
      profileId: null
    })
    await createTestUser({
      email: 'auto-only@example.org',
      isAdministrator: false,
      moduleIds: ['automations'],
      profileId: null
    })
    await createTestUser({
      email: 'admin@example.org',
      isAdministrator: true,
      moduleIds: ['automations', 'repayment', 'tickets'],
      profileId: null
    })

    // User with zero modules cannot create automation requesting records
    await expect(
      createAutomation('nomod@example.org', {
        type: 'report',
        name: 'Forbidden records',
        schedule: { frequency: 'daily', hour: 8, minute: 0 },
        prompt: 'test',
        capabilities: ['records', 'knowledge:public']
      })
    ).rejects.toThrow(/au moins un module métier/)

    // User with only 'automations' module can create with 'records' (no activities:write)
    const created = await createAutomation('auto-only@example.org', {
      type: 'report',
      name: 'Valid report',
      schedule: { frequency: 'daily', hour: 8, minute: 0 },
      prompt: 'test',
      capabilities: ['records', 'knowledge:public']
    })
    expect(created.config.capabilities).toEqual(['records', 'knowledge:public'])

    // Admin editing auto-only's automation CANNOT escalate to activities:write (owner has no writable module!)
    await expect(
      updateAutomation(
        created.id,
        { email: 'admin@example.org', isAdministrator: true },
        { capabilities: ['records', 'activities:write'] }
      )
    ).rejects.toThrow(/publication d’activités/)

    // Automation session uses owner's handle as invoker and attaches automationId in provenance
    const repAuto: AutomationRecord = {
      ...created,
      owner: REPAYMENT_USER.email,
      config: {
        prompt: 'Test',
        maxReports: 3,
        capabilities: ['records', 'activities:write', 'knowledge:public']
      }
    }
    const autoSession = prepareAiSession({
      convId: '0198f1a0-7b6c-7000-8000-000000000405',
      surface: { kind: 'automation', automation: repAuto },
      caller: { kind: 'automation', automation: repAuto, owner: REPAYMENT_USER }
    })
    expect(autoSession.ownerKey).toBe(`automation:${repAuto.id}`)
    expect(autoSession.runtimeTools.tools).not.toContain('ask_user')
    expect(autoSession.vmGrant?.activity?.invoker).toBe('@repayment')
    expect(autoSession.vmGrant?.activity?.provenance).toEqual({
      convId: '0198f1a0-7b6c-7000-8000-000000000405',
      automationId: repAuto.id
    })
  })

  it('persists settings[ai/capabilities] and aligns insurance workflow payload & instructions', async () => {
    expect(moduleCapabilities('insurance')).toEqual([...DEFAULT_INTERNAL_CAPABILITIES])

    await writeSetup(
      AI_CAPABILITIES_SETUP_ID,
      new TextEncoder().encode(
        JSON.stringify({
          insurance: ['records', 'knowledge:reference'],
          replies: ['records', 'activities:write', 'knowledge:public']
        })
      )
    )
    expect(moduleCapabilities('insurance')).toEqual(['records', 'knowledge:reference'])
    expect(moduleCapabilities('replies')).toEqual([
      'records',
      'activities:write',
      'knowledge:public'
    ])
    expect(moduleCapabilities('repayment')).toEqual([...DEFAULT_INTERNAL_CAPABILITIES])

    // Rejects unknown module key (e.g. 'report')
    await expect(
      writeSetup(
        AI_CAPABILITIES_SETUP_ID,
        new TextEncoder().encode(JSON.stringify({ report: ['records'] }))
      )
    ).rejects.toThrow(/module IA inconnu/)

    // Insurance workflow payload & AGENTS.md instructions
    expect(
      parseWorkflowPayload(JSON.stringify({ id_bail: 'BAIL-7', context: 'Relancer' }), 'insurance')
    ).toEqual({ id_bail: 'BAIL-7', context: 'Relancer' })

    await writeSetup('insurance/AGENTS.md', new TextEncoder().encode('Vérifier loi 1989.'))
    const agents = buildConversationAgentsContent({
      configId: 'insurance',
      readme: '-- schema',
      tableNames: new Set(['baux']),
      capabilitiesMarkdown: '<capabilities>\n- ok\n</capabilities>'
    })
    expect(agents).toContain('Vérifier loi 1989.')
  })

  it('recycles a live VM (preserveUploads: true, reused: false) when accessFingerprint changes', async () => {
    const convId = '0198f1a0-7b6c-7000-8000-000000000499'
    const events: string[] = []
    const deps: AcquireVmDependencies = {
      takePoolVm: () => undefined,
      activateHotPoolVm: async () => {
        throw new Error('pool unused')
      },
      recyclePoolVm: async () => {},
      createInstance: async (id, cfg) => {
        events.push(`create:${events.length}`)
        return {
          name: `${id}-${events.length}`,
          knowledgePath: getConversationKnowledgePath(cfg, id),
          workspacePath: getConversationWorkspacePath(cfg, id),
          fromPool: false,
          piProcess: { kill() {} } as never,
          thinkingLevel: 'medium'
        }
      },
      destroyColdMachine: async (name) => {
        events.push(`destroy:${name}`)
      },
      createClient: () =>
        ({
          waitForReady: async () => {},
          dispose: () => {},
          sendCommand: async () => ({}),
          sendRaw: () => {},
          onEvent: () => () => {},
          onClose: () => () => {}
        }) as never
    }

    try {
      const first = await acquireVm(convId, 'astreinte', {
        projectionDbPath: join(paths.knowledge, 'p1.sqlite'),
        ownerKey: 'staff:tickets@example.org',
        accessFingerprint: 'fp-v1',
        vmGrant: null,
        dependencies: deps
      })
      expect(first.reused).toBe(false)
      releaseVm(convId)

      // Place an upload in canonical uploads dir to confirm preserveUploads: true
      const uploadsDir = getConversationUploadsPath('astreinte', convId)
      mkdirSync(uploadsDir, { recursive: true })
      const uploadFile = join(uploadsDir, 'piece.txt')
      writeFileSync(uploadFile, 'keep me')
      const inoBefore = statSync(uploadFile).ino

      // Same accessFingerprint -> reused: true
      const second = await acquireVm(convId, 'astreinte', {
        projectionDbPath: join(paths.knowledge, 'p1.sqlite'),
        ownerKey: 'staff:tickets@example.org',
        accessFingerprint: 'fp-v1',
        vmGrant: null,
        dependencies: deps
      })
      expect(second.reused).toBe(true)
      releaseVm(convId)

      // Changed accessFingerprint -> VM recycled, reused: false, uploads preserved!
      const third = await acquireVm(convId, 'astreinte', {
        projectionDbPath: join(paths.knowledge, 'p2.sqlite'),
        ownerKey: 'staff:tickets@example.org',
        accessFingerprint: 'fp-v2',
        vmGrant: null,
        dependencies: deps
      })
      expect(third.reused).toBe(false)
      expect(events).toHaveLength(3) // create -> destroy -> create
      expect(statSync(uploadFile).ino).toBe(inoBefore)
      releaseVm(convId)
    } finally {
      await destroyVm(convId).catch(() => {})
    }
  })
})
