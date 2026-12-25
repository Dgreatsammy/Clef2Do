// SATB visibility during playback: at each sampled highlight, are the active highlights of all parts (and the active system) in view and not covered?
//   node satb.mjs ROOT WxH MODE(solfa|both|staff) [seconds=40] [score] [tempo]
import { launch, startPreview, tracker } from './lib.mjs';
const [root, size = '1280x800', mode = 'solfa', secs = '40', score = 'lift-every-voice-and-sing', tempo = ''] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const server = await startPreview(root, 5500 + Math.floor(Math.random() * 30));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500, deviceScaleFactor: 1 });
const p = await ctx.newPage();
await p.addInitScript(tracker);
await p.addInitScript((m) => localStorage.setItem('solfa-studio.view-mode', m), mode);
await p.goto(`http://localhost:${server.config.preview.port}/#library=${score}`);
await p.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
if (tempo) { const t = p.getByLabel('Tempo (beats per minute)'); await t.fill(tempo); await t.press('Enter'); }
await p.evaluate((mode) => {
  const S = (window.__S = { samples: [], scrolls: [], t0: performance.now() });
  let lastY = scrollY;
  addEventListener('scroll', () => { S.scrolls.push({ t: performance.now() - S.t0, y: scrollY }); }, { passive: true });
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const inside = r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    if (!inside) return false;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    // Covered only if the element on top is part of a fixed or sticky bar (the transport, the toolbar, the header).
    for (let n = top; n && n !== document.body; n = n.parentElement) { const pos = getComputedStyle(n).position; if (pos === 'fixed' || pos === 'sticky') return false; }
    return true;
  };
  setInterval(() => {
    const act = [...document.querySelectorAll('.measures [aria-current="true"], .staff-note--active')];
    const cells = mode === 'both' ? [] : act.filter((e) => e.closest('.measures'));
    const notes = act.filter((e) => e.closest('.staff-systems'));
    const sys = document.querySelector('.staff-measure[data-playing="true"]');
    const solfaMeasure = document.querySelector('.measure[data-playing="true"], .measure--playing');
    S.samples.push({
      t: performance.now() - S.t0, y: scrollY,
      solfa: cells.length ? { n: cells.length, vis: cells.filter(visible).length } : null,
      staff: notes.length ? { n: notes.length, vis: notes.filter(visible).length } : null,
      sysVisible: sys ? visible(sys) : null,
      sysTall: sys ? sys.getBoundingClientRect().height : null,
    });
  }, 150);
}, mode);
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(Number(secs) * 1000);
const S = await p.evaluate(() => window.__S);
const act = S.samples.filter((s) => s.solfa || s.staff);
const all = (s) => (s.solfa ? s.solfa.vis === s.solfa.n : true) && (s.staff ? s.staff.vis === s.staff.n : true);
const allFour = act.filter(all).length;
const sysVis = act.filter((s) => s.sysVisible === true).length, sysKnown = act.filter((s) => s.sysVisible !== null).length;
// scroll episodes: scroll events separated by > 250 ms idle
const eps = []; let cur = null;
for (const e of S.scrolls) { if (cur && e.t - cur.end < 250) { cur.end = e.t; cur.to = e.y; } else { cur = { start: e.t, end: e.t, from: cur ? cur.to : 0, to: e.y }; eps.push(cur); } }
const big = eps.filter((e) => Math.abs(e.to - e.from) > 0);
const res = {
  mode, size, samples: act.length, allHighlightsVisible: act.length ? +(allFour / act.length).toFixed(3) : null,
  systemFullyVisible: sysKnown ? +(sysVis / sysKnown).toFixed(3) : null,
  minActiveVisible: Math.min(...act.map((s) => (s.solfa ? s.solfa.vis / s.solfa.n : s.staff.vis / s.staff.n))),
  scrollEpisodes: big.length, maxEpisodePx: Math.max(0, ...big.map((e) => Math.abs(e.to - e.from))), totalScrollPx: big.reduce((a, e) => a + Math.abs(e.to - e.from), 0),
  firstScrollY: S.samples[0]?.y, lastY: S.samples.at(-1)?.y, tallestSystemPx: Math.max(0, ...S.samples.map((s) => s.sysTall ?? 0)),
};
if (process.env.EPISODES) console.log(JSON.stringify(big.map((e) => [Math.round(e.start), Math.round(e.end - e.start), e.from, e.to])));
console.log(JSON.stringify(res));
await browser.close(); await server.close();
