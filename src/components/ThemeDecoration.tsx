import type { ReactElement } from 'react'
import { DEFAULT_THEME } from '../state/themePreference.ts'
import type { ThemeId } from '../state/themePreference.ts'

// A thin decorative strip at the end of the header (D-064). The pictures are CSS background images in themes.css, so
// no asset is fetched. It is hidden from assistive technology, never takes pointer events, and is not printed.
function ThemeDecoration({ theme }: { theme: ThemeId }): ReactElement | null {
  if (theme === DEFAULT_THEME) return null
  return <div className="theme-deco no-print" aria-hidden="true" data-theme-deco={theme} />
}

export default ThemeDecoration
