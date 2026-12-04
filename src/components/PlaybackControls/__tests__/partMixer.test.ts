// @vitest-environment happy-dom
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartMixState } from '../../../audio/types.ts'
import PartMixer from '../PartMixer.tsx'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const names = ['Soprano', 'Alto', 'Tenor', 'Bass']
const parts: PartMixState[] = names.map((_, i) => ({ soloed: i === 1, muted: false }) as PartMixState)
let container: HTMLElement
let root: Root
const dispatch = vi.fn()
beforeEach(() => {
  dispatch.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(incomplete: boolean[] = []): void {
  act(() => root.render(createElement(PartMixer, { names, parts, myPart: 0, incomplete, dispatch })))
}

describe('PartMixer labels', () => {
  it('has no static name text beside the solo buttons', () => {
    render()
    expect(container.querySelector('.mixer__name')).toBeNull()
    for (const row of container.querySelectorAll('.mixer__row')) {
      expect(row.children.length).toBe(1)
      expect(row.firstElementChild?.tagName).toBe('BUTTON')
    }
  })

  it('keeps the solo buttons, their names, aria-labels and pressed state', () => {
    render()
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.mixer__parts button')]
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(names.map((n) => `Solo ${n}`))
    expect(buttons.map((b) => b.textContent)).toEqual(['Soprano', '✓ Alto', 'Tenor', 'Bass'])
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    act(() => buttons[2]!.click())
    expect(dispatch).toHaveBeenCalledWith({ type: 'toggleSolo', part: 2 })
  })

  it('keeps the My part radios, including All parts', () => {
    render()
    const labels = [...container.querySelectorAll('.mixer__mine label')].map((l) => l.textContent)
    expect(labels).toEqual(['All parts', ...names])
    const radios = [...container.querySelectorAll<HTMLInputElement>('.mixer__mine input')]
    expect(radios.map((r) => r.checked)).toEqual([false, true, false, false, false])
    act(() => radios[0]!.click())
    expect(dispatch).toHaveBeenCalledWith({ type: 'setMyPart', part: null })
  })

  it('still flags an incomplete part next to its button', () => {
    render([false, false, true, false])
    const flags = container.querySelectorAll('.mixer__parts .mixer__incomplete')
    expect(flags.length).toBe(1)
    expect(flags[0]!.textContent).toBe('(incomplete)')
    expect(flags[0]!.previousElementSibling?.getAttribute('aria-label')).toBe('Solo Tenor')
    expect(flags[0]!.getAttribute('title')).toContain('nothing is played')
  })
})
