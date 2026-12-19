import { describe, expect, test } from 'bun:test'

import { recordedPhrase, setupPieces } from './setup-pieces'

describe('setupPieces', () => {
  test('requires configuration and system prompt for the public agent (default icon built in)', () => {
    const pieces = setupPieces(
      'chatbots/default',
      {
        'chatbots/default': '{ "id": "default" }',
        'chatbots/default/AGENTS.md': 'Consigne du chatbot.'
      },
      [],
      'default'
    )

    expect(pieces.map((item) => [item.done, item.label])).toEqual([
      [true, 'Configuration'],
      [true, 'Prompt système']
    ])
  })

  test('ignores a blank value for default and internal agents', () => {
    expect(
      setupPieces(
        'chatbots/default',
        { 'chatbots/default': '  ' },
        ['chatbots/icons/icon.svg'],
        'default'
      ).map((item) => item.done)
    ).toEqual([false, false])

    expect(
      setupPieces('chatbots/default', {}, ['chatbots/icons/icon.svg'], 'cadre').map(
        (item) => item.id
      )
    ).toEqual(['chatbots/cadre', 'chatbots/cadre/AGENTS.md'])
  })

  test('lists the four repayment documents and the messages piece', () => {
    const pieces = setupPieces(
      'repayment',
      { repayment: '{ "phases": [] }', 'repayment/messages': '[]' },
      ['repayment/plan.docx']
    )
    expect(pieces.map((item) => [item.done, item.label])).toEqual([
      [true, 'Configuration'],
      [true, 'Plan d’apurement'],
      [false, 'Protocole de cohésion sociale'],
      [false, 'Diagnostic social et financier'],
      [false, 'Courrier standard'],
      [true, 'Messages']
    ])
    expect(recordedPhrase('Messages')).toBe('Messages, enregistrés')
    expect(recordedPhrase('Courrier')).toBe('Courrier, enregistré')
    expect(recordedPhrase('Configuration')).toBe('Configuration, enregistrée')
    expect(recordedPhrase('Plan d’apurement')).toBe('Plan d’apurement, enregistré')
  })

  test('lists the remaining entries', () => {
    expect(setupPieces('tickets', {}, []).map((item) => item.id)).toEqual([
      'tickets',
      'tickets/letter.docx'
    ])
    expect(setupPieces('about/AGENTS.md', { 'about/AGENTS.md': 'Synthèse.' }, [])).toEqual([])
    expect(setupPieces('report/AGENTS.md', {}, [])).toEqual([])
  })
})
