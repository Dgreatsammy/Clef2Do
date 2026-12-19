// Production-build UI spot check: highlighting follows the audio clock with each instrument, Stop clears it,
// and desktop (1280x800) and phone (360x740) layouts show the instrument control without horizontal overflow.
//   pnpm run build && node docs/audio/tools/final-ui.mjs [outDir]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, repoRoot } from './pw.mjs';

const { preview } = await import(createRequire(path.join(repoRoot, 'package.json')).resolve('vite'));
const server = await preview({ root: repoRoot, preview: { port: 5198, strictPort: true }, logLevel: 'error' });
const outDir = process.argv[2];
if (outDir) mkdirSync(outDir, { recursive: true });
const browser = await launch();
const report = {};
for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 360, height: 740 }]]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:5198/#library=lift-every-voice-and-sing');
  const play = page.getByRole('button', { name: 'Play' }).first();
  await play.waitFor({ timeout: 20000 });
  const select = page.getByLabel('Instrument');
  const row = { options: await select.locator('option').allTextContents(), highlight: {} };
  const cells = () => page.evaluate(() => [...document.querySelectorAll('[aria-current="true"]')].map((e) => e.textContent?.trim().slice(0, 12)).join('|'));
  for (const id of ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2']) {
    await select.selectOption(id);
    await page.getByRole('button', { name: 'Play' }).first().click();
    const seen = new Set();
    for (let i = 0; i < 24; i++) { await page.waitForTimeout(150); seen.add(await cells()); }
    await page.getByRole('button', { name: 'Stop' }).first().click();
    await page.waitForTimeout(300);
    row.highlight[id] = { distinctHighlightedCells: seen.size, clearedAfterStop: (await cells()) === '' };
  }
  row.horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  row.pageErrors = errors;
  if (outDir) {
    await select.scrollIntoViewIfNeeded();
    writeFileSync(path.join(outDir, `ui-${name}.png`), await page.screenshot());
  }
  report[name] = row;
  await context.close();
}
console.log(JSON.stringify(report, null, 2));
await browser.close();
server.httpServer.close();
