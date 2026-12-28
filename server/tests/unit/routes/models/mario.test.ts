import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { classifyMario as controller } from '../../../../routes/models'
import {
  decodeLogits,
  type MarioConfig,
  type MarioTaxonomyIndex,
  padTokens,
  unusableResult
} from '../../../../utils/mario'
import { normalize, prepareFffdTable } from '../../../../utils/mario-normalize'

const app = new Hono()
app.post('/mario', controller)

const EMPTY_FFFD = prepareFffdTable({
  regles: [{ de: 'r\ufffdnovation', vers: 'rénovation' }],
  mots: [{ de: 'peintur\ufffd', vers: 'peinture' }]
})

const SAMPLE_TAXONOMY: MarioTaxonomyIndex = {
  tetes: ['corps_etat', 'acte', 'lieu', 'espaces', 'signaux'],
  ordre: {
    corps_etat: ['peinture', 'plomberie', 'enveloppe', 'ascenseur'],
    acte: ['intervention', 'diagnostic', 'fourniture', 'mise_en_securite', 'desamiantage'],
    lieu: ['logement', 'annexe', 'parties_communes', 'toit_facade', 'abords'],
    espaces: ['cuisine', 'salle_de_bain', 'garage_box'],
    signaux: ['inexploitable', 'risque_amiante_invasif', 'adaptation_pmr', 'sinistre', 'surete']
  },
  lieu_parent: {
    cuisine: 'logement',
    salle_de_bain: 'logement',
    garage_box: 'annexe'
  },
  pont_carl: {
    peinture: ['revetements'],
    plomberie: ['eau', 'sanitaires'],
    enveloppe: ['enveloppe'],
    ascenseur: ['ascenseur'],
    inexploitable: ['inexploitable'],
    sinistre: ['sinistre'],
    surete: ['surete']
  }
}

const SAMPLE_CONFIG: MarioConfig = {
  temperatures: {
    corps_etat: 1,
    acte: 1,
    lieu: 1,
    espaces: 1,
    signaux: 1
  },
  seuils_f1: {
    corps_etat: {
      peinture: 0.5,
      plomberie: 0.5,
      enveloppe: 0.5,
      ascenseur: 0.5
    },
    acte: {
      intervention: 0.5,
      diagnostic: 0.5,
      fourniture: 0.5,
      mise_en_securite: 0.5,
      desamiantage: 0.5
    },
    lieu: {
      logement: 0.5,
      annexe: 0.5,
      parties_communes: 0.5,
      toit_facade: 0.5,
      abords: 0.5
    },
    espaces: { cuisine: 0.5, salle_de_bain: 0.5, garage_box: 0.5 },
    signaux: {
      inexploitable: 0.5,
      risque_amiante_invasif: 0.5,
      adaptation_pmr: 0.5,
      sinistre: 0.5,
      surete: 0.5
    }
  },
  tau_pmr: 0.5,
  tau_logt: 0.5,
  tau_inexp: 0.5
}

function baseLogits() {
  return {
    corps_etat: [-5, -5, -5, -5],
    acte: [-5, -5, -5, -5, -5],
    lieu: [-5, -5, -5, -5, -5],
    espaces: [-5, -5, -5],
    signaux: [-5, -5, -5, -5, -5]
  }
}

describe('POST /mario', () => {
  it('rejects a body that is not JSON', async () => {
    const response = await app.request('/mario', {
      method: 'POST',
      body: 'non'
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid', message: 'Corps JSON attendu.' }
    })
  })

  it('rejects an empty or missing text', async () => {
    for (const payload of [{ texte: '   ' }, {}]) {
      const response = await app.request('/mario', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      })
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({
        error: { code: 'invalid', message: 'Texte vide.' }
      })
    }
  })
})

describe('mario tokens', () => {
  it('pads to multiples of 8 >= 8 and preserves <eos> when truncating at maxTokens', () => {
    const short = padTokens([2, 10, 20, 1], 0, 2048, 1)
    expect(short.inputIds.length).toBe(8)
    expect([...short.inputIds]).toEqual([2n, 10n, 20n, 1n, 0n, 0n, 0n, 0n])
    expect([...short.attentionMask]).toEqual([1n, 1n, 1n, 1n, 0n, 0n, 0n, 0n])

    const exactNine = padTokens([2, 3, 4, 5, 6, 7, 8, 9, 1], 0, 2048, 1)
    expect(exactNine.inputIds.length).toBe(16)
    expect(exactNine.attentionMask[8]).toBe(1n)
    expect(exactNine.attentionMask[9]).toBe(0n)

    const oversized = Array.from({ length: 2100 }, (_, i) => (i === 2099 ? 1 : i + 10))
    const truncated = padTokens(oversized, 0, 2048, 1)
    expect(truncated.inputIds.length).toBe(2048)
    expect(truncated.inputIds[2046]).toBe(2056n)
    expect(truncated.inputIds[2047]).toBe(1n)
    expect(truncated.attentionMask.every((bit) => bit === 1n)).toBe(true)
  })
})

describe('mario normalization (S1->S10)', () => {
  it('cleans ERP noise, zero-quantity lines, PII, glued units, and U+FFFD while deduplicating', () => {
    expect(normalize('', EMPTY_FFFD)).toBe('')
    expect(normalize('Peinture Qté:0', EMPTY_FFFD)).toBe('')
    expect(normalize("main-d'¿uvre | d_eau chaude", EMPTY_FFFD)).toBe(
      "main-d'oeuvre | d'eau chaude"
    )
    expect(normalize('Appartemen — Peinture mursM2 ### Peinture murs', EMPTY_FFFD)).toBe(
      'Appartement : Peinture murs | Peinture murs'
    )
    expect(
      normalize(
        'Art: PL-12 Remplacement robinet - Qté: 1 | Contacter Mme Martin 06 12 34 56 78',
        EMPTY_FFFD
      )
    ).toBe('Remplacement robinet | Contacter')
    expect(normalize('r\ufffdnovation peintur\ufffd 12 m\ufffd', EMPTY_FFFD)).toBe(
      'rénovation peinture 12 m2'
    )
    expect(normalize('NETTOYAGE +++', EMPTY_FFFD, 'N2')).toBe('nettoyage +++')
  })
})

describe('mario legalize (L1->L4)', () => {
  it('propagates space parent locations and projects sous_domaines_carl', () => {
    const logits = baseLogits()
    logits.corps_etat = [3, 3, 3, -5] // peinture, plomberie, enveloppe
    logits.acte = [3, -5, -5, -5, -5] // intervention
    logits.espaces = [3, -5, 3] // cuisine -> logement, garage_box -> annexe
    logits.signaux = [-5, -5, -5, 3, -5] // sinistre

    expect(decodeLogits(logits, SAMPLE_CONFIG, SAMPLE_TAXONOMY)).toEqual({
      corps_etat: ['peinture', 'plomberie', 'enveloppe'],
      acte: ['intervention'],
      lieu: ['logement', 'annexe', 'toit_facade'],
      espaces: ['cuisine', 'garage_box'],
      signaux: ['sinistre'],
      sous_domaines_carl: ['revetements', 'eau', 'sanitaires', 'enveloppe', 'sinistre']
    })
  })

  it('enforces inexploitable unless a trade or act has high confidence (>= 0.80)', () => {
    const lowTrade = baseLogits()
    lowTrade.corps_etat[0] = 0.5 // sigmoid(0.5) ≈ 0.62 < 0.80
    lowTrade.signaux[0] = 2 // inexploitable
    expect(decodeLogits(lowTrade, SAMPLE_CONFIG, SAMPLE_TAXONOMY)).toEqual(unusableResult())

    const highTrade = baseLogits()
    highTrade.corps_etat[0] = 3 // sigmoid(3) ≈ 0.95 >= 0.80
    highTrade.signaux[0] = 2 // inexploitable overridden
    const decoded = decodeLogits(highTrade, SAMPLE_CONFIG, SAMPLE_TAXONOMY)
    expect(decoded.corps_etat).toEqual(['peinture'])
    expect(decoded.signaux).toEqual([])
  })

  it('prunes risque_amiante_invasif for pure diagnostic, fourniture, or SS3 desamiantage', () => {
    const diag = baseLogits()
    diag.acte[1] = 3 // diagnostic only
    diag.signaux[1] = 3 // risque_amiante_invasif
    expect(decodeLogits(diag, SAMPLE_CONFIG, SAMPLE_TAXONOMY).signaux).toEqual([])

    const intervention = baseLogits()
    intervention.acte[0] = 3 // intervention
    intervention.signaux[1] = 3 // risque_amiante_invasif
    expect(decodeLogits(intervention, SAMPLE_CONFIG, SAMPLE_TAXONOMY).signaux).toEqual([
      'risque_amiante_invasif'
    ])
  })
})
