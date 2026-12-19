// Shared helpers for the audio tools: headless Chromium through the globally installed Playwright,
// and an in-process Vite dev server (so TypeScript sources under src/ load in the page unchanged).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '../../..');
const globalRoot = execSync('npm root -g').toString().trim();
const req = createRequire(path.join(globalRoot, '@playwright/mcp/node_modules/playwright') + '/');
export const { chromium } = req('playwright');
export const CHROMIUM = '/inner_container/opt/playwright/chromium_headless_shell-1232/chrome-headless-shell-linux64/chrome-headless-shell';
export const launch = (extra = []) => chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox', ...extra] });

export async function startVite(port = 5199) {
  const { createServer } = await import(createRequire(path.join(repoRoot, 'package.json')).resolve('vite'));
  const server = await createServer({ root: repoRoot, server: { port, strictPort: true }, logLevel: 'error' });
  await server.listen();
  return server;
}
