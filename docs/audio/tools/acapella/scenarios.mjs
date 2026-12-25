// Interaction scenarios around ACAPELLA preparation; prints the status text over time and whether sound started.
//   node scenarios.mjs ROOT [rate] [only]
import { launch, startPreview, throttleWorkers, tracker } from './lib.mjs';
const [root, rate = '6', only] = process.argv.slice(2);
const port = 5340 + Math.floor(Math.random() * 30);
const server = await startPreview(root, port);
const browser = await launch();
const R = 'recorded-choir-baseline';
const scenarios = {
  playWhileDownloading: async (p) => { await p.getByLabel('Instrument').selectOption(R); await p.getByRole('button', { name: 'Play' }).first().click(); },
  switchWhilePlaying: async (p) => { await p.getByRole('button', { name: 'Play' }).first().click(); await p.waitForTimeout(1500); await p.getByLabel('Instrument').selectOption(R); },
  doublePlay: async (p) => { await p.getByLabel('Instrument').selectOption(R); await p.waitForTimeout(3000); const b = p.getByRole('button', { name: 'Play' }).first(); await b.click(); await p.waitForTimeout(80); await p.getByRole('button', { name: /Pause|Stop/ }).first().click().catch(() => 0); await p.getByRole('button', { name: 'Play' }).first().click(); },
  seekDuringPrep: async (p) => { await p.getByLabel('Instrument').selectOption(R); await p.waitForTimeout(3000); await p.getByRole('button', { name: 'Play' }).first().click(); await p.waitForTimeout(120); await p.locator('[data-measure-index], .measure, [role=button][aria-label*=easure]').nth(6).click({ timeout: 2000 }).catch(() => console.log('  (no seek target)')); },
};
for (const [name, fn] of Object.entries(scenarios)) {
  if (only && only !== name) continue;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  await p.addInitScript(tracker);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
  await p.goto(`http://localhost:${port}/#library=lift-every-voice-and-sing`);
  await p.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
  await fn(p);
  const log = [];
  for (let i = 0; i < 24; i++) {
    await p.waitForTimeout(500);
    const t = (await p.locator('.playback__credit[role=status], .playback__error').allTextContents()).map((x) => x.replace(/\s+/g, ' ').slice(0, 40)).join(' / ');
    const n = await p.evaluate(() => window.__T.starts.length);
    log.push(`${(i + 1) * 0.5}s n=${n} ${t}`);
  }
  console.log(name, rate + 'x'); console.log(log.filter((_, i) => i % 3 === 2).map((l) => '  ' + l).join('\n'));
  await ctx.close();
}
await browser.close(); await server.close();
