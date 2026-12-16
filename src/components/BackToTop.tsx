import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { pauseFollowScroll } from './ScoreView/followScroll.ts'

/** How far down the page (in CSS pixels) before the control appears. */
export const BACK_TO_TOP_THRESHOLD = 240

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A discreet floating control that returns to the top of the page (D-063). Absent while at the top. */
function BackToTop(): ReactElement | null {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const update = (): void => setVisible(window.scrollY > BACK_TO_TOP_THRESHOLD)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  if (!visible) return null
  return (
    <button
      type="button"
      className="back-to-top no-print"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => {
        pauseFollowScroll()
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        // The control disappears at the top; move focus to the page start so keyboard users keep their place.
        const h1 = Array.from(document.querySelectorAll<HTMLElement>('h1')).find((el) => el.closest('[hidden]') === null) ?? null
        if (h1 !== null) {
          h1.tabIndex = -1
          h1.focus({ preventScroll: true })
        }
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  )
}

export default BackToTop
