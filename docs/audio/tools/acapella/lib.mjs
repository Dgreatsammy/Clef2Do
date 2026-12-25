// Shared helpers for the ACAPELLA browser checks: headless Chromium through the globally installed Playwright, and
// `vite preview` of a built dist/ (production build). Usage: node <script> [rootDir] ...
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';

const globalRoot = execSync('npm root -g').toString().trim();
const req = createRequire(path.join(globalRoot, '@playwright/mcp/node_modules/playwright') + '/');
export const { chromium } = req('playwright');
export const CHROMIUM = '/inner_container/opt/playwright/chromium_headless_shell-1232/chrome-headless-shell-linux64/chrome-headless-shell';
export const DEBUG_PORT = 9341;
export const launch = (extra = []) => chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${DEBUG_PORT}`, ...extra] });

export async function startPreview(root, port) {
  const { preview } = await import(createRequire(path.join(root, 'package.json')).resolve('vite'));
  return preview({ root, preview: { port, strictPort: true }, logLevel: 'error' });
}

/** CPU throttle for every worker target (the page's own throttle does not slow dedicated workers). */
export async function throttleWorkers(rate) {
  const version = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => { const m = JSON.parse(event.data); if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { const k = ++id; pending.set(k, resolve); ws.send(JSON.stringify({ id: k, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const targets = (await send('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'worker');
  for (const t of targets) {
    const attached = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    await send('Emulation.setCPUThrottlingRate', { rate }, attached.result?.sessionId);
  }
  return { count: targets.length, close: () => ws.close() };
}

/** Records every audio source start (kind, part gain) and long tasks before the app runs. */
export function tracker() {
  const T = { starts: [], longtasks: [], workers: [], ctxs: [] };
  window.__T = T;
  const W = window.Worker;
  window.Worker = class extends W { constructor(u, ...r) { super(u, ...r); T.workers.push(String(u)); } };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); T.ctxs.push(this); } };
  for (const C of [OscillatorNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (when) {
      const kind = this instanceof OscillatorNode ? (this.frequency.value < 20 ? 'lfo' : 'osc') : 'buffer';
      T.starts.push({ kind, when: when ?? this.context.currentTime, at: this.context.currentTime, wall: performance.now() });
      return start.apply(this, arguments);
    };
  }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) T.longtasks.push({ start: e.startTime, duration: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* unsupported */ }
}
