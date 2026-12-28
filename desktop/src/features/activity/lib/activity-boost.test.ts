import { describe, expect, it } from 'bun:test'

import type { Activity } from '@pierre/shared/activities'

import {
  activityActorHandle,
  activityBoostPatch,
  canBoostActivity,
  currentActivityBoost
} from './activity-boost'

function sampleActivity(
  overrides: Partial<Pick<Activity, 'author' | 'type'>> = {}
): Pick<Activity, 'author' | 'type'> {
  return {
    type: 'note',
    author: '@bob',
    ...overrides
  }
}

describe('activityActorHandle', () => {
  it('derives a prefix-free @login handle from an email or login', () => {
    expect(activityActorHandle('Alice@Exemple.fr')).toBe('@alice')
    expect(activityActorHandle('bob')).toBe('@bob')
  })

  it('keeps an already normalized @handle', () => {
    expect(activityActorHandle('@bob')).toBe('@bob')
  })
})

describe('canBoostActivity', () => {
  it('allows boosting another collaborator’s action', () => {
    expect(canBoostActivity(sampleActivity(), 'alice@exemple.fr')).toBe(true)
    expect(canBoostActivity(sampleActivity({ type: 'tache' }), 'alice@exemple.fr')).toBe(true)
    expect(canBoostActivity(sampleActivity({ type: 'campagne' }), 'alice@exemple.fr')).toBe(true)
  })

  it('rejects own actions and non-human authors', () => {
    expect(canBoostActivity(sampleActivity(), 'bob@exemple.fr')).toBe(false)
    expect(canBoostActivity(sampleActivity({ author: '@agent' }), 'alice@exemple.fr')).toBe(false)
    expect(canBoostActivity(sampleActivity({ author: 'systeme' }), 'alice@exemple.fr')).toBe(false)
  })
})

describe('currentActivityBoost', () => {
  it('reads the current user’s emoji', () => {
    expect(currentActivityBoost('👍')).toBe('👍')
    expect(currentActivityBoost(null)).toBeUndefined()
  })
})

describe('activityBoostPatch', () => {
  it('builds setBoost', () => {
    expect(activityBoostPatch('👏')).toEqual({
      operation: 'setBoost',
      emoji: '👏'
    })
    expect(activityBoostPatch(null)).toEqual({
      operation: 'setBoost',
      emoji: null
    })
  })
})
