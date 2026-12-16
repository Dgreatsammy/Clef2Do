import type { ReactElement } from 'react'
import { ROUTES } from '../routing/routes.ts'
import type { Page } from '../routing/routes.ts'

interface SiteNavProps {
  page: Page
  onQuickStart: () => void
}

/** The main navigation (D-106): plain links to hash routes, so Back and Forward work and every page can be bookmarked. */
function SiteNav({ page, onQuickStart }: SiteNavProps): ReactElement {
  return (
    <nav className="site-nav no-print" aria-label="Main">
      <ul className="site-nav__list" role="list">
        {ROUTES.map((route) => (
          <li key={route.page}>
            <a
              className="site-nav__link"
              href={route.hash}
              {...(route.page === page ? { 'aria-current': 'page' as const } : {})}
            >
              {route.label}
            </a>
          </li>
        ))}
        <li>
          <button type="button" className="site-nav__link site-nav__quick" onClick={onQuickStart}>
            Quick start
          </button>
        </li>
      </ul>
    </nav>
  )
}

export default SiteNav
