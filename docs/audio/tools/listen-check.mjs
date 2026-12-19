// Opens docs/audio/listen/index.html from file:// in headless Chromium and presses every button, checking it renders.
import path from 'node:path';
import { launch, repoRoot } from './pw.mjs';
const browser = await launch(['--autoplay-policy=no-user-gesture-required']);
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('file://' + path.join(repoRoot, 'docs/audio/listen/index.html'));
const buttons = page.locator('#grid button');
const n = await buttons.count();
let played = 0;
for (let i = 0; i < n; i++) {
  await buttons.nth(i).click();
  await page.waitForFunction(() => document.querySelector('#grid button.on') !== null, null, { timeout: 15000 });
  played++;
  await buttons.nth(i).click();
}
console.log({ buttons: n, played, errors });
await browser.close();
