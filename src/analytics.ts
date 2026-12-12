// Optional Cloudflare Web Analytics (D-097). Off unless VITE_CF_BEACON_TOKEN was set at build time.
// With no token nothing is added to the page and no request is made. The beacon is page-view only:
// it receives no import, score or file information.

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js'

/** A site token is hex or alphanumeric; anything else is ignored rather than put into the page. */
export function validBeaconToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(token)
}

/** Adds the async beacon script. Returns true when it was added. Never throws. */
export function installBeacon(token: unknown, doc: Document = document): boolean {
  try {
    if (!validBeaconToken(token)) return false
    const script = doc.createElement('script')
    script.defer = true
    script.async = true
    script.src = BEACON_SRC
    script.setAttribute('data-cf-beacon', JSON.stringify({ token }))
    doc.head.appendChild(script)
    return true
  } catch {
    return false
  }
}
