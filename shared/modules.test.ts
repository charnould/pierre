import { describe, expect, test } from 'bun:test'

import {
  BUSINESS_MODULE_IDS,
  businessModuleForActivityModule,
  businessModuleForSkillId,
  isBusinessModuleId
} from './modules'

describe('business module registry', () => {
  test('contains stable unique ids', () => {
    expect(new Set(BUSINESS_MODULE_IDS).size).toBe(BUSINESS_MODULE_IDS.length)
    expect(isBusinessModuleId('tickets')).toBe(true)
    expect(isBusinessModuleId('insurance')).toBe(true)
    expect(isBusinessModuleId('insurance-attestation')).toBe(false)
    expect(isBusinessModuleId('chat')).toBe(false)
  })

  test('maps transversal activity and workflow modules', () => {
    expect(businessModuleForActivityModule('reclamations')).toBe('tickets')
    expect(businessModuleForActivityModule('a_qualifier')).toBe('tickets')
    expect(businessModuleForActivityModule('impayes')).toBe('repayment')
    expect(businessModuleForActivityModule('campagnes')).toBe('bulk')
    expect(businessModuleForActivityModule('bail')).toBeNull()
    expect(businessModuleForSkillId('about')).toBe('about')
    expect(businessModuleForSkillId('report')).toBeNull()
    expect(businessModuleForSkillId('replies')).toBe('tickets')
    expect(businessModuleForSkillId('repayment')).toBe('repayment')
    expect(businessModuleForSkillId('relocation')).toBe('relocation')
    expect(businessModuleForSkillId('insurance')).toBe('insurance')
    expect(businessModuleForSkillId('unknown')).toBeNull()
  })
})
