// Smoke of existing features on the production build, plus follow-scroll behaviour: pages, import, manual scroll pause, tap-to-seek.
import { readFileSync } from 'node:fs';
import { launch, startPreview, tracker } from './lib.mjs';
const [root] = process.argv.slice(2);
const server = await startPreview(root, 5600 + Math.floor(Math.random() * 20));
const base = `http://localhost:${server.config.preview.port}/`;
const browser = await launch();
const out = {};
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/ERR_BLOCKED|favicon/.test(m.text())) errors.push(m.text().slice(0, 100)); });
await p.addInitScript(tracker);
// pages
out.pages = {};
for (const [name, hash] of [['home', '#/'], ['practise', '#/practise'], ['find', '#/find'], ['hymns', '#/hymns'], ['help', '#/help']]) {
  await p.goto(base + hash); await p.waitForTimeout(700);
  out.pages[name] = { title: await p.title(), h1: await p.locator('h1').first().textContent().catch(() => null), links: await p.locator('a').count() };
}
// selector contents
await p.goto(base + '#library=lift-every-voice-and-sing');
await p.getByRole('button', { name: 'Play' }).first().waitFor();
out.selector = await p.getByLabel('Instrument').evaluate((s) => ({ options: [...s.options].map((o) => `${o.value}:${o.textContent}`), value: s.value }));
// stored hidden instrument -> Synth
await p.evaluate(() => localStorage.setItem('solfa-studio.instrument', 'choir-voice'));
await p.reload(); await p.getByRole('button', { name: 'Play' }).first().waitFor();
out.hiddenStored = await p.getByLabel('Instrument').inputValue();
// import of a MusicXML file
await p.locator('input[type=file]').first().setInputFiles({ name: 'probe.musicxml', mimeType: 'application/xml', buffer: readFileSync(new URL("../../data/recorded-baseline/low-alto-probe.musicxml", import.meta.url)) });
await p.waitForFunction(() => document.body.textContent.includes('Low-alto'), null, { timeout: 20000 }).catch(() => {});
out.import = { ok: await p.evaluate(() => document.body.textContent.includes('Low-alto')) };
// follow: staff view, manual scroll pause and seek
await p.goto(base + '#library=lift-every-voice-and-sing');
await p.evaluate(() => localStorage.setItem('solfa-studio.view-mode', 'staff'));
await p.reload(); await p.getByRole('button', { name: 'Play' }).first().waitFor();
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(3000);
const y0 = await p.evaluate(() => scrollY);
await p.mouse.move(640, 400); await p.mouse.wheel(0, -900);
await p.waitForTimeout(800);
const y1 = await p.evaluate(() => scrollY);
await p.waitForTimeout(2500); // inside the 4 s pause: no follow scroll back
const y2 = await p.evaluate(() => scrollY);
await p.waitForTimeout(9000); // after the pause: following resumes
const y3 = await p.evaluate(() => scrollY);
const hlOnScreen = await p.evaluate(() => [...document.querySelectorAll('.staff-note--active')].some((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
out.manualScroll = { yFollowing: y0, afterWheelUp: y1, stillPaused: y2, afterResume: y3, pausedHeld: Math.abs(y2 - y1) < 5, resumed: Math.abs(y3 - y2) > 100, highlightVisibleAfterResume: hlOnScreen };
// tap a measure of the staff: playback moves there
const before = await p.evaluate(() => document.querySelector('.staff-measure[data-playing="true"]')?.getAttribute('data-measure-index'));
const target = p.locator('.staff-measure[data-measure-index="2"]').first();
await target.scrollIntoViewIfNeeded();
const bb = await target.boundingBox();
await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
await p.waitForTimeout(1200);
const after = await p.evaluate(() => document.querySelector('.staff-measure[data-playing="true"]')?.getAttribute('data-measure-index'));
out.tapMeasure = { playingBefore: before, playingAfterTapOnMeasure2: after, focusSet: await p.evaluate(() => !!document.querySelector('.staff-measure[aria-current="location"]')) };
// reduced motion: instant scroll
const rctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
const rp = await rctx.newPage();
await rp.addInitScript(() => localStorage.setItem('solfa-studio.view-mode', 'staff'));
await rp.goto(base + '#library=lift-every-voice-and-sing'); await rp.getByRole('button', { name: 'Play' }).first().waitFor();
await rp.getByRole('button', { name: 'Play' }).first().click();
const ys = [];
for (let i = 0; i < 12; i++) { await rp.waitForTimeout(100); ys.push(await rp.evaluate(() => scrollY)); }
out.reducedMotion = { scrollYSamples100ms: ys, instant: ys.filter((y, i) => i > 0 && y !== ys[i - 1]).length <= 2 };
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
await browser.close(); await server.close();
