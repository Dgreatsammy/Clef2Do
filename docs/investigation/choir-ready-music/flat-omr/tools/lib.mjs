// Shared helpers for the Node tools. Needs `verovio` and `playwright` installed in tools/node_modules (see ../README.md).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import createVerovioModule from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'
import { chromium } from 'playwright'

export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const FLAT_DIR = path.dirname(HERE)
export const REPO_ROOT = path.resolve(FLAT_DIR, '../../../..')

/** --name value parser. Flags without a value are true. */
export function parseArgs(argv) {
  const o = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    const k = argv[i].slice(2)
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true
  }
  return o
}

/** Chromium: CHROME=/path/to/chrome overrides the Playwright download; NO_SANDBOX=1 for containers/root. */
export function launchBrowser() {
  return chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: process.env.NO_SANDBOX ? ['--no-sandbox'] : [],
  })
}

export async function newToolkit() {
  const VM = await createVerovioModule()
  return () => new VerovioToolkit(VM)
}

export function paperMm(paper) { return paper === 'A5' ? [148, 210] : [210, 297] }

export function verovioOptions(s) {
  const [w, h] = paperMm(s.paper)
  return { scale: s.scale, pageWidth: Math.round((w * 10 * 100) / s.scale), pageHeight: Math.round((h * 10 * 100) / s.scale), adjustPageHeight: false, breaks: 'auto', footer: 'none', pageMarginLeft: 100, pageMarginRight: 100, pageMarginTop: 120, pageMarginBottom: 100, svgViewBox: true, lyricSize: 4.5, lyricWordSpace: 3 }
}

/** Resolve a sheets.json "file" value: repo-relative, or withheld:/unconfirmed: relative to a local directory. */
export function resolveSource(file, a) {
  const m = /^(withheld|unconfirmed):(.*)$/.exec(file)
  if (m) {
    const base = m[1] === 'withheld' ? a.withheld || path.join(FLAT_DIR, 'work/withheld') : a['unconfirmed-dir'] || path.join(FLAT_DIR, 'work/unconfirmed')
    return path.join(base, m[2].replace(/^xsrc\//, 'xsrc/'))
  }
  return path.join(a.repo || REPO_ROOT, file)
}
