// Vite plugin that writes the optional Cloudflare Web Analytics beacon into index.html (D-097).
// Off unless VITE_CF_BEACON_TOKEN is set at build time; with no valid token the HTML is left untouched.
// The beacon is page-view only: it receives no import, score or file information.
import type { Plugin, ResolvedConfig } from 'vite';

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

/** A site token is hex or alphanumeric; anything else is ignored rather than put into the page. */
export function validBeaconToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(token);
}

/** The script tag for a token, or '' when the token is absent or invalid. The validated token needs no escaping. */
export function beaconTag(token: unknown): string {
  if (!validBeaconToken(token)) return '';
  return `<script defer src="${BEACON_SRC}" data-cf-beacon='${JSON.stringify({ token })}'></script>`;
}

/** Inserts the tag before the closing body tag, once. Returns the HTML unchanged when there is no tag or no body end. */
export function injectBeacon(html: string, token: unknown): string {
  const tag = beaconTag(token);
  if (!tag || !html.includes('</body>')) return html;
  return html.replace('</body>', () => `  ${tag}\n  </body>`);
}

export function beaconPlugin(): Plugin {
  let token: unknown;
  return {
    name: 'solfa-beacon',
    configResolved(config: ResolvedConfig): void {
      // config.env already reflects envDir, the mode and process.env for VITE_ names, the same as the client sees.
      token = (config.env as Record<string, unknown>).VITE_CF_BEACON_TOKEN;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html: string): string {
        return injectBeacon(html, token);
      },
    },
  };
}
