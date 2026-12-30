// @vitest-environment happy-dom
// The approved ACAPELLA sound, as a fingerprint. The real bank and the real builder (UnitBuilder, 48 kHz) make every unit of two passages, and a hash of each
// unit's metadata and sample bytes must not change: a change to storage, planning or the order of work that left these hashes alone has left the sound alone.
// If a hash changes on purpose (a new baseline), update it together with docs/audio/ACAPELLA.md and the owner's approval.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import { chooseVoiceType } from '../choirVoice.ts';
import { buildTimeline } from '../timeline.ts';
import { decodeBank } from '../recordedChoir/bank.ts';
import { PART_NAMES, SINGERS, voiceSeed } from '../recordedChoir/baseline.ts';
import { UnitBuilder, type BuilderJob } from '../recordedChoir/builder.ts';
import { planPass } from '../recordedChoir/plan.ts';

vi.setConfig({ testTimeout: 300_000 });

const PASSAGES = [
  { file: 'public/library/lift-every-voice-and-sing-7606a3f0.mxl', bpm: 72, units: 507, hash: 'b8d35940ec24c59f79fc6c37' },
  { file: 'docs/audio/data/recorded-baseline/low-alto-probe.musicxml', bpm: 60, units: 140, hash: 'd96b85c333e2d4fdc497976d' },
] as const;

it('builds the same units as the approved baseline (Lift at 72 BPM and the low-alto probe at 60 BPM)', async () => {
  const file = readFileSync(join(process.cwd(), 'public/audio/recorded-choir/recorded-choir-baseline.bin'));
  const bank = await decodeBank(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  for (const passage of PASSAGES) {
    const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(process.cwd(), passage.file)))], passage.file.split('/').pop() as string));
    if (!result.ok) throw new Error(result.error.message);
    const score = result.value;
    const timeline = buildTimeline(score);
    const pass = planPass(timeline, passage.bpm, null, 0);
    const specs: BuilderJob[] = [];
    pass.parts.forEach((notes, partIndex) => {
      if (notes.length === 0) return;
      const type = chooseVoiceType(score.parts[partIndex]?.voice, timeline.parts[partIndex]?.notes.map((n) => n.frequency) ?? []) as (typeof PART_NAMES)[number];
      const satb = PART_NAMES.indexOf(type);
      for (let singer = 0; singer < 2; singer++) {
        specs.push({ partIndex, singer, singerId: SINGERS[type][singer] as string, seed: voiceSeed(satb, singer), notes: notes.map((n) => ({ midi: n.midi, start: n.start, duration: n.duration })) });
      }
    });
    const hash = createHash('sha256');
    let units = 0;
    let done = 0;
    await new Promise<void>((resolve, reject) => {
      const builder = new UnitBuilder(bank, { sliceMs: 1000, yieldNow: () => Promise.resolve() });
      builder.start(1, specs, 48000, {
        unit: (_plan, u) => {
          units += 1;
          hash.update(`${u.job}:${u.firstNote}:${u.noteCount}:${u.start}:${u.scale}:`);
          hash.update(Buffer.from(u.samples.buffer, u.samples.byteOffset, u.samples.byteLength));
        },
        done: () => {
          done += 1;
          if (done === specs.length) resolve();
        },
        error: reject,
      });
      builder.setActive(true);
    });
    expect({ file: passage.file, units, hash: hash.digest('hex').slice(0, 24) }).toEqual({ file: passage.file, units: passage.units, hash: passage.hash });
  }
});
