import { describe, expect, test } from 'bun:test'

import {
  Angry,
  CornerDownRight,
  Layers,
  MapPin,
  Meh,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Tag
} from 'lucide-react'

import { carlBadgeTone, carlFieldIcon, formatCarlValue, isCarlField } from './carl-format'

describe('carl-format', () => {
  test('formats known enums in French and humanizes snake_case values', () => {
    expect(formatCarlValue('tranquillite_residentielle')).toBe('Tranquillité résidentielle')
    expect(formatCarlValue('menacee')).toBe('Menacée')
    expect(formatCarlValue('parties_communes')).toBe('Parties communes')
    expect(formatCarlValue('indeterminee')).toBe('Indéterminée')
    expect(formatCarlValue('volet_defectueux')).toBe('Volet defectueux')
  })

  test('assigns semantic badge tones only to notable physical integrity and tone alerts', () => {
    expect(carlBadgeTone('integrite_physique', 'atteinte')).toBe('destructive')
    expect(carlBadgeTone('integrite_physique', 'menacee')).toBe('warning')
    expect(carlBadgeTone('integrite_physique', 'intacte')).toBeNull()
    expect(carlBadgeTone('ton', 'agressif')).toBe('destructive')
    expect(carlBadgeTone('ton', 'insatisfait')).toBe('warning')
    expect(carlBadgeTone('ton', 'neutre')).toBeNull()
    expect(carlBadgeTone('domaine', 'technique')).toBeNull()
  })

  test('identifies CARL fields case-insensitively and maps them to consistent icons', () => {
    expect(isCarlField('domaine')).toBe(true)
    expect(isCarlField('SOUS_DOMAINE')).toBe(true)
    expect(isCarlField('statut')).toBe(false)

    expect(carlFieldIcon('domaine', 'technique')).toBe(Layers)
    expect(carlFieldIcon('sous_domaine', 'eau')).toBe(CornerDownRight)
    expect(carlFieldIcon('integrite_physique', 'atteinte')).toBe(ShieldAlert)
    expect(carlFieldIcon('integrite_physique', 'intacte')).toBe(ShieldCheck)
    expect(carlFieldIcon('lieu', 'logement')).toBe(MapPin)
    expect(carlFieldIcon('obligation_reglementaire', 'bailleur')).toBe(Scale)
    expect(carlFieldIcon('ton', 'agressif')).toBe(Angry)
    expect(carlFieldIcon('ton', 'insatisfait')).toBe(Meh)
    expect(carlFieldIcon('ton', 'neutre')).toBe(Smile)
    expect(carlFieldIcon('motif', 'fuite')).toBe(Tag)
  })
})
