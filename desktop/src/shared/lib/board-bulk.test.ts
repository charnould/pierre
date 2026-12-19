import { beforeEach, describe, expect, test } from 'bun:test'

import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import { canonicalizeRepaymentTags } from '@/features/repayment/lib/repayment-tags'
import { canonicalizeTicketTags } from '@/features/tickets/lib/ticket-tags'
import {
  applyTagOperation,
  buildPierreDraftActivity,
  pierreArtifactTitle,
  pierreMissionContext,
  runCaseBulk
} from '@/shared/lib/board-bulk'

describe('board-bulk', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  test('ajoute ou retire un tag sans remplacer les autres (réclamations & impayés)', () => {
    expect(
      applyTagOperation(['Urgent'], 'add', 'Attente prestataire', canonicalizeTicketTags)
    ).toEqual(['Urgent', 'Attente prestataire'])
    expect(
      applyTagOperation(
        ['Urgent', 'Attente prestataire'],
        'remove',
        'Urgent',
        canonicalizeTicketTags
      )
    ).toEqual(['Attente prestataire'])
    expect(applyTagOperation(['décès'], 'add', '+65 ans', canonicalizeRepaymentTags)).toEqual([
      'décès',
      '+65 ans'
    ])
    expect(
      applyTagOperation(['décès', '+65 ans'], 'remove', 'décès', canonicalizeRepaymentTags)
    ).toEqual(['+65 ans'])
  })

  test('poursuit après un échec et retourne les réussites, échecs et arrêt', async () => {
    const progress: Array<[number, number]> = []
    const result = await runCaseBulk({
      items: ['LOC-1', 'LOC-2', 'LOC-3'],
      getId: (id) => id,
      shouldStop: () => false,
      onProgress: (index, total) => progress.push([index, total]),
      apply: async (id) => id !== 'LOC-2'
    })

    expect(progress).toEqual([
      [1, 3],
      [2, 3],
      [3, 3]
    ])
    expect(result).toEqual({
      succeeded: ['LOC-1', 'LOC-3'],
      failed: ['LOC-2'],
      stopped: false
    })
  })

  test('interrompt proprement la boucle et classe les restants en échec', async () => {
    let stop = false
    const result = await runCaseBulk({
      items: ['REQ-1', 'REQ-2', 'REQ-3'],
      getId: (id) => id,
      shouldStop: () => stop,
      onProgress: () => {},
      apply: async (id) => {
        if (id === 'REQ-1') stop = true
        return true
      }
    })

    expect(result).toEqual({
      succeeded: ['REQ-1'],
      failed: ['REQ-2', 'REQ-3'],
      stopped: true
    })
  })

  test('construit un brouillon IA sans l’envoyer', () => {
    const prompts = {
      reponse: 'Rédige une réponse possible au locataire. Ne l’envoie pas.',
      synthese: 'Rédige une synthèse interne du dossier.'
    }
    expect(
      pierreMissionContext({ kind: 'pierre', mission: 'synthese', instruction: '' }, prompts)
    ).toBe(prompts.synthese)
    expect(
      pierreMissionContext({ kind: 'pierre', mission: 'autre', instruction: '  Action  ' }, prompts)
    ).toBe('Action')

    const activity = buildPierreDraftActivity({
      module: 'impayes',
      ref: 'LOC-1',
      competence: 'repayment',
      mission: 'reponse',
      content: 'Réponse prête.'
    })
    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'brouillon_ia',
      subject: pierreArtifactTitle('reponse'),
      content: 'Réponse prête.',
      competence: 'repayment',
      mission: 'reponse'
    })
  })
})
