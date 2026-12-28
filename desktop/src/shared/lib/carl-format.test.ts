import { describe, expect, test } from 'bun:test'

import {
  Accessibility,
  AlertTriangle,
  Angry,
  Box,
  DoorOpen,
  Hammer,
  Layers,
  MapPin,
  Meh,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Tag,
  Wrench,
  Zap
} from 'lucide-react'

import {
  carlBadgeTone,
  carlFieldIcon,
  extractCarlWorkPills,
  formatCarlValue,
  isCarlField,
  readCarlFieldValues
} from './carl-format'

describe('carl-format', () => {
  test('formats known CARL v2 enums in French and humanizes snake_case values', () => {
    expect(formatCarlValue('tranquillite')).toBe('Tranquillité')
    expect(formatCarlValue('menacee')).toBe('Menacée')
    expect(formatCarlValue('parties_communes')).toBe('Parties communes')
    expect(formatCarlValue('recuperable')).toBe('Récupérable')
    expect(formatCarlValue('pmr')).toBe('PMR')
    expect(formatCarlValue('daaf')).toBe('DAAF')
    expect(formatCarlValue('volet_defectueux')).toBe('Volet defectueux')
  })

  test('assigns semantic badge tones only to notable physical integrity and tone alerts', () => {
    expect(carlBadgeTone('integrite', 'atteinte')).toBe('destructive')
    expect(carlBadgeTone('integrite', 'menacee')).toBe('warning')
    expect(carlBadgeTone('integrite', 'intacte')).toBeNull()
    expect(carlBadgeTone('ton', 'agressif')).toBe('destructive')
    expect(carlBadgeTone('ton', 'insatisfait')).toBe('warning')
    expect(carlBadgeTone('ton', 'neutre')).toBeNull()
    expect(carlBadgeTone('domaine', 'technique')).toBeNull()
  })

  test('identifies all 11 CARL v2 fields case-insensitively and maps them to consistent icons', () => {
    expect(isCarlField('domaine')).toBe(true)
    expect(isCarlField('METIERS')).toBe(true)
    expect(isCarlField('actes')).toBe(true)
    expect(isCarlField('statut')).toBe(false)

    expect(carlFieldIcon('domaine', 'technique')).toBe(Layers)
    expect(carlFieldIcon('metiers', 'plomberie')).toBe(Wrench)
    expect(carlFieldIcon('ouvrages', 'wc')).toBe(Box)
    expect(carlFieldIcon('integrite', 'atteinte')).toBe(ShieldAlert)
    expect(carlFieldIcon('integrite', 'intacte')).toBe(ShieldCheck)
    expect(carlFieldIcon('lieux', 'logement')).toBe(MapPin)
    expect(carlFieldIcon('espaces', 'cuisine')).toBe(DoorOpen)
    expect(carlFieldIcon('imputations', 'bailleur')).toBe(Scale)
    expect(carlFieldIcon('actes', 'remplacement')).toBe(Hammer)
    expect(carlFieldIcon('actes', 'securisation')).toBe(ShieldAlert)
    expect(carlFieldIcon('signaux', 'pmr')).toBe(Accessibility)
    expect(carlFieldIcon('signaux', 'energie')).toBe(Zap)
    expect(carlFieldIcon('signaux', 'sinistre')).toBe(AlertTriangle)
    expect(carlFieldIcon('ton', 'agressif')).toBe(Angry)
    expect(carlFieldIcon('ton', 'insatisfait')).toBe(Meh)
    expect(carlFieldIcon('ton', 'neutre')).toBe(Smile)
    expect(carlFieldIcon('motif', 'fuite')).toBe(Tag)
  })

  test('reads scalar, array and JSON-array CARL values without JSON.stringify', () => {
    expect(readCarlFieldValues({ domaine: 'technique' }, 'domaine')).toEqual(['technique'])
    expect(readCarlFieldValues({ metiers: ['plomberie', 'sol'] }, 'metiers')).toEqual([
      'plomberie',
      'sol'
    ])
    expect(readCarlFieldValues({ lieux: '["logement","toit_facade"]' }, 'lieux')).toEqual([
      'logement',
      'toit_facade'
    ])
    expect(readCarlFieldValues({ metiers: [] }, 'metiers')).toEqual([])
  })

  test('extracts CARL work pills preferring espaces over lieux and filtering inexploitable when qualified', () => {
    const pills = extractCarlWorkPills({
      date: '2026-11-10',
      type: 'commande.emise',
      acteur: 'erp',
      ref: 'BDC-1',
      metiers: ['enveloppe'],
      actes: ['securisation'],
      lieux: ['toit_facade'],
      espaces: ['toiture'],
      signaux: ['sinistre', 'inexploitable']
    })
    expect(pills.map((p) => p.key)).toEqual([
      'metiers:enveloppe',
      'actes:securisation',
      'espaces:toiture',
      'signaux:sinistre'
    ])
  })
})
