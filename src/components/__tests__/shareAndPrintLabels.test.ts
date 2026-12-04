// @vitest-environment happy-dom
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ShareControls from '../ShareControls.tsx'
import PrintControls from '../Print/PrintControls.tsx'
import type { ImportSource } from '../../state/importState.ts'
import type { ViewPart } from '../../presentation/scoreViewModel.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const printScore = vi.hoisted(() => vi.fn())
vi.mock('../../print/triggerPrint.ts', () => ({ printScore }))

let container: HTMLElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function shareLabel(source: ImportSource): string {
  act(() => root.render(createElement(ShareControls, { source, shift: 0, part: null, partOmitted: false })))
  return container.querySelector('button')!.textContent ?? ''
}
const fileSource = (name: string): ImportSource => ({ kind: 'file', file: new File(['x'], name) }) as ImportSource

describe('Share score label', () => {
  it('shows the real file extension', () => {
    expect(shareLabel(fileSource('hymn.mxl'))).toBe('Share score (.mxl)')
    expect(shareLabel(fileSource('hymn.musicxml'))).toBe('Share score (.musicxml)')
    expect(shareLabel(fileSource('Hymn.XML'))).toBe('Share score (.xml)')
  })
  it('shows .musicxml for a sample', () => {
    expect(shareLabel({ kind: 'sample', sampleName: 'alleluia' } as ImportSource)).toBe('Share score (.musicxml)')
  })
  it('falls back to MusicXML when no extension is known', () => {
    expect(shareLabel(fileSource('hymn'))).toBe('Share score (MusicXML)')
  })
})

describe('Print button', () => {
  it('reads "Print / Save as PDF" and keeps its handler', () => {
    const parts = [{ id: 'P1', name: 'Soprano' }] as ViewPart[]
    act(() => root.render(createElement(PrintControls, { parts })))
    const button = container.querySelector('button')!
    expect(button.textContent).toBe('Print / Save as PDF')
    act(() => button.click())
    expect(printScore).toHaveBeenCalledWith(null)
  })
})
