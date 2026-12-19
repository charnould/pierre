import { Database } from 'bun:sqlite'
import { describe, expect, it, spyOn } from 'bun:test'

import { actorToken } from '../../../../shared/activities'
import { insert_activite_row } from '../../../utils/activities/rows'
import { send_telemetry, TELEMETRY_URL } from '../../../utils/send-telemetry'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('send_telemetry', { scope: 'each' })

const telemetry_rows = (db: Database) =>
  db
    .query<{ created_at: string; host: string; event: string }, []>(
      'SELECT created_at, host, event FROM telemetry_events ORDER BY id'
    )
    .all()

const with_host = (host: string, run: () => void): void => {
  const previous = Bun.env['HOST']
  Bun.env['HOST'] = host
  try {
    run()
  } finally {
    if (previous === undefined) delete Bun.env['HOST']
    else Bun.env['HOST'] = previous
  }
}

const with_fetch_spy = (run: (spy: ReturnType<typeof spyOn>) => void): void => {
  const spy = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(() => Promise.resolve(new Response(null, { status: 204 })), {
      preconnect: () => {}
    })
  )
  try {
    run(spy)
  } finally {
    spy.mockRestore()
  }
}

const forwarded = (spy: ReturnType<typeof spyOn>) => {
  const [url, init] = spy.mock.calls[0] ?? []
  const body = (init as RequestInit | undefined)?.body
  return { url, body: JSON.parse(typeof body === 'string' ? body : '') }
}

describe('send_telemetry', () => {
  it('does not throw when the local write fails', () => {
    expect(() => send_telemetry('ai.chat', new Database(':memory:'))).not.toThrow()
  })

  it('records the activity type from insert_activite_row', () => {
    using db = new Database(paths.database)
    insert_activite_row(db, {
      date_heure: '2026-01-01T00:00:00Z',
      module: 'reclamations',
      id_dossier: 'REQ-1',
      auteur: actorToken('alice@exemple.fr'),
      facets: { id_client: null, id_bail: null, id_lot: null, id_reclamation: 'REQ-1' },
      type: 'note',
      contenu: 'Bonjour',
      details: null
    })
    expect(telemetry_rows(db).map((row) => row.event)).toEqual(['note'])
  })

  it('opens the datastore and inserts the event', () => {
    send_telemetry('ai.chat')
    using db = new Database(paths.database)
    expect(telemetry_rows(db).map((row) => row.event)).toEqual(['ai.chat'])
  })

  it('forwards host and event when this instance is not the collector', () => {
    with_fetch_spy((spy) => {
      with_host('bailleur.example.org', () => {
        send_telemetry('ai.chat')
      })
      expect(spy).toHaveBeenCalledTimes(1)
      expect(forwarded(spy)).toEqual({
        url: TELEMETRY_URL,
        body: { host: 'bailleur.example.org', event: 'ai.chat' }
      })
    })
  })

  it('forwards a normalized hostname when HOST is a URL', () => {
    with_fetch_spy((spy) => {
      with_host('https://Bailleur.Example.org', () => {
        send_telemetry('ai.chat')
      })
      using db = new Database(paths.database)
      expect(telemetry_rows(db).map((row) => row.host)).toEqual(['bailleur.example.org'])
      expect(forwarded(spy)).toEqual({
        url: TELEMETRY_URL,
        body: { host: 'bailleur.example.org', event: 'ai.chat' }
      })
    })
  })

  it('does not forward when this instance is the collector', () => {
    with_fetch_spy((spy) => {
      with_host('assistant.pierre-ia.org', () => {
        send_telemetry('ai.chat')
      })
      using db = new Database(paths.database)
      expect(spy).not.toHaveBeenCalled()
      expect(telemetry_rows(db).map((row) => row.event)).toEqual(['ai.chat'])
    })
  })

  it('does not forward when HOST is the collector URL', () => {
    with_fetch_spy((spy) => {
      with_host('https://assistant.pierre-ia.org', () => {
        send_telemetry('ai.chat')
      })
      expect(spy).not.toHaveBeenCalled()
    })
  })
})
