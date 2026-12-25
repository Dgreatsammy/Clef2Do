// Reproduces the "Preparing the choir: 75%" stall: Play, then Pause/Stop and Play again while the first preparation is still waiting.
import { launch, startPreview, throttleWorkers, tracker } from './lib.mjs';
const [root, rate = '6', instrument = 'recorded-choir-baseline'] = process.argv.slice(2);
const port = 5300 + Math.floor(Math.random() * 30);
const server = await startPreview(root, port);
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.addInitScript(tracker);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
await page.goto(`http://localhost:${port}/#library=lift-every-voice-and-sing`);
await page.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
await page.getByLabel('Instrument').selectOption(instrument);
await page.waitForTimeout(6000);
const status = async () => (await page.locator('.playback__credit[role=status], .playback__error').allTextContents()).map((t) => t.replace(/\s+/g, ' ').slice(0, 60)).join(' / ');
const sounds = () => page.evaluate(() => window.__T.starts.length);
if (process.env.WORKER_RATE) console.log('worker throttle', await throttleWorkers(Number(process.env.WORKER_RATE)));
console.log('before play:', await status());
await page.getByRole('button', { name: 'Play' }).first().click();
await page.waitForTimeout(Number(process.env.DELAY ?? 150));
console.log('after first play+DELAY:', await status());
// Change the tempo while the first preparation is still waiting: the plan is replaced, the first wait is abandoned.
await page.getByLabel('Tempo (beats per minute)').fill('90');
await page.waitForTimeout(100);
const t0 = Date.now();
for (let i = 0; i < 12; i++) { await page.waitForTimeout(1000); console.log(`+${Date.now() - t0}ms sounds=${await sounds()} status=${await status()}`); }
await browser.close(); await server.close();
