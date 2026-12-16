import { useCallback, useEffect, useState } from 'react'
import { parseRoute, routeFor } from './routes.ts'
import type { Page } from './routes.ts'

/** The current page, kept in step with the address bar. Back, forward and typed hashes all arrive as hashchange. */
export function useRoute(): [Page, (page: Page) => void] {
  const [page, setPage] = useState<Page>(() => parseRoute(window.location.hash))
  useEffect(() => {
    const onChange = (): void => setPage(parseRoute(window.location.hash))
    window.addEventListener('hashchange', onChange)
    // The hash may have changed between the first render and this effect.
    onChange()
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const navigate = useCallback((next: Page): void => {
    // Setting the hash adds a history entry, so Back returns to where the user was.
    if (parseRoute(window.location.hash) === next && window.location.hash.startsWith('#/')) return
    window.location.hash = routeFor(next).hash
  }, [])
  return [page, navigate]
}
