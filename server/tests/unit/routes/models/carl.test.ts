import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { classifyCarl as controller } from '../../../../routes/models'
import {
  type CarlConfig,
  type CarlLogits,
  type CarlOntologyIndex,
  legalize,
  padBatch,
  unusableResult
} from '../../../../utils/carl'
import { normalize, prepareFffdTable } from '../../../../utils/carl-normalize'

const app = new Hono()
app.post('/carl', controller)

describe('POST /carl', () => {
  it('rejects a body that is not JSON', async () => {
    const response = await app.request('/carl', {
      method: 'POST',
      body: 'non'
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid', message: 'Corps JSON attendu.' }
    })
  })

  it('rejects an empty text', async () => {
    const response = await app.request('/carl', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texte: '   ' })
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid', message: 'Texte vide.' }
    })
  })

  it('rejects a missing text', async () => {
    const response = await app.request('/carl', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid', message: 'Texte vide.' }
    })
  })

  it('rejects an invalid registre value', async () => {
    const response = await app.request('/carl', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texte: 'Fuite eau', registre: 'inconnu' })
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: {
        code: 'invalid',
        message: 'Registre invalide (reclamation ou travaux attendu).'
      }
    })
  })
})

describe('carl padBatch', () => {
  it('pads to Math.max(8, maxSeq) without rounding to multiple of 8 and caps at maxTokens', () => {
    const short = padBatch([[1, 2, 3]], 99)
    expect(short.batch).toBe(1)
    expect(short.seqLen).toBe(8)
    expect([...short.inputIds]).toEqual([1n, 2n, 3n, 99n, 99n, 99n, 99n, 99n])
    expect([...short.attentionMask]).toEqual([1n, 1n, 1n, 0n, 0n, 0n, 0n, 0n])

    const eleven = padBatch(
      [
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        [4, 5]
      ],
      0
    )
    expect(eleven.batch).toBe(2)
    expect(eleven.seqLen).toBe(11)
    expect(eleven.inputIds.length).toBe(22)
    expect(eleven.attentionMask[11]).toBe(1n)
    expect(eleven.attentionMask[12]).toBe(1n)
    expect(eleven.attentionMask[13]).toBe(0n)

    const capped = padBatch([Array.from({ length: 600 }, (_, i) => i + 1)], 0, 512)
    expect(capped.seqLen).toBe(512)
    expect(capped.inputIds[511]).toBe(512n)
  })
})

describe('carl normalize', () => {
  const fffd = prepareFffdTable({
    regles: [],
    mots: [{ de: 's\ufffdjour', vers: 'séjour' }]
  })

  it('strips ERP noise, quantities and PII in travaux register', () => {
    expect(normalize('Art:4521 - Dépose sol PVC s\ufffdjour - Qté:12', 'travaux', fffd)).toBe(
      'Dépose sol PVC séjour'
    )
    expect(normalize('Peinture Qté:0', 'travaux', fffd)).toBe('')
    expect(normalize('d_eau chaude', 'travaux', fffd)).toBe("d'eau chaude")
  })

  it('preserves accents, casing and punctuation while stripping PII in reclamation register', () => {
    expect(
      normalize(
        'Bonjour ! Contactez jean.dupont@example.fr ou 06 12 34 56 78 SVP.',
        'reclamation',
        fffd
      )
    ).toBe('Bonjour ! Contactez ou SVP.')
    expect(normalize('   !!!   ', 'reclamation', fffd)).toBe('')
  })
})

describe('carl legalize & unusableResult', () => {
  const ontology: CarlOntologyIndex = {
    ordre: {
      metiers: ['plomberie', 'chauffage', 'enveloppe', 'ascenseur', 'sol'],
      ouvrages: ['wc', 'ecs'],
      lieux: ['logement', 'annexe', 'parties_communes', 'toit_facade', 'abords', 'chez_voisin'],
      espaces: ['salle_de_bain', 'toiture', 'jardin_privatif'],
      imputations: ['bailleur', 'locataire', 'recuperable'],
      signaux: [
        'sinistre',
        'surete',
        'degradation',
        'pmr',
        'energie',
        'inexploitable',
        'amiante',
        'hors_perimetre'
      ],
      actes: [
        'entretien',
        'remplacement',
        'diagnostic',
        'fourniture',
        'securisation',
        'desamiantage',
        'frais'
      ],
      code: [
        'technique.toiture_infiltration',
        'administratif.loyer_quittance',
        'inexploitable',
        'hors_perimetre'
      ],
      integrite: ['intacte', 'menacee', 'atteinte'],
      ton: ['neutre', 'insatisfait', 'agressif']
    },
    lieu_parent: {
      salle_de_bain: 'logement',
      toiture: 'toit_facade',
      jardin_privatif: 'abords'
    },
    metier_parent: {
      wc: 'plomberie'
    },
    parents_candidats: {
      ecs: ['plomberie', 'chauffage']
    },
    motif_metier: {
      'technique.toiture_infiltration': 'enveloppe',
      'administratif.loyer_quittance': null
    },
    motif_ouvrage: {
      'technique.toiture_infiltration': null,
      'administratif.loyer_quittance': null
    },
    masques: {
      travaux: { lieux: ['chez_voisin'], signaux: ['hors_perimetre'] },
      reclamation: { lieux: [], signaux: ['amiante'] }
    }
  }

  const config: CarlConfig = {
    temperatures: {
      metiers: 1,
      ouvrages: 1,
      lieux: 1,
      espaces: 1,
      imputations: 1,
      signaux: 1,
      actes: 1,
      code: 1,
      integrite: 1,
      ton: 1
    },
    seuils_f1: {
      metiers: Object.fromEntries(ontology.ordre.metiers.map((k) => [k, 0.5])),
      ouvrages: Object.fromEntries(ontology.ordre.ouvrages.map((k) => [k, 0.5])),
      lieux: Object.fromEntries(ontology.ordre.lieux.map((k) => [k, 0.5])),
      espaces: Object.fromEntries(ontology.ordre.espaces.map((k) => [k, 0.5])),
      imputations: Object.fromEntries(ontology.ordre.imputations.map((k) => [k, 0.5])),
      signaux: Object.fromEntries(ontology.ordre.signaux.map((k) => [k, 0.5])),
      actes: Object.fromEntries(ontology.ordre.actes.map((k) => [k, 0.5]))
    },
    tau_pmr: 0.5,
    tau_logt: 0.5,
    tau_inexp: 0.5
  }

  function low(size: number, activeIndices: number[] = []): number[] {
    const out = Array.from({ length: size }, () => -8)
    for (const idx of activeIndices) out[idx] = 8
    return out
  }

  it('produces zero-sentinel unusableResult for both registers', () => {
    expect(unusableResult('travaux')).toEqual({
      actes: [],
      metiers: [],
      ouvrages: [],
      lieux: [],
      espaces: [],
      imputations: [],
      signaux: ['inexploitable']
    })
    expect(unusableResult('reclamation', 'agressif')).toEqual({
      domaine: null,
      motif: null,
      integrite: null,
      ton: 'agressif',
      metiers: [],
      ouvrages: [],
      lieux: [],
      espaces: [],
      imputations: [],
      signaux: ['inexploitable']
    })
  })

  it('enforces L1 upward pooling, motif forcing, register masks and L5 on reclamation', () => {
    const logits: CarlLogits = {
      metiers: low(5),
      ouvrages: low(2),
      lieux: low(6),
      espaces: low(3, [0]), // salle_de_bain -> logement
      imputations: low(3, [0]), // bailleur
      signaux: low(8, [0, 6]), // sinistre + amiante (masked in reclamation)
      code: low(4, [0]), // technique.toiture_infiltration -> forces enveloppe -> toit_facade
      integrite: low(3, [1]), // menacee
      ton: low(3, [2]) // agressif
    }
    expect(legalize(logits, config, ontology, 'reclamation')).toEqual({
      domaine: 'technique',
      motif: 'toiture_infiltration',
      integrite: 'menacee',
      ton: 'agressif',
      metiers: ['enveloppe'],
      ouvrages: [],
      lieux: ['logement', 'toit_facade'],
      espaces: ['salle_de_bain'],
      imputations: ['bailleur'],
      signaux: ['sinistre']
    })
  })

  it('empties non-tone fields when reclamation code is hors_perimetre', () => {
    const logits: CarlLogits = {
      metiers: low(5, [0]),
      ouvrages: low(2),
      lieux: low(6, [0]),
      espaces: low(3),
      imputations: low(3, [0]),
      signaux: low(8),
      code: low(4, [3]), // hors_perimetre
      integrite: low(3, [0]),
      ton: low(3, [1]) // insatisfait
    }
    expect(legalize(logits, config, ontology, 'reclamation')).toEqual({
      domaine: null,
      motif: null,
      integrite: null,
      ton: 'insatisfait',
      metiers: [],
      ouvrages: [],
      lieux: [],
      espaces: [],
      imputations: [],
      signaux: ['hors_perimetre']
    })
  })

  it('applies L4 amiante purge and L5 private-space recuperable purge on travaux', () => {
    const logits: CarlLogits = {
      metiers: low(5, [4]), // sol
      ouvrages: low(2),
      lieux: low(6, [5]), // chez_voisin masked out in travaux
      espaces: low(3, [2]), // jardin_privatif -> abords, purges recuperable
      imputations: low(3, [2]), // recuperable -> purged
      signaux: low(8, [6]), // amiante -> purged on diagnostic only
      actes: low(7, [2]) // diagnostic
    }
    expect(legalize(logits, config, ontology, 'travaux')).toEqual({
      actes: ['diagnostic'],
      metiers: ['sol'],
      ouvrages: [],
      lieux: ['abords'],
      espaces: ['jardin_privatif'],
      imputations: [],
      signaux: []
    })
  })
})
