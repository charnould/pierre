import { describe, expect, test } from 'bun:test'

import {
  authorInitials,
  databaseTimelineActor,
  parseActivityAuthor
} from '@/shared/lib/timeline/parse-activity-author'

describe('parseActivityAuthor', () => {
  test('parses each canonical prefix-free actor token', () => {
    expect(parseActivityAuthor('@alice')).toEqual({
      kind: 'user',
      id: 'alice',
      label: 'alice'
    })
    expect(parseActivityAuthor('@alice.martin')).toEqual({
      kind: 'user',
      id: 'alice.martin',
      label: 'alice.martin'
    })
    expect(parseActivityAuthor('@agent')).toEqual({
      kind: 'agent',
      id: 'agent',
      label: 'Bot'
    })
    expect(parseActivityAuthor('automatisation')).toEqual({
      kind: 'automation',
      id: 'automatisation',
      label: 'Automatisation'
    })
    expect(parseActivityAuthor('campagne')).toEqual({
      kind: 'automation',
      id: 'campagne',
      label: 'Campagne'
    })
    expect(parseActivityAuthor('systeme')).toEqual({
      kind: 'system',
      id: 'systeme',
      label: 'Système'
    })
    expect(parseActivityAuthor('erp')).toEqual({
      kind: 'database',
      id: 'erp',
      label: 'ERP'
    })
    expect(parseActivityAuthor('locataire')).toEqual({
      kind: 'tenant',
      id: 'locataire',
      label: 'Locataire'
    })
    expect(parseActivityAuthor('candidat')).toEqual({
      kind: 'candidate',
      id: 'candidat',
      label: 'Candidat'
    })
    expect(parseActivityAuthor('prestataire')).toEqual({
      kind: 'external',
      id: 'prestataire',
      label: 'Prestataire'
    })
    expect(parseActivityAuthor('caf')).toEqual({
      kind: 'external',
      id: 'caf',
      label: 'CAF'
    })
  })

  test('treats unprefixed and empty authors as unknown', () => {
    expect(parseActivityAuthor('alice')).toEqual({
      kind: 'unknown',
      id: 'alice',
      label: 'alice'
    })
    expect(parseActivityAuthor('')).toEqual({
      kind: 'unknown',
      id: '',
      label: ''
    })
    expect(parseActivityAuthor(null)).toEqual({
      kind: 'unknown',
      id: '',
      label: ''
    })
    expect(parseActivityAuthor('foo:bar')).toEqual({
      kind: 'unknown',
      id: 'foo:bar',
      label: 'foo:bar'
    })
  })
})

describe('databaseTimelineActor', () => {
  test('labels the synthetic ledger actor', () => {
    expect(databaseTimelineActor()).toEqual({
      kind: 'database',
      id: 'database',
      label: 'Base de données'
    })
  })
})

describe('authorInitials', () => {
  test('uses two letters from a single token', () => {
    expect(authorInitials('alice')).toBe('AL')
    expect(authorInitials('A')).toBe('A')
  })

  test('uses first letters of two tokens', () => {
    expect(authorInitials('alice martin')).toBe('AM')
    expect(authorInitials('alice.martin')).toBe('AM')
  })

  test('uppercases and handles empty', () => {
    expect(authorInitials('  cd  ')).toBe('CD')
    expect(authorInitials('')).toBe('?')
  })
})
