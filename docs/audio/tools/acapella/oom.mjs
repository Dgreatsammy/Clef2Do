// A failed allocation in the real page: after N AudioBuffers have been made, createBuffer throws a RangeError (what a browser out of memory throws).
// Expected: playback stops, the page shows the out-of-memory message and Try again, no other instrument sounds, and Try again then Play works.
//   node oom.mjs ROOT [N=40]
import { launch, startPreview } from './lib.mjs';
const [root, n = '40'] = process.argv.slice(2);
const server = await startPreview(root, 5900 + Math.floor(Math.random() * 50));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
let failAfter = Number(n);
await ctx.addInitScript((limit) => {
  const T = { oscillators: 0, buffers: 0, calls: 0, limit };
  window.__O = T;
  const create = BaseAudioContext.prototype.createBuffer;
  BaseAudioContext.prototype.createBuffer = function (...a) { T.calls += 1; if (T.calls > T.limit) throw new RangeError('Array buffer allocation failed'); return create.apply(this, a); };
  const osc = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function () { T.oscillators += 1; return osc.apply(this, arguments); };
}, failAfter);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://localhost:${server.config.preview.port}/#library=lift-every-voice-and-sing`);
const play = () => page.getByRole('button', { name: 'Play' }).and(page.locator(':not([aria-disabled="true"])')).first();
await play().waitFor({ timeout: 30000 });
await page.getByLabel('Instrument').selectOption('recorded-choir-baseline');
await page.waitForFunction(() => document.querySelector('.playback__live')?.textContent.includes('ACAPELLA is ready'), null, { timeout: 60000 });
await play().click();
await page.waitForFunction(() => /ran out of memory/.test(document.body.textContent), null, { timeout: 60000 });
await page.waitForTimeout(1500);
const state = await page.evaluate(() => ({ alert: document.querySelector('[role=alert]')?.textContent, primary: document.querySelector('.transport .pb-button--primary')?.textContent, instrument: document.querySelector('select')?.value, oscillators: window.__O.oscillators, tryAgain: [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Try again').length }));
console.log(JSON.stringify({ afterFailure: state, pageErrors: errors }));
// Try again, with memory available: the choir loads again and plays.
await page.evaluate(() => { window.__O.limit = Infinity; });
await page.getByRole('button', { name: 'Try again' }).first().click();
await page.waitForFunction(() => document.querySelector('.playback__live')?.textContent.includes('ACAPELLA is ready'), null, { timeout: 60000 });
await play().click();
await page.waitForFunction(() => document.querySelector('.transport .pb-button--primary')?.textContent.includes('Pause'), null, { timeout: 60000 });
await page.waitForTimeout(3000);
console.log(JSON.stringify({ afterTryAgain: await page.evaluate(() => ({ primary: document.querySelector('.transport .pb-button--primary')?.textContent, alert: document.querySelector('[role=alert]')?.textContent ?? null, oscillators: window.__O.oscillators })), pageErrors: errors }));
await browser.close(); await server.close();
