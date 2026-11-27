import { describe, expect, test } from 'bun:test'

import { setupDesktopTestDom } from '@test/dom-harness'

import { isFocusInHiddenPanel } from './release-hidden-panel-focus'

setupDesktopTestDom()

describe('isFocusInHiddenPanel', () => {
  test('returns true for input inside hidden tab-panel', () => {
    const panel = document.createElement('div')
    panel.dataset.tabPanel = ''
    panel.className = 'hidden'
    const input = document.createElement('input')
    panel.append(input)
    document.body.append(panel)
    expect(isFocusInHiddenPanel(input)).toBe(true)
    panel.remove()
  })

  test('returns true when panel has pointer-events none', () => {
    const panel = document.createElement('div')
    panel.dataset.tabPanel = ''
    panel.style.pointerEvents = 'none'
    const textarea = document.createElement('textarea')
    panel.append(textarea)
    document.body.append(panel)
    expect(isFocusInHiddenPanel(textarea)).toBe(true)
    panel.remove()
  })

  test('returns false for visible panel', () => {
    const panel = document.createElement('div')
    panel.dataset.tabPanel = ''
    const input = document.createElement('input')
    panel.append(input)
    document.body.append(panel)
    expect(isFocusInHiddenPanel(input)).toBe(false)
    panel.remove()
  })

  test('returns false outside tab-panel', () => {
    const button = document.createElement('button')
    expect(isFocusInHiddenPanel(button)).toBe(false)
  })
})
