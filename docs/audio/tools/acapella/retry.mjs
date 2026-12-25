// Blocked and interrupted ACAPELLA loading, then Try again. node retry.mjs ROOT
import { readFileSync } from 'node:fs';
import { launch, startPreview, tracker } from './lib.mjs';
const [root] = process.argv.slice(2);
const server = await startPreview(root, 5560 + Math.floor(Math.random() * 20));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
await p.addInitScript(tracker);
const bin = readFileSync(`${root}/public/audio/recorded-choir/recorded-choir-baseline.bin`);
const out = {};
const status = async () => (await p.locator('.playback__credit[role=status], .playback__error').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 110));
const sources = () => p.evaluate(() => window.__T.starts.length);
await p.goto(`http://localhost:${server.config.preview.port}/#library=lift-every-voice-and-sing`);
await p.getByRole('button', { name: 'Play' }).first().waitFor();
// 1. blocked
await p.route('**/recorded-choir-baseline.bin', (r) => r.abort());
await p.getByLabel('Instrument').selectOption('recorded-choir-baseline');
await p.waitForSelector('.playback__error');
out.blocked = { shown: await status(), selection: await p.getByLabel('Instrument').inputValue() };
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(1500);
out.blocked.soundsAfterPlay = await sources();
// 2. interrupted: half of the file arrives
await p.unroute('**/recorded-choir-baseline.bin');
await p.route('**/recorded-choir-baseline.bin', (r) => r.fulfill({ status: 200, body: bin.subarray(0, bin.length >> 1), headers: { 'content-type': 'application/octet-stream' } }));
await p.getByRole('button', { name: 'Try again' }).click();
await p.waitForFunction(() => !!document.querySelector('.playback__error') && document.querySelector('.playback__error').textContent.includes('incomplete') || false, null, { timeout: 20000 }).catch(() => {});
out.interrupted = { shown: await status(), soundsAfterPlay: await sources() };
// 3. the network is back: Try again works, and Play sounds
await p.unroute('**/recorded-choir-baseline.bin');
await p.getByRole('button', { name: 'Try again' }).click();
await p.waitForFunction(() => [...document.querySelectorAll('.playback__credit')].some((e) => e.textContent.includes('ACAPELLA is ready')), null, { timeout: 30000 });
out.retried = { shown: await status() };
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(2500);
out.retried.kinds = await p.evaluate(() => { const c = {}; for (const s of window.__T.starts) c[s.kind] = (c[s.kind] ?? 0) + 1; return c; });
out.retried.shownAfterPlay = await status();
console.log(JSON.stringify(out.retried, null, 1));
await browser.close(); await server.close();
