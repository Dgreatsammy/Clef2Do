// Samples status text, sound starts and the highlighted cell every 500 ms after Play. node trace.mjs ROOT SCORE [rate] [instrument] [seconds]
import { launch, startPreview, tracker } from './lib.mjs';
const [root, score, rate = '1', instrument = 'recorded-choir-baseline', secs = '16'] = process.argv.slice(2);
const server = await startPreview(root, 5420 + Math.floor(Math.random() * 30));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() !== 'log') console.log('  console', m.type(), m.text().slice(0, 120)); });
await p.addInitScript(tracker);
await (await ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
await p.goto(`http://localhost:${server.config.preview.port}/#library=${score}`);
await p.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
await p.getByLabel('Instrument').selectOption(instrument);
await p.waitForTimeout(3000);
const t0 = Date.now();
await p.getByRole('button', { name: 'Play' }).first().click();
for (let i = 0; i < Number(secs) * 2; i++) {
  const t = (await p.locator('.playback__credit[role=status], .playback__error').allTextContents()).map((x) => x.replace(/\s+/g, ' ').slice(0, 40)).join(' / ');
  const info = await p.evaluate(() => ({ n: window.__T.starts.length, t: window.__T.ctxs[0]?.currentTime.toFixed(2), hl: [...document.querySelectorAll('[aria-current="true"]')].length, btn: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((x) => /^(Play|Pause|Stop)/.test(x)).join('/') }));
  console.log(`${Date.now() - t0}ms n=${info.n} ctx=${info.t} hl=${info.hl} ${info.btn} | ${t}`);
  await p.waitForTimeout(500);
}
await browser.close(); await server.close();
