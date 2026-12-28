import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, it, spyOn } from 'bun:test'

import { actorToken } from '../../../../shared/activities'
import { DESKTOP_AGENT_ACTOR } from '../../../../shared/agent-identity'
import { TELEMETRY_MAX_BATCH_SIZE } from '../../../../shared/telemetry'
import { insertActiviteRow } from '../../../utils/activities/rows'
import { recordLlmRun } from '../../../utils/llm-runs'
import {
  flushTelemetry,
  isTelemetryHostAllowed,
  normalizeHost,
  recordTelemetry,
  summarizeTelemetry,
  TELEMETRY_URL
} from '../../../utils/telemetry'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('telemetry', { scope: 'each' })

function telemetryRows(db: Database) {
  return db
    .query<{ created_at: string; host: string; event: string }, []>(
      'SELECT created_at, host, event FROM telemetry ORDER BY id'
    )
    .all()
}

async function withHost(host: string | undefined, run: () => void | Promise<void>) {
  const previous = Bun.env['HOST']
  if (host === undefined) delete Bun.env['HOST']
  else Bun.env['HOST'] = host
  try {
    await run()
  } finally {
    if (previous === undefined) delete Bun.env['HOST']
    else Bun.env['HOST'] = previous
  }
}

async function withFetchSpy(run: (spy: ReturnType<typeof spyOn>) => void | Promise<void>) {
  const spy = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(() => Promise.resolve(new Response(null, { status: 204 })), {
      preconnect: () => {}
    })
  )
  try {
    await run(spy)
  } finally {
    spy.mockRestore()
  }
}

function forwardedCall(spy: ReturnType<typeof spyOn>, index = 0) {
  const [url, init] = spy.mock.calls[index] ?? []
  const body = (init as RequestInit | undefined)?.body
  return {
    url,
    body: JSON.parse(typeof body === 'string' ? body : '') as {
      host: string
      events: Array<{ event: string; createdAt: string }>
    }
  }
}

afterEach(async () => {
  await withFetchSpy(async () => {
    await flushTelemetry()
  })
})

describe('telemetry', () => {
  it('normalizes hosts and allows only public non-collector domains', () => {
    expect(normalizeHost(undefined)).toBe('unknown')
    expect(normalizeHost('  https://IA.Bailleur.FR:8443/path  ')).toBe('ia.bailleur.fr')
    expect(normalizeHost('bailleur.fr:3000')).toBe('bailleur.fr')

    expect(isTelemetryHostAllowed('ia.bailleur.fr')).toBe(true)
    expect(isTelemetryHostAllowed('grand-dijon.pierre-ia.org')).toBe(true)

    for (const blocked of [
      'unknown',
      'localhost',
      'sub.localhost',
      '127.0.0.1',
      '10.0.0.5',
      '::1',
      'agent.pierre-ia.org',
      'pierre.local',
      'srv.internal',
      'box.lan',
      'nas.home',
      'app.test',
      'host.invalid',
      'sub.example',
      'example.com',
      'bailleur.example.org',
      'app.example.net'
    ]) {
      expect(isTelemetryHostAllowed(blocked), blocked).toBe(false)
    }
  })

  it('does not throw when the local write fails', () => {
    expect(() => recordTelemetry('ia.discussion', new Database(':memory:'))).not.toThrow()
  })

  it('maps activity rows to famille.brique events and skips agent notes/tasks', () => {
    using db = new Database(paths.database)
    const facets = {
      id_client: null,
      id_bail: null,
      id_lot: null,
      id_reclamation: 'REQ-1'
    }

    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:00:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: actorToken('alice@exemple.fr'),
      facets,
      type: 'note',
      contenu: 'Note humaine',
      details: null
    })
    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:01:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: DESKTOP_AGENT_ACTOR,
      facets,
      type: 'note',
      contenu: 'Note agent (ignorée)',
      details: null
    })
    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:02:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: actorToken('alice@exemple.fr'),
      facets,
      type: 'tache',
      statut: 'ouvert',
      objet: 'Appeler',
      echeance_le: '2026-01-10',
      details: { assignes: [] }
    })
    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:03:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: actorToken('alice@exemple.fr'),
      facets,
      type: 'message_sortant',
      canal: 'lettre_recommandee_avec_accuse_de_reception',
      statut: 'envoye',
      contenu: 'Courrier',
      details: { destinataire: 'locataire' }
    })
    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:04:00Z',
      module: 'campagnes',
      id_dossier: 'CAMP-1',
      auteur: 'campagne',
      facets: {
        id_client: null,
        id_bail: null,
        id_lot: null,
        id_reclamation: null
      },
      type: 'campagne',
      statut: 'reussi',
      objet: 'Relance',
      details: {
        source: 'ecritures_locataires',
        mode: 'envoi',
        totaux: { total: 1 }
      }
    })
    insertActiviteRow(db, {
      date_heure: '2026-01-01T00:05:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: actorToken('alice@exemple.fr'),
      facets,
      type: 'changement',
      objet: 'etape',
      details: { avant: null, apres: 'En cours' }
    })

    expect(telemetryRows(db).map((row) => row.event)).toEqual([
      'activite.note',
      'activite.tache',
      'canal.courrier',
      'operation.campagne'
    ])
  })

  it('records AI telemetry events centrally from recordLlmRun only on success', () => {
    const base = {
      startedAt: '2026-03-15T10:00:00Z',
      durationMs: 100,
      convId: null,
      configId: 'default',
      userEmail: null,
      automationId: null,
      provider: 'anthropic',
      model: 'claude',
      responseModels: ['claude'],
      reasoningEffort: 'medium',
      before: null,
      after: null,
      reasoning: '',
      error: null,
      providerCost: null,
      retryCount: 0,
      compactions: [],
      tools: []
    }
    recordLlmRun({ ...base, operation: 'chat', status: 'success' })
    recordLlmRun({ ...base, operation: 'workflow', status: 'success' })
    recordLlmRun({ ...base, operation: 'mention', status: 'success' })
    recordLlmRun({ ...base, operation: 'automation', status: 'success' })
    recordLlmRun({
      ...base,
      operation: 'chat',
      status: 'error',
      error: 'boom'
    })

    using db = new Database(paths.database)
    expect(telemetryRows(db).map((row) => row.event)).toEqual([
      'ia.discussion',
      'ia.generation',
      'ia.mention',
      'ia.automatisation'
    ])
  })

  it('batches forwarded events for allowed public hosts and flushes cleanly', async () => {
    await withFetchSpy(async (spy) => {
      await withHost('https://IA.Bailleur.FR', async () => {
        recordTelemetry('ia.discussion')
        recordTelemetry('modele.carl', undefined, 2)
        expect(spy).not.toHaveBeenCalled()
        await flushTelemetry()
      })

      using db = new Database(paths.database)
      expect(telemetryRows(db)).toHaveLength(3)
      expect(telemetryRows(db).every((row) => row.host === 'ia.bailleur.fr')).toBe(true)

      expect(spy).toHaveBeenCalledTimes(1)
      const call = forwardedCall(spy)
      expect(call.url).toBe(TELEMETRY_URL)
      expect(call.body.host).toBe('ia.bailleur.fr')
      expect(call.body.events.map((e) => e.event)).toEqual([
        'ia.discussion',
        'modele.carl',
        'modele.carl'
      ])
    })
  })

  it('splits large bursts into chunks of TELEMETRY_MAX_BATCH_SIZE and flushes immediately', async () => {
    await withFetchSpy(async (spy) => {
      await withHost('ia.bailleur.fr', async () => {
        recordTelemetry('modele.mario', undefined, TELEMETRY_MAX_BATCH_SIZE + 5)
        await flushTelemetry()
      })
      expect(spy).toHaveBeenCalledTimes(2)
      expect(forwardedCall(spy, 0).body.events).toHaveLength(TELEMETRY_MAX_BATCH_SIZE)
      expect(forwardedCall(spy, 1).body.events).toHaveLength(5)
    })
  })

  it('never forwards for collector, local, IP or example hosts', async () => {
    await withFetchSpy(async (spy) => {
      for (const host of [
        undefined,
        'localhost',
        '127.0.0.1',
        'pierre.local',
        'bailleur.example.org',
        'agent.pierre-ia.org',
        'https://agent.pierre-ia.org'
      ]) {
        await withHost(host, async () => {
          recordTelemetry('ia.discussion')
          await flushTelemetry()
        })
      }
      expect(spy).not.toHaveBeenCalled()
    })
  })

  it('summarizes daily counts and sorted byEvent over a period', () => {
    using db = new Database(paths.database)
    db.run(
      `INSERT INTO telemetry (created_at, host, event) VALUES
         ('2026-03-15T09:00:00Z', 'ia.bailleur.fr', 'ia.discussion'),
         ('2026-03-15T10:00:00Z', 'ia.bailleur.fr', 'canal.rcs'),
         ('2026-03-14T11:00:00Z', 'ia.bailleur.fr', 'canal.rcs'),
         ('2026-03-01T11:00:00Z', 'ia.bailleur.fr', 'modele.carl')`
    )
    const summary = summarizeTelemetry('7d', new Date('2026-03-15T12:00:00Z'))
    expect(summary.total).toBe(3)
    expect(summary.today).toBe(2)
    expect(summary.daily).toHaveLength(7)
    expect(summary.daily.at(-1)).toEqual({ date: '2026-03-15', count: 2 })
    expect(summary.daily.at(-2)).toEqual({ date: '2026-03-14', count: 1 })
    expect(summary.byEvent).toEqual([
      { event: 'canal.rcs', count: 2 },
      { event: 'ia.discussion', count: 1 }
    ])
  })
})
