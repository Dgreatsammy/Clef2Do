// Production-build check of Choir Samples in the real app (vite preview of dist/):
//  - every instrument: highlighting follows playback, Stop clears it, and only that instrument's sources sound;
//  - switching while playing between every pair: the old instrument stops starting notes, nothing else plays along;
//  - Choir Samples shows the attribution and no vowel control; no horizontal overflow at 360 px;
//  - offline: after Choir Samples was chosen once, the app reloads offline (service worker) and still plays it.
//   pnpm run build && node docs/audio/tools/samples-ui.mjs [out.json]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, repoRoot } from './pw.mjs';

const { preview } = await import(createRequire(path.join(repoRoot, 'package.json')).resolve('vite'));
const server = await preview({ root: repoRoot, preview: { port: 5198, strictPort: true }, logLevel: 'error' });
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const IDS = ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2', 'choir-samples'];

// Records every source node start: kind and start time on the audio clock, per AudioContext.
const tracker = () => {
  const T = { starts: [], bytes: 0 };
  window.__T = T;
  const kind = (n) => (n instanceof OscillatorNode ? (n.type === 'sine' && n.frequency.value < 20 ? 'lfo' : `osc:${n.type}`) : 'buffer');
  for (const C of [OscillatorNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (when) {
      T.starts.push({ kind: kind(this), when: when ?? this.context.currentTime, at: this.context.currentTime });
      return start.apply(this, arguments);
    };
  }
};
/** Which instrument a started source belongs to. */
const owner = { 'osc:triangle': 'default', 'osc:sine': 'pipe-organ', 'osc:sawtooth': 'choir-voice(-2)', buffer: 'choir-samples', lfo: 'choir vibrato (silent)' };

const report = { perInstrument: {}, switching: [], layout: {}, offline: {} };
for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 360, height: 740 }]]) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(tracker);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:5198/#library=lift-every-voice-and-sing');
  await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 20000 });
  const select = page.getByLabel('Instrument');
  const cells = () => page.evaluate(() => [...document.querySelectorAll('[aria-current="true"]')].map((e) => e.textContent?.trim().slice(0, 12)).join('|'));
  const clock = () => page.evaluate(() => performance.now());
  // Stamp wall-clock time on every start so a window of time can be inspected.
  await page.evaluate(() => {
    const T = window.__T;
    const push = T.starts.push.bind(T.starts);
    T.starts.push = (s) => push({ ...s, wall: performance.now() });
  });
  const startedBetween = (w0, w1) => page.evaluate(([a, b]) => {
    const c = {};
    for (const s of window.__T.starts) if (s.wall >= a && s.wall < b && s.kind !== 'lfo') c[s.kind] = (c[s.kind] ?? 0) + 1;
    return c;
  }, [w0, w1]);

  if (name === 'desktop') {
    for (const id of IDS) {
      await select.selectOption(id);
      await page.waitForTimeout(id === 'choir-samples' ? 1200 : 300);
      const w0 = await clock();
      await page.getByRole('button', { name: 'Play' }).first().click();
      const seen = new Set();
      for (let i = 0; i < 24; i++) { await page.waitForTimeout(150); seen.add(await cells()); }
      const w1 = await clock();
      await page.getByRole('button', { name: 'Stop' }).first().click();
      await page.waitForTimeout(400);
      const after = await startedBetween(w1 + 100, await clock());
      report.perInstrument[id] = {
        sourcesStarted: Object.fromEntries(Object.entries(await startedBetween(w0, w1)).map(([k, v]) => [`${k} (${owner[k]})`, v])),
        distinctHighlightedCells: seen.size,
        clearedAfterStop: (await cells()) === '',
        sourcesStartedAfterStop: after,
      };
    }
    // Switching while playing: after 1.2 s of settling, only the new instrument starts sources.
    for (const [from, to] of [['pipe-organ', 'choir-samples'], ['choir-samples', 'pipe-organ'], ['default', 'choir-samples'], ['choir-samples', 'default'], ['choir-voice-2', 'choir-samples'], ['choir-samples', 'choir-voice']]) {
      await select.selectOption(from);
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Play' }).first().click();
      await page.waitForTimeout(1200);
      await select.selectOption(to);
      await page.waitForTimeout(1200);
      const w0 = await clock();
      await page.waitForTimeout(2000);
      const started = await startedBetween(w0, await clock());
      await page.getByRole('button', { name: 'Stop' }).first().click();
      await page.waitForTimeout(300);
      report.switching.push({ from, to, startedFrom1_2sAfterSwitch: started });
    }
  }
  await select.selectOption('choir-samples');
  await page.waitForTimeout(800);
  report.layout[name] = {
    options: await select.locator('option').allTextContents(),
    creditShown: (await page.locator('.playback__credit').count()) === 1,
    creditText: (await page.locator('.playback__credit').textContent())?.slice(0, 80),
    vowelControlShown: (await page.getByLabel('Choir vowel').count()) > 0,
    selectWidthPx: await select.evaluate((e) => Math.round(e.getBoundingClientRect().width)),
    horizontalOverflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    pageErrors: errors,
  };
  if (name === 'phone') {
    writeFileSync(path.join(repoRoot, 'docs/audio/data/ui-choir-samples-phone.png'), await page.screenshot({ fullPage: false }));
    // Offline: the service worker controls the page after a reload; the samples are in their own cache.
    await page.reload();
    await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    report.offline.caches = await page.evaluate(async () => {
      const keys = await caches.keys();
      const out = {};
      for (const k of keys) out[k] = (await (await caches.open(k)).keys()).filter((r) => /choir-samples|library\/lift/.test(r.url)).map((r) => new URL(r.url).pathname);
      return out;
    });
    report.offline.controlled = await page.evaluate(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 20000 });
    const sel = page.getByLabel('Instrument');
    report.offline.selectedAfterOfflineReload = await sel.inputValue();
    const w0 = await page.evaluate(() => performance.now());
    await page.evaluate(() => {
      const T = window.__T;
      const push = T.starts.push.bind(T.starts);
      T.starts.push = (s) => push({ ...s, wall: performance.now() });
    });
    await page.getByRole('button', { name: 'Play' }).first().click();
    await page.waitForTimeout(2500);
    report.offline.startedWhileOffline = await page.evaluate((a) => {
      const c = {};
      for (const s of window.__T.starts) if (s.wall >= a && s.kind !== 'lfo') c[s.kind] = (c[s.kind] ?? 0) + 1;
      return c;
    }, w0);
    report.offline.loadFailureNotice = (await page.locator('.playback__error').count()) > 0;
    await page.getByRole('button', { name: 'Stop' }).first().click();
    await context.setOffline(false);
  }
  await context.close();
}
const out = process.argv[2] ?? path.join(repoRoot, 'docs/audio/data/ui-choir-samples.json');
writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.httpServer.close();
