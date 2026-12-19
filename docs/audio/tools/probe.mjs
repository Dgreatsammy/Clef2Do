import { launch, startVite } from './pw.mjs';
const s = await startVite();
const b = await launch(); const p = await b.newPage();
await p.goto('http://localhost:5199/');
console.log(await p.evaluate(async () => { const c = new AudioContext(); await c.resume(); const t0=c.currentTime; await new Promise(r=>setTimeout(r,500)); return {state:c.state,t0,t1:c.currentTime,sr:c.sampleRate}; }));
await b.close(); await s.close();
