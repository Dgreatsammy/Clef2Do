// @vitest-environment happy-dom
// Staff view of real hymn files (P5 stage 2). The files are NOT in the repo; like realHymns.test.ts this skips unless the
// directories are given: SOLFA_REAL_HYMNS_DIR (16 originals), SOLFA_REAL_HYMNS_NEW_DIR (the second "private test hymn P") and
// SOLFA_REAL_HYMNS_CORRECTED_DIR (the two corrected copies). It checks what the drawing must always agree with the score on:
// one notehead per pitch and one augmentation dot per dot of each head and rest (a double-dotted rest in a private test hymn
// was drawn with one dot), plus the verification attributes. The pitch, rhythm and signature reading of the same files
// was checked separately against the XML by a script that is not part of the repository (docs/TESTING.md).
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { decompressMxl } from '../../../import/decompressMxl.ts';
import { runImportPipeline } from '../../../import/pipeline.ts';
import type { Score } from '../../../music/types.ts';
import StaffView from '../StaffView.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
}
const fsSpec = 'node:fs';
const { readFileSync, existsSync } = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const FILES: { name: string; dir: string }[] = [
  ...'ABCDEFGHIJKLMNO'.split('').map((l) => ({ name: `private-hymn-${l}.mxl`, dir: env.SOLFA_REAL_HYMNS_DIR ?? '' })),
  { name: 'private-hymn-P.xml', dir: env.SOLFA_REAL_HYMNS_DIR ?? '' },
  { name: 'private-hymn-Q.mxl', dir: env.SOLFA_REAL_HYMNS_NEW_DIR ?? '' },
  { name: 'private-hymn-P-corrected.xml', dir: env.SOLFA_REAL_HYMNS_CORRECTED_DIR ?? '' },
  { name: 'private-hymn-Q-corrected.mxl', dir: env.SOLFA_REAL_HYMNS_CORRECTED_DIR ?? '' },
];
/** The test environment's XML parser rejects the SmartMusic and Finale processing instructions some files carry (see realHymns.test.ts). */
const PI = /<\?(?:SmartMusic|Finale)\b[^>]*\?>/g;

async function scoreOf(name: string, dir: string): Promise<Score> {
  const bytes = readFileSync(`${dir}/${name}`);
  const xml = name.endsWith('.mxl') ? await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) : new TextDecoder().decode(bytes);
  const r = await runImportPipeline(new File([xml.replace(PI, '')], name.replace(/\.mxl$/, '.musicxml')));
  if (!r.ok) throw new Error(`${name}: ${r.error.code}: ${r.error.message}`);
  return r.value;
}

describe.each(FILES)('staff view of $name', ({ name, dir }) => {
  const present = dir !== '' && existsSync(`${dir}/${name}`);
  it.skipIf(!present)('draws every notehead, one dot per augmentation dot, and carries part/onset on every event', async () => {
    const score = await scoreOf(name, dir);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(createElement(StaffView, { score, width: 1280 })));
    let modelHeads = 0;
    for (const part of score.parts) for (const m of part.measures) for (const c of m.beatCells) for (const e of c.events) if (e.kind === 'note') modelHeads += 1 + (e.chordTones?.length ?? 0);
    expect(container.querySelectorAll('.staff-head')).toHaveLength(modelHeads);
    let dots = 0;
    for (const n of container.querySelectorAll('.staff-note')) dots += Number(n.getAttribute('data-dots')) * n.querySelectorAll('.staff-head').length;
    for (const r of container.querySelectorAll('.staff-rest:not([data-measure-rest])')) dots += Number(r.getAttribute('data-dots'));
    expect(container.querySelectorAll('.staff-dot')).toHaveLength(dots);
    for (const e of container.querySelectorAll('.staff-note, .staff-rest, .staff-unresolved')) {
      expect(e.getAttribute('data-part')).not.toBeNull();
      expect(e.getAttribute('data-onset')).not.toBeNull();
    }
    act(() => root.unmount());
    container.remove();
  }, 180000);
});
