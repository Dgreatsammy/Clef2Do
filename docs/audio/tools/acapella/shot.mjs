// Screenshot of the score page during playback. node shot.mjs ROOT OUT.png [WxH] [viewMode] [seconds] [score]
import { launch, startPreview, tracker } from './lib.mjs';
const [root, out, size = '1280x800', mode = '', secs = '10', score = 'lift-every-voice-and-sing'] = process.argv.slice(2);
const [w, h] = size.split('x').map(Number);
const server = await startPreview(root, 5460 + Math.floor(Math.random() * 30));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 });
const p = await ctx.newPage();
await p.addInitScript(tracker);
await p.goto(`http://localhost:${server.config.preview.port}/#library=${score}`);
await p.getByRole('button', { name: 'Play' }).first().waitFor({ timeout: 60000 });
await p.evaluate((m) => localStorage.setItem('solfa-studio.view-mode', m), mode || 'solfa'); await p.reload(); await p.getByRole('button', { name: 'Play' }).first().waitFor();
await p.waitForTimeout(500);
await p.screenshot({ path: out.replace('.png', '-before.png') });
await p.getByRole('button', { name: 'Play' }).first().click();
await p.waitForTimeout(Number(secs) * 1000);
await p.screenshot({ path: out });
console.log('scrollY', await p.evaluate(() => scrollY), 'innerHeight', await p.evaluate(() => innerHeight));
await browser.close(); await server.close();
