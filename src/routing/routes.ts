// Site routes (D-106). Hash routes only: the hosting needs no change and a reload never asks the server for a path.
// Pure: no React or DOM, so the table and the parser are easy to test.
import { MAX_LINK_HASH_LENGTH } from '../share/practiceLink.ts'

export type Page = 'home' | 'practise' | 'find' | 'hymns' | 'help'

export interface RouteInfo {
  page: Page
  /** The hash that selects the page, including the leading "#". */
  hash: string
  /** Text of the navigation link. */
  label: string
  /** Text of document.title. */
  title: string
}

export const ROUTES: readonly RouteInfo[] = [
  { page: 'home', hash: '#/', label: 'Home', title: 'Clef2Do – Choir sol-fa practice' },
  { page: 'practise', hash: '#/practise', label: 'Practise', title: 'Practise – Clef2Do' },
  { page: 'find', hash: '#/find', label: 'Find a Score', title: 'Find a Score – Clef2Do' },
  { page: 'hymns', hash: '#/hymns', label: 'Hymns', title: 'Hymns – Clef2Do' },
  { page: 'help', hash: '#/help', label: 'Help', title: 'Help – Clef2Do' },
]

export function routeFor(page: Page): RouteInfo {
  return ROUTES.find((route) => route.page === page) ?? ROUTES[0]!
}

/**
 * The page a hash selects.
 *  1. "#/name" is a page route (a trailing slash or a "?query" after it is ignored); an unknown name is Home.
 *  2. A practice link ("#sample=..." or "#library=...", no slash, D-039 and D-101) opens Practise. It is
 *     recognised by its key, so a link with a bad value still opens Practise, where its notice is shown.
 *  3. Anything else, including an empty hash, is Home.
 * A route (1) wins over a practice-link key (2) when both could apply.
 */
export function parseRoute(hash: string): Page {
  const text = hash.startsWith('#') ? hash.slice(1) : hash
  if (text.startsWith('/')) {
    const name = text.slice(1).split(/[?#]/)[0]!.replace(/\/+$/, '').toLowerCase()
    return ROUTES.find((route) => route.hash === `#/${name}` && route.page !== 'home')?.page ?? 'home'
  }
  const keys = hash.length > MAX_LINK_HASH_LENGTH ? [] : Array.from(new URLSearchParams(text).keys())
  if (keys.includes('sample') || keys.includes('library')) return 'practise'
  return 'home'
}
