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

  it('shows My part as five aria-pressed buttons in a labelled group', () => {
    render()
    const group = container.querySelector('.mixer__mine [role="group"]')!
    expect(group.getAttribute('aria-label')).toBe('My part')
    expect(container.querySelector('.mixer__mine input')).toBeNull()
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['All parts', '✓ Soprano', 'Alto', 'Tenor', 'Bass'])
    expect(buttons.every((b) => b.type === 'button' && b.classList.contains('pb-button--toggle'))).toBe(true)
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false'])
    act(() => buttons[0]!.click())
    expect(dispatch).toHaveBeenCalledWith({ type: 'setMyPart', part: null })
    act(() => buttons[3]!.click())
    expect(dispatch).toHaveBeenCalledWith({ type: 'setMyPart', part: 2 })
  })

  it('presses All parts only with no My part and no solo; mixed solos press nothing', () => {
    const none = names.map(() => ({ soloed: false }) as PartMixState)
    const pressedFor = (p: PartMixState[], my: number | null): (string | null)[] => {
      act(() => root.render(createElement(PartMixer, { names, parts: p, myPart: my, dispatch })))
      return [...container.querySelectorAll('.mixer__mine button')].map((b) => b.getAttribute('aria-pressed'))
    }
    expect(pressedFor(none, null)).toEqual(['true', 'false', 'false', 'false', 'false'])
    const two = names.map((_, i) => ({ soloed: i < 2 }) as PartMixState)
    expect(pressedFor(two, null)).toEqual(['false', 'false', 'false', 'false', 'false'])
  })

  it('flags an incomplete part inside its My part button', () => {
    render([false, false, true, false])
    const buttons = [...container.querySelectorAll('.mixer__mine button')]
    expect(buttons[3]!.textContent).toBe('Tenor (incomplete)')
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
