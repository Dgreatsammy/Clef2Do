// Quick check in headless Chromium (Vite dev server): choose Recorded Choir, press Play on Lift Every Voice and Sing, list what sounds.
import { launch, startVite } from '../pw.mjs';
const server = await startVite(5231);
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text()); });
await page.addInitScript(() => {
  const T = { starts: [], t0: performance.now() };
  window.__T = T;
  for (const C of [OscillatorNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (when) {
      T.starts.push({ kind: this instanceof OscillatorNode ? 'osc:' + this.type : 'buffer@' + this.buffer?.sampleRate, when, now: this.context.currentTime, wall: performance.now() });
      return start.apply(this, arguments);
    };
  }
});
await page.goto('http://localhost:5231/#library=lift-every-voice-and-sing');
await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 30000 });
await page.getByLabel('Instrument').selectOption('recorded-choir-baseline');
for (let i = 0; i < 40; i++) {
  const txt = await page.locator('.playback__credit').allTextContents();
  if (txt.some((t) => t.includes('is ready'))) break;
  await page.waitForTimeout(250);
}
console.log('status:', (await page.locator('.playback__credit, .playback__error').allTextContents()).map((t) => t.slice(0, 90)));
const t0 = Date.now();
await page.getByRole('button', { name: 'Play' }).first().click();
await page.waitForFunction(() => document.querySelector('[aria-current="true"]') !== null, null, { timeout: 60000 }).catch(() => console.log('no highlight'));
console.log('time to first highlight ms', Date.now() - t0);
await page.waitForTimeout(6000);
const info = await page.evaluate(() => { const c = {}; for (const s of window.__T.starts) c[s.kind] = (c[s.kind] ?? 0) + 1; return c; });
console.log('sources started in ~6 s:', info);
await page.getByRole('button', { name: 'Stop' }).first().click();
console.log('errors', errors);
await browser.close(); await server.close();
