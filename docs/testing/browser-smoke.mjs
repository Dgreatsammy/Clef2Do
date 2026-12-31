// Cross-browser smoke checks for Clef2Do. Node ESM, no dependencies of its own; Playwright must already be installed.
// Not part of vitest. See README.md in this folder.
//   node docs/testing/browser-smoke.mjs [--base URL | --serve DIR] [--engines chromium,android,firefox,webkit] [--out FILE] [--acapella] [--only CHECK-ID]
// Default: serve ./dist with a built-in static server and run every engine that can launch.
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? fallback : (process.argv[i + 1] ?? true) }
const flag = (name) => process.argv.includes(`--${name}`)

// ---- Playwright: PLAYWRIGHT_DIR, then a local install, then the global one ---------------------------------------------------
function loadPlaywright() {
  const tries = []
  if (process.env.PLAYWRIGHT_DIR) tries.push(process.env.PLAYWRIGHT_DIR)
  tries.push('playwright')
  try {
    const root = execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    tries.push(path.join(root, 'playwright'), path.join(root, '@playwright/mcp/node_modules/playwright'))
  } catch { /* no npm */ }
  for (const t of tries) {
    try { return createRequire(path.join(repo, 'package.json'))(t) } catch { /* next */ }
    try { return createRequire(path.join(t, 'x.js'))(t) } catch { /* next */ }
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_DIR to its folder.')
}
const pw = loadPlaywright()
const HEADLESS_SHELL = process.env.CHROMIUM_PATH || '/inner_container/opt/playwright/chromium_headless_shell-1232/chrome-headless-shell-linux64/chrome-headless-shell'
const chromiumOptions = () => ({ ...(existsSync(HEADLESS_SHELL) && !process.env.NO_CHROMIUM_PATH ? { executablePath: HEADLESS_SHELL } : {}), args: ['--no-sandbox'] })

// ---- Static server for dist (SPA, correct MIME types, SW scope at /) ----------------------------------------------------------
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.musicxml': 'application/vnd.recordare.musicxml+xml', '.mxl': 'application/vnd.recordare.musicxml', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.png': 'image/png' }
function serve(dir) {
  const root = path.resolve(dir)
  const server = createServer((req, res) => {
    let file = path.join(root, decodeURIComponent((req.url ?? '/').split('?')[0]))
    if (!file.startsWith(root)) { res.statusCode = 403; return res.end() }
    if (file.endsWith('/') || !existsSync(file)) file = file.endsWith('/') || !path.extname(file) ? path.join(root, 'index.html') : file
    if (!existsSync(file)) { res.statusCode = 404; return res.end() }
    res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream')
    res.end(readFileSync(file))
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })))
}

// ---- Engines -----------------------------------------------------------------------------------------------------------------
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
const ENGINES = {
  chromium: { type: () => pw.chromium, launch: chromiumOptions, context: { viewport: { width: 1280, height: 800 } } },
  android: { type: () => pw.chromium, launch: chromiumOptions, context: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, userAgent: ANDROID_UA } },
  firefox: { type: () => pw.firefox, launch: () => ({}), context: { viewport: { width: 1280, height: 800 } } },
  webkit: { type: () => pw.webkit, launch: () => ({}), context: { viewport: { width: 1280, height: 800 } } },
}

/** A four-part, 4/4 score of `bars` measures with long lyric words (wide sol-fa cells), so a system is wider than a phone or a laptop screen. */
function wideScore(bars = 48) {
  const steps = ['C', 'D', 'E', 'G']
  const part = (id, name, octave, sign, line) => {
    let x = ''
    for (let m = 1; m <= bars; m++) {
      x += `<measure number="${m}">${m === 1 ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${sign}</sign><line>${line}</line></clef></attributes>` : ''}`
      for (let b = 0; b < 4; b++) x += `<note><pitch><step>${steps[(m + b) % 4]}</step><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Alleluia Alleluia</text></lyric></note>`
      x += '</measure>'
    }
    return `<part id="${id}">${x}</part>`
  }
  const parts = [['P1', 'Soprano', 5, 'G', 2], ['P2', 'Alto', 4, 'G', 2], ['P3', 'Tenor', 3, 'G', 2], ['P4', 'Bass', 3, 'F', 4]]
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Wide follow test</work-title></work><part-list>${parts.map(([id, n]) => `<score-part id="${id}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>${parts.map((a) => part(...a)).join('')}</score-partwise>`
}

/** Runs in the page: samples the highlighted notes every 150 ms against every sideways scroll container around them and the fixed bars. */
function installFollowSampler() {
  const S = (window.__F = { n: 0, ok: 0, okX: 0, okY: 0, sideways: 0, minSL: Infinity, maxSL: 0, maxOver: 0, maxY: 0, bursts: [], last: new Map(), ids: new Map(), systemTop: 0 })
  addEventListener('scroll', (e) => { // one burst = scroll events of one element closer together than 250 ms
    const now = performance.now(), t = e.target === document ? 'page' : e.target
    if (!S.ids.has(t)) S.ids.set(t, S.ids.size)
    if (now - (S.last.get(t) ?? -1e9) > 250) S.bursts.push([now, S.ids.get(t)])
    S.last.set(t, now)
  }, true)
  const scrollers = (el) => { const o = []; for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) o.push(p); return o }
  const zone = () => { // the part of the window not under a fixed or sticky bar
    let top = 0, bottom = innerHeight
    for (const e of document.querySelectorAll('header, nav, .transport, .float-toolbar')) {
      if (!['fixed', 'sticky'].includes(getComputedStyle(e).position)) continue
      const r = e.getBoundingClientRect()
      if (r.height <= 0) continue
      if (r.top < 5) top = Math.max(top, r.bottom); else if (r.bottom > innerHeight - 5) bottom = Math.min(bottom, r.top)
    }
    return { top, bottom }
  }
  S.timer = setInterval(() => {
    const act = [...document.querySelectorAll('.beat--active, .staff-note--active')]
    if (!act.length) return
    const z = zone()
    let okX = true, okY = true, wide = false
    // With both views on screen only the staff view follows vertically; the sol-fa cells below it are checked sideways only.
    const vertical = act.some((e) => e.classList.contains('staff-note--active')) ? act.filter((e) => e.classList.contains('staff-note--active')) : act
    for (const e of act) {
      const r = e.getBoundingClientRect()
      if (vertical.includes(e) && (r.top < z.top || r.bottom > z.bottom)) okY = false
      // A note wider than 75% of the box cannot fit with its lookahead: its start must be in view, its end may run on.
      const fits = (lo, hi) => r.left >= lo - 1 && (r.right <= hi + 1 || r.width > (hi - lo) * 0.75)
      if (!fits(0, innerWidth)) okX = false
      for (const c of scrollers(e)) {
        wide = true
        const cr = c.getBoundingClientRect()
        if (!fits(Math.max(cr.left, 0), Math.min(cr.right, innerWidth))) okX = false
        S.maxOver = Math.max(S.maxOver, c.scrollWidth - c.clientWidth); S.minSL = Math.min(S.minSL, c.scrollLeft); S.maxSL = Math.max(S.maxSL, c.scrollLeft)
      }
    }
    S.n++; S.okX += okX; S.okY += okY; S.ok += okX && okY; S.sideways += wide; S.maxY = Math.max(S.maxY, scrollY)
  }, 150)
}

class NotTestable extends Error {}
const skip = (why) => { throw new NotTestable(why) }

const HASH = '#library=lift-every-voice-and-sing'
const PLAY = (page) => page.locator('.transport').getByRole('button', { name: /^(Play|Pause)$/ })
const tapOrClick = (loc, touch) => (touch ? loc.tap() : loc.click())

/** Installed before the app: records source starts and the audio contexts. */
function tracker() {
  const T = (window.__T = { starts: [], ctxs: [], workers: [] })
  if (window.Worker) {
    const W = window.Worker
    window.Worker = class extends W { constructor(u, ...r) { super(u, ...r); T.workers.push(String(u)) } }
  }
  const AC = window.AudioContext || window.webkitAudioContext
  if (AC) {
    const Wrapped = class extends AC { constructor(...a) { super(...a); T.ctxs.push(this) } }
    window.AudioContext = Wrapped
  }
  for (const name of ['OscillatorNode', 'AudioBufferSourceNode']) {
    const C = window[name]
    if (!C) continue
    const start = C.prototype.start
    C.prototype.start = function (...a) { T.starts.push({ kind: name, at: this.context.currentTime }); return start.apply(this, a) }
  }
}

async function runEngine(name, base, results) {
  const def = ENGINES[name]
  let browser
  try {
    browser = await def.type().launch(def.launch())
  } catch (error) {
    const reason = String(error.message).split('\n').filter((l) => l.trim() && !/^[╔╚║ ]/.test(l.trim()[0] + '')).slice(0, 2).join(' ').trim() || String(error.message).split('\n')[0]
    results[name] = { launched: false, reason: reason || 'launch failed' }
    return
  }
  const R = (results[name] = { launched: true, version: browser.version(), checks: {}, errors: [] })
  const touch = !!def.context.hasTouch
  const checks = R.checks
  const mk = async () => {
    const context = await browser.newContext({ ...def.context, serviceWorkers: 'allow', acceptDownloads: true })
    await context.addInitScript(tracker)
    return context
  }
  const attach = (page, label) => {
    page.on('pageerror', (e) => R.errors.push(`${label}: pageerror ${e.message}`.slice(0, 200)))
    page.on('console', (m) => { if (m.type() === 'error') R.errors.push(`${label}: console ${m.text()}`.slice(0, 200)) })
  }
  // A hash-only navigation does not reload the page, and an open score makes the app ask before it applies a new link
  // (App.tsx onHashChange). Every check that needs a given link therefore starts from a blank page.
  const ready = async (page, hash = HASH) => {
    await page.goto('about:blank')
    await page.goto(base + hash)
    if (hash.startsWith('#/')) await page.locator('h1').first().waitFor({ state: 'attached', timeout: 15000 })
    else await PLAY(page).waitFor({ timeout: 30000 })
  }
  async function check(id, fn) {
    if (typeof arg('only', null) === 'string' && arg('only') !== id) { checks[id] = { status: 'not testable', detail: 'not selected (--only)' }; return }
    try { checks[id] = { status: 'pass', detail: (await fn()) ?? '' } } catch (e) {
      checks[id] = e instanceof NotTestable ? { status: 'not testable', detail: e.message } : { status: 'fail', detail: String(e.message).split('\n')[0].slice(0, 220) }
    }
  }
  let context = await mk()
  let page = await context.newPage()
  attach(page, 'main')

  await check('pages', async () => {
    const routes = [['#/', /Clef2Do/], ['#/practise', /Practise/], ['#/find', /Find a Score/], ['#/hymns', /Hymns/], ['#/help', /Help/]]
    for (const [hash, title] of routes) {
      await page.goto('about:blank')
      await page.goto(base + hash)
      await page.locator('h1').first().waitFor({ state: 'attached', timeout: 10000 })
      await page.waitForFunction((t) => new RegExp(t).test(document.title), title.source, { timeout: 5000 }).catch(async () => { throw new Error(`${hash}: title "${await page.title()}"`) })
      if (await page.evaluate(() => (document.querySelector('main')?.textContent ?? '').trim().length < 20)) throw new Error(`${hash}: empty page`)
    }
  })

  await check('hymn-views', async () => {
    const seen = []
    for (const mode of ['solfa', 'staff', 'both']) {
      await ready(page)
      await page.evaluate((m) => localStorage.setItem('solfa-studio.view-mode', m), mode)
      await ready(page)
      await page.locator(mode === 'solfa' ? '.measures' : '.staff-systems').first().waitFor({ timeout: 15000 })
      const has = await page.evaluate(() => ({ solfa: !!document.querySelector('.measures'), staff: !!document.querySelector('.staff-systems') }))
      const want = { solfa: mode !== 'staff', staff: mode !== 'solfa' }
      if (has.solfa !== want.solfa || has.staff !== want.staff) throw new Error(`${mode}: solfa=${has.solfa} staff=${has.staff}`)
      seen.push(mode)
    }
    await page.evaluate(() => localStorage.setItem('solfa-studio.view-mode', 'solfa'))
    return seen.join(',')
  })

  await check('import-files', async () => {
    const lib = path.join(repo, 'public/library')
    const musicxml = path.join(lib, 'silent-night-8d818d66.musicxml')
    const mxl = path.join(lib, 'lift-every-voice-and-sing-7606a3f0.mxl')
    const files = [['.musicxml', { name: 'import-test.musicxml', mimeType: 'application/vnd.recordare.musicxml+xml', buffer: readFileSync(musicxml) }], ['.xml', { name: 'import-test.xml', mimeType: 'text/xml', buffer: readFileSync(musicxml) }], ['.mxl', { name: 'import-test.mxl', mimeType: 'application/octet-stream', buffer: readFileSync(mxl) }]]
    const done = []
    for (const [ext, file] of files) {
      await ready(page, '#/practise')
      await page.locator('input[type=file]').first().waitFor({ state: 'attached', timeout: 10000 })
      await page.locator('input[type=file]').first().setInputFiles(file)
      await page.locator('.measures, .staff-systems').first().waitFor({ timeout: 20000 })
      if (await page.locator('.import__error, [role=alert]').count()) throw new Error(`${ext}: error shown: ${(await page.locator('[role=alert]').first().textContent())?.slice(0, 80)}`)
      done.push(ext)
    }
    return done.join(',')
  })

  // Shared playback state for the next checks: the SATB hymn on Synth.
  const play = async (inst = 'default') => {
    await ready(page)
    await page.getByLabel('Instrument').selectOption(inst)
  }
  await check('synth-playback', async () => {
    await play('default')
    await tapOrClick(PLAY(page), touch)
    await page.waitForSelector('[aria-current="true"], .staff-note--active', { timeout: 15000 })
    await page.waitForTimeout(1500)
    const s = await page.evaluate(() => ({ state: window.__T.ctxs[0]?.state, n: window.__T.starts.length, ctx: window.__T.ctxs.length }))
    if (s.state !== 'running') throw new Error(`AudioContext state ${s.state}`)
    if (s.n < 4) throw new Error(`only ${s.n} audio sources started`)
    return `ctx ${s.state}, ${s.n} sources`
  })
  await check('controls', async () => {
    const out = []
    // Pause / Resume / Stop
    await tapOrClick(PLAY(page), touch) // Pause
    await page.locator('.transport').getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 5000 })
    out.push('pause')
    await tapOrClick(PLAY(page), touch) // Resume
    await page.locator('.transport').getByRole('button', { name: 'Pause', exact: true }).waitFor({ timeout: 5000 })
    out.push('resume')
    await tapOrClick(page.locator('.transport').getByRole('button', { name: 'Stop' }), touch)
    await page.waitForFunction(() => !document.querySelector('[aria-current="true"], .staff-note--active'), null, { timeout: 5000 })
    out.push('stop')
    // Tempo
    const tempo = page.getByLabel('Tempo (beats per minute)')
    await tempo.fill('90')
    if (!/90/.test((await page.locator('.transport output').textContent()) ?? '')) throw new Error('tempo output did not change')
    out.push('tempo')
    // Loop
    const loop = page.locator('.playback input[type=checkbox]').first()
    await loop.check()
    if (!(await loop.isChecked())) throw new Error('loop not checked')
    out.push('loop')
    await loop.uncheck()
    // Solo and My part
    const solo = page.getByRole('group', { name: 'Solo' }).getByRole('button').first()
    await solo.click()
    if ((await solo.getAttribute('aria-pressed')) !== 'true') throw new Error('Solo did not press')
    await solo.click()
    const mine = page.getByRole('group', { name: 'My part' }).getByRole('button').first()
    await mine.click()
    if ((await mine.getAttribute('aria-pressed')) !== 'true') throw new Error('My part did not press')
    out.push('solo', 'my-part')
    // SATB part selection (the "Part" select shows all parts or one)
    const options = await page.locator('select').evaluateAll((els) => els.map((e) => [...e.options].map((o) => o.textContent)).filter((o) => o.some((t) => /All parts/.test(t))).flat())
    if (options.length < 5) throw new Error(`part select options: ${options.length}`)
    out.push(`parts(${options.length - 1})`)
    out.push('volume: no control in the app')
    return out.join(' ')
  })
  await check('organ-playback', async () => {
    await play('pipe-organ')
    await tapOrClick(PLAY(page), touch)
    await page.waitForSelector('[aria-current="true"], .staff-note--active', { timeout: 15000 })
    await page.waitForTimeout(1500)
    const s = await page.evaluate(() => ({ state: window.__T.ctxs[0]?.state, n: window.__T.starts.length }))
    if (s.state !== 'running' || s.n < 4) throw new Error(`ctx ${s.state}, ${s.n} sources`)
    await tapOrClick(page.locator('.transport').getByRole('button', { name: 'Stop' }), touch)
    return `ctx ${s.state}, ${s.n} sources`
  })

  await check('highlight-and-follow-scroll', async () => {
    await ready(page)
    await page.evaluate(() => localStorage.setItem('solfa-studio.view-mode', 'staff'))
    await page.reload(); await PLAY(page).waitFor({ timeout: 30000 })
    await page.getByLabel('Instrument').selectOption('default')
    await page.getByLabel('Tempo (beats per minute)').fill('160')
    await page.evaluate(() => {
      const S = (window.__S = { n: 0, vis: 0, maxY: 0, seen: new Set() })
      setInterval(() => {
        const act = [...document.querySelectorAll('.staff-note--active')]
        if (!act.length) return
        S.n += 1; S.maxY = Math.max(S.maxY, scrollY)
        act.forEach((e) => S.seen.add(e.getAttribute('data-part') ?? e.parentElement?.getAttribute('data-part') ?? e.getBoundingClientRect().top | 0))
        if (act.every((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth })) S.vis += 1
      }, 200)
    })
    await tapOrClick(PLAY(page), touch)
    await page.waitForTimeout(14000)
    const S = await page.evaluate(() => ({ n: window.__S.n, vis: window.__S.vis, maxY: window.__S.maxY, distinct: window.__S.seen.size }))
    await tapOrClick(page.locator('.transport').getByRole('button', { name: 'Stop' }), touch)
    if (S.n < 10) throw new Error(`only ${S.n} highlight samples`)
    const ratio = S.vis / S.n
    if (ratio < 0.9) throw new Error(`active notes fully in view in ${(ratio * 100).toFixed(0)}% of ${S.n} samples`)
    return `${(ratio * 100).toFixed(0)}% of ${S.n} samples in view, scrolled to ${S.maxY}px`
  })

  // Sideways and vertical follow together (the owner's report: the highlight moved right but the score did not follow). Plays a wide
  // generated score in each view; where a container scrolls sideways (sol-fa system, staff view) its scrollLeft must have moved and the
  // sounding notes stayed inside its visible box and clear of the fixed bars in 95% of the 150 ms samples.
  await check('horizontal-and-vertical-follow', async () => {
    const out = []
    for (const mode of ['solfa', 'staff', 'both']) {
      try {
        await ready(page, '#/practise')
        await page.evaluate((m) => localStorage.setItem('solfa-studio.view-mode', m), mode)
        await page.reload()
        await page.locator('input[type=file]').first().setInputFiles({ name: 'wide-follow.musicxml', mimeType: 'application/vnd.recordare.musicxml+xml', buffer: Buffer.from(wideScore()) })
        await PLAY(page).waitFor({ timeout: 20000 })
        await page.getByLabel('Instrument').selectOption('default')
        await page.getByLabel('Tempo (beats per minute)').fill('140')
        await page.evaluate(installFollowSampler)
        await tapOrClick(PLAY(page), touch)
        await page.waitForSelector('[aria-current="true"], .staff-note--active', { timeout: 15000 })
        await page.waitForTimeout(14000)
        const R = await page.evaluate(() => { const S = window.__F; return { n: S.n, ok: S.ok, okX: S.okX, okY: S.okY, sideways: S.sideways, minSL: S.minSL, maxSL: S.maxSL, maxOver: S.maxOver, maxY: S.maxY, bursts: S.bursts, page: document.documentElement.scrollWidth - innerWidth, tall: document.documentElement.scrollHeight > innerHeight + 200 } })
        const pct = (v) => Math.round((100 * v) / R.n)
        const moves = R.bursts.filter(([t], i) => i === 0 || t - R.bursts[i - 1][0] > 200) // scrolls of the page and a container that start together are one movement
        const perTarget = Math.max(0, ...[...new Set(R.bursts.map((b) => b[1]))].map((id) => R.bursts.filter((b) => b[1] === id).length)) // the busiest single scroll container (or the page)
        const detail = `${R.sideways ? `sideways: scrollLeft ${Math.round(R.minSL)}..${Math.round(R.maxSL)}, ` : 'no sideways container, '}in view ${pct(R.ok)}% (x ${pct(R.okX)}%, y ${pct(R.okY)}%) of ${R.n} samples, page to ${Math.round(R.maxY)}px, ${moves.length} scroll movements, at most ${perTarget} in one container`
        if (R.n < 40) throw new Error(`only ${R.n} highlight samples`)
        if (R.page > 1) throw new Error(`the page scrolls sideways by ${R.page}px`)
        if (R.maxOver >= 100 && R.maxSL - Math.max(R.minSL, 0) < 20) throw new Error(`the sideways container did not scroll: ${detail}`)
        if (mode === 'solfa' && R.maxOver < 100) throw new Error(`the generated score is not wide enough to scroll sideways here: ${detail}`)
        // Sideways: 95% (the follow added for the sideways axis). Vertical: 90%, as in highlight-and-follow-scroll (PR #28 measured 95-99%; a 93-sample run can land on 94.6%).
        if (R.okX / R.n < 0.95 || R.okY / R.n < 0.9) throw new Error(`active notes in view in only x ${pct(R.okX)}% / y ${pct(R.okY)}% of samples: ${detail}`)
        if (perTarget > 14 / 0.7 + 2) throw new Error(`too many scroll movements (jitter): ${detail}`)
        // A scroll by the singer pauses following on both axes (nothing moves for a few seconds), and following resumes after the pause.
        // The pause is part of the check in every mode, so a page too short to scroll is a failure (the pause was not exercised), never a pass.
        if (!R.tall) throw new Error(`the generated score is not tall enough to scroll the page, so the pause after a scroll by hand was not exercised: ${detail}`)
        const pos = () => page.evaluate(() => [scrollY, ...[...document.querySelectorAll('.system, .measure__scroll, .staff-view')].map((e) => e.scrollLeft)].join())
        await page.mouse.move(200, 400)
        await page.mouse.wheel(0, 150)
        await page.waitForTimeout(600)
        const held = await pos()
        await page.waitForTimeout(2600)
        if ((await pos()) !== held) throw new Error('the follow scrolled during the pause after a scroll by hand')
        await page.waitForTimeout(1500)
        await page.evaluate(() => { const S = window.__F; S.n = S.ok = S.okX = S.okY = 0 })
        await page.waitForTimeout(3500)
        const after = await page.evaluate(() => ({ n: window.__F.n, ok: window.__F.ok }))
        const pause = `held ${held.split(',')[0]}px, ${after.ok}/${after.n} samples in view after the pause`
        if (after.n > 5 && after.ok / after.n < 0.8) throw new Error(`following did not resume after the pause: ${pause}`)
        await tapOrClick(page.locator('.transport').getByRole('button', { name: 'Stop' }), touch)
        await page.evaluate(() => clearInterval(window.__F.timer))
        out.push(`${mode}: ${detail}; pause: ${pause}`)
      } catch (e) { throw new Error(`${mode}: ${String(e.message).split('\n')[0]}`) }
    }
    return out.join(' | ')
  })

  await check('acapella', async () => {
    if (!flag('acapella') && !process.env.ACAPELLA) skip('skipped: pass --acapella (downloads an 8 MB bank)')
    const need = await page.evaluate(() => ({ worker: typeof Worker, caches: typeof caches, offline: typeof OfflineAudioContext }))
    if (need.worker !== 'function' || need.caches !== 'object' || need.offline !== 'function') throw new Error(`APIs missing: ${JSON.stringify(need)}`)
    await play('default')
    await page.getByLabel('Instrument').selectOption('recorded-choir-baseline')
    await page.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 120000 })
    await tapOrClick(PLAY(page), touch)
    await page.waitForSelector('[aria-current="true"], .staff-note--active', { timeout: 60000 })
    await page.waitForTimeout(3000)
    const s = await page.evaluate(async () => ({ buffers: window.__T.starts.filter((x) => x.kind === 'AudioBufferSourceNode').length, workers: window.__T.workers.length, cache: (await caches.keys()).length, alert: document.querySelector('.playback__error')?.textContent ?? null }))
    await tapOrClick(page.locator('.transport').getByRole('button', { name: 'Stop' }), touch)
    if (s.alert) throw new Error(s.alert.slice(0, 100))
    if (s.buffers < 4) throw new Error(`only ${s.buffers} recorded sources`)
    return `ready, ${s.buffers} recorded sources, ${s.workers} worker(s), ${s.cache} cache(s)`
  })

  await check('practice-links', async () => {
    await ready(page, '#library=lift-every-voice-and-sing&shift=2&part=Alto')
    const shift = await page.locator('select').evaluateAll((els) => els.map((e) => e.options[e.selectedIndex]?.textContent).find((t) => /major|minor/.test(t ?? '')))
    if (!/^\+?2/.test(shift ?? '')) throw new Error(`key select shows "${shift}"`)
    await ready(page, '#sample=alleluia')
    const copied = await page.getByRole('button', { name: 'Copy link' }).count()
    if (!copied) throw new Error('no Copy link button on a sample')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
    await page.getByRole('button', { name: 'Copy link' }).click()
    await page.locator('.share-controls__message').filter({ hasText: /\S/ }).waitFor({ timeout: 5000 })
    return `shift ${shift}; copy-link message: ${(await page.locator('.share-controls__message').textContent()).slice(0, 50)}`
  })

  await check('saved-scores-persistence', async () => {
    if (!(await page.evaluate(() => 'indexedDB' in window))) skip('no indexedDB')
    await ready(page, '#/practise')
    await page.locator('input[type=file]').first().setInputFiles({ name: 'saved-test.musicxml', mimeType: 'application/vnd.recordare.musicxml+xml', buffer: readFileSync(path.join(repo, 'public/library/silent-night-8d818d66.musicxml')) })
    await page.locator('.measures, .staff-systems').first().waitFor({ timeout: 20000 })
    await page.getByText('Saved on this device').first().waitFor({ timeout: 10000 })
    await page.reload()
    await page.getByRole('button', { name: /Open saved score saved-test/ }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: /Open saved score saved-test/ }).click()
    await page.locator('.measures, .staff-systems').first().waitFor({ timeout: 20000 })
    return 'saved, survived reload, reopened'
  })

  await check('service-worker-offline', async () => {
    if (!(await page.evaluate(() => 'serviceWorker' in navigator))) skip('no service worker support')
    if (!base.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) skip('service workers need https or localhost')
    await page.goto(base + '#/practise')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 })
    await page.waitForFunction(async () => (await caches.keys()).length > 0, null, { timeout: 15000 })
    await page.waitForTimeout(3000)
    await context.setOffline(true)
    try {
      await page.goto(base + HASH)
      await PLAY(page).waitFor({ timeout: 15000 })
    } finally { await context.setOffline(false) }
    return 'registered, controlled, reloaded offline'
  })

  // Layout at three sizes. Each page is checked for horizontal overflow, text size and control size.
  for (const [w, h] of [[360, 740], [412, 915], [1280, 800]]) {
    await check(`layout-${w}x${h}`, async () => {
      const lc = await browser.newContext({ ...def.context, viewport: { width: w, height: h } })
      const p = await lc.newPage()
      attach(p, `layout ${w}`)
      const problems = []
      const small = new Set()
      try {
        for (const hash of ['#/', '#/practise', '#/find', '#/hymns', '#/help', HASH]) {
          await p.goto(base + hash)
          await p.waitForTimeout(500)
          const r = await p.evaluate(() => {
            const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
            const tiny = [...document.querySelectorAll('main *, nav *, footer *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && vis(e) && parseFloat(getComputedStyle(e).fontSize) < 12).length
            const hit = [...document.querySelectorAll('button, a[href], select, input:not([type=hidden])')].filter(vis).filter((e) => { const b = (e.closest('label') ?? e).getBoundingClientRect(); return !e.closest('.sr-only, .skip-link') && (b.height < 44 || b.width < 44) && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline') }).map((e) => (e.getAttribute('aria-label') || e.textContent || `${e.tagName.toLowerCase()}[${e.type}] ${e.id || e.className}`).trim().slice(0, 40))
            return { overflow: document.documentElement.scrollWidth - innerWidth, tiny, hit }
          })
          if (r.overflow > 1) problems.push(`${hash}: horizontal overflow ${r.overflow}px`)
          if (r.tiny) problems.push(`${hash}: ${r.tiny} text elements under 12px`)
          r.hit.forEach((t) => small.add(t))
        }
      } finally { await lc.close() }
      if (problems.length) throw new Error(problems.join('; '))
      return small.size ? `ok; ${small.size} control(s) under 44px: ${[...small].slice(0, 5).join(' | ')}` : 'ok'
    })
  }

  await context.close()
  await browser.close()
}

// ---- Main --------------------------------------------------------------------------------------------------------------------
const names = String(arg('engines', 'chromium,android,firefox,webkit')).split(',').filter((n) => ENGINES[n])
let server = null
let base = arg('base', null)
if (!base) { server = await serve(arg('serve', path.join(repo, 'dist'))); base = server.url }
if (!base.endsWith('/')) base += '/'
const results = {}
for (const n of names) await runEngine(n, base, results)
server?.close()

const ids = [...new Set(Object.values(results).flatMap((r) => Object.keys(r.checks ?? {})))]
const mark = { pass: 'PASS', fail: 'FAIL', 'not testable': 'N/T' }
console.log(`Base ${base}\n`)
for (const [n, r] of Object.entries(results)) console.log(r.launched ? `${n}: ${r.version}` : `${n}: NOT RUN (${r.reason})`)
console.log()
console.log(['check'.padEnd(28), ...Object.entries(results).filter(([, r]) => r.launched).map(([n]) => n.padEnd(10))].join(''))
for (const id of ids) console.log([id.padEnd(28), ...Object.values(results).filter((r) => r.launched).map((r) => (mark[r.checks[id]?.status] ?? '-').padEnd(10))].join(''))
console.log()
for (const [n, r] of Object.entries(results)) {
  if (!r.launched) continue
  for (const id of ids) { const c = r.checks[id]; if (c && (c.status !== 'pass' || flag('detail'))) console.log(`${n} ${id}: ${c.status}: ${c.detail}`) }
  if (r.errors.length) console.log(`${n} console/page errors (${r.errors.length}): ${[...new Set(r.errors)].slice(0, 5).join(' || ')}`)
}
if (arg('out', null)) writeFileSync(arg('out'), JSON.stringify(results, null, 2))
const failed = Object.values(results).some((r) => r.launched && (Object.values(r.checks).some((c) => c.status === 'fail') || r.errors.length))
process.exit(failed ? 1 : 0)
