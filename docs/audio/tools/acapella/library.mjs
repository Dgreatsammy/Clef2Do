// Time from Play to first sound (and the last status text) for every library score with ACAPELLA. node library.mjs ROOT [rate] [instrument]
import { launch, startPreview, tracker } from './lib.mjs';
import { readFileSync } from 'node:fs';
const [root, rate = '6', instrument = 'recorded-choir-baseline'] = process.argv.slice(2);
const port = 5380 + Math.floor(Math.random() * 30);
const server = await startPreview(root, port);
const cat = JSON.parse(readFileSync(`${root}/public/library/catalogue.json`, 'utf8'));
const items = cat.entries.map((s) => s.id ?? s.slug);
const browser = await launch();
for (const id of items) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(tracker);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
  await p.goto(`http://localhost:${port}/#library=${id}`);
  await p.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
  await p.getByLabel('Instrument').selectOption(instrument);
  const t0 = Date.now();
  await p.getByRole('button', { name: 'Play' }).first().click();
  let first = null; let last = '';
  for (let i = 0; i < 300; i++) { if (await p.evaluate(() => window.__T.starts.length) > 0) { first = Date.now() - t0; break; } last = (await p.locator('.playback__credit[role=status], .playback__error').allTextContents()).join(' ').replace(/\s+/g, ' ').slice(0, 60); await p.waitForTimeout(100); }
  console.log(id.padEnd(34), 'first sound ms', first, first === null ? 'STALL: ' + last : '', errors.join(';').slice(0, 80));
  await ctx.close();
}
await browser.close(); await server.close();
