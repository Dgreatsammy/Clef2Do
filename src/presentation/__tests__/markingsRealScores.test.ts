// @vitest-environment happy-dom
// Real-score check of the compact markings (D-055). Each chosen file is imported with the real pipeline, and its
// fermatas, barlines, repeat counts, endings and navigation markings are read AGAIN here from the MusicXML text with
// a small regex reader of its own; the view data must equal that independent reading. The corpora are read in place
// and never copied into the repo; a file that is absent is skipped, and nothing runs unless the variables are set. Override the directories with
// SOLFA_COMPACT_CORPUS_DIR and SOLFA_W3C_SUITE_DIR.
import { describe, expect, it } from 'vitest';
import { decompressMxl } from '../../import/decompressMxl.ts';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import type { Score } from '../../music/types.ts';
import { viewOf } from './compactFixtures.ts';

interface NodeFs {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => Uint8Array & { buffer: ArrayBuffer; byteOffset: number; byteLength: number; toString: (enc: string) => string };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const env = import.meta.env as Record<string, string | undefined>;
const CORPUS = env.SOLFA_COMPACT_CORPUS_DIR ?? '/nonexistent-corpus';
const SUITE = env.SOLFA_W3C_SUITE_DIR ?? '/nonexistent-suite';

async function load(path: string): Promise<{ xml: string; score: Score; view: ScoreView } | null> {
  if (!fs.existsSync(path)) return null;
  const bytes = fs.readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const xml = path.endsWith('.mxl') ? await decompressMxl(buffer) : bytes.toString('utf8');
  const result = await runImportPipeline(new File([buffer], path.slice(path.lastIndexOf('/') + 1)));
  if (!result.ok) throw new Error(`${path} was rejected: ${result.error.message}`);
  return { xml, score: result.value, view: viewOf(result.value) };
}

// ---- the independent reader --------------------------------------------------------------------------------------

interface SrcMeasure {
  part: string;
  /** 0-based position in its part: measure numbers may repeat in a file, positions do not. */
  index: number;
  number: string;
  body: string;
}

function srcMeasures(xml: string): SrcMeasure[] {
  const out: SrcMeasure[] = [];
  for (const p of xml.matchAll(/<part\s+id="([^"]*)"\s*>([\s\S]*?)<\/part>/g)) {
    let index = 0;
    for (const m of (p[2] ?? '').matchAll(/<measure\b[^>]*?\bnumber="([^"]*)"[^>]*>([\s\S]*?)<\/measure>/g)) {
      out.push({ part: p[1] ?? '', index, number: m[1] ?? '', body: m[2] ?? '' });
      index += 1;
    }
  }
  return out;
}

/** Per (part, measure): the fermata placements of each sounding event (grace, cue and chord-tone notes folded or left out). */
function srcFermatas(xml: string): Map<string, string[][]> {
  const out = new Map<string, string[][]>();
  for (const m of srcMeasures(xml)) {
    const events: string[][] = [];
    for (const n of m.body.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)) {
      const body = n[1] ?? '';
      if (/<grace\b/.test(body)) continue;
      const types = [...body.matchAll(/<fermata\b([^>]*)\/?>/g)].map((f) => /type="(upright|inverted)"/.exec(f[1] ?? '')?.[1] ?? 'unspecified');
      const sides = [...new Set(types.map((t) => (t === 'inverted' ? 'below' : 'above')))];
      if (/<chord\s*\/>/.test(body)) {
        if (/<cue\s*\/>/.test(body)) continue;
        const last = events[events.length - 1];
        if (last !== undefined) for (const s of sides) if (!last.includes(s)) last.push(s);
        continue;
      }
      events.push(/<cue\s*\/>/.test(body) ? [] : sides);
    }
    out.set(`${m.part}|${m.index}`, events);
  }
  return out;
}

/** Fermata sides of every view item, per (source part, measure), in time order. */
function viewFermatas(view: ScoreView): Map<string, string[][]> {
  const out = new Map<string, string[][]>();
  view.measures.forEach((m, index) => {
    for (const row of m.rows) {
      const items = row.cells.flatMap((c) => c.items).filter((i) => i.kind !== 'unresolved');
      out.set(`${row.partId}|${index}`, items.map((i) => [i.fermata, i.fermataAlso].filter((x): x is 'above' | 'below' => x !== undefined)));
    }
  });
  return out;
}

function classify(attrs: string, body: string): { location: string; kind: string; times: number | null } {
  const location = /location="(left|right|middle)"/.exec(attrs)?.[1] ?? 'right';
  const style = /<bar-style>\s*([^<]*?)\s*<\/bar-style>/.exec(body)?.[1] ?? null;
  const dir = /<repeat\b[^>]*direction="(forward|backward)"/.exec(body)?.[1];
  const t = /<repeat\b[^>]*times="(\d+)"/.exec(body)?.[1];
  const times = t !== undefined && Number(t) >= 1 ? Number(t) : null;
  let kind: string;
  if (dir === 'forward') kind = 'repeat-start';
  else if (dir === 'backward') kind = style === 'light-heavy' ? 'repeat-end-final' : 'repeat-end';
  else if (style === null || style === 'regular') kind = 'single';
  else if (style === 'light-light' || style === 'heavy-heavy') kind = 'double';
  else if (style === 'light-heavy') kind = 'final';
  else kind = 'other';
  return { location, kind, times };
}

/** Bars of the first part (the view takes an edge from the first part that writes it). */
function srcBars(xml: string): Map<number, Record<string, { kind: string; times: number | null }>> {
  const out = new Map<number, Record<string, { kind: string; times: number | null }>>();
  for (const m of srcMeasures(xml)) {
    const entry = out.get(m.index) ?? {};
    for (const b of m.body.matchAll(/<barline\b([^>]*)>([\s\S]*?)<\/barline>/g)) {
      const c = classify(b[1] ?? '', b[2] ?? '');
      if (c.location !== 'middle' && entry[c.location] === undefined) entry[c.location] = { kind: c.kind, times: c.times };
    }
    out.set(m.index, entry);
  }
  return out;
}

function srcEndings(xml: string): { index: number; number: string; type: string }[] {
  const first = srcMeasures(xml).filter((m, _i, all) => m.part === all[0]?.part);
  return first.flatMap((m) =>
    [...m.body.matchAll(/<ending\b([^>]*)\/?>/g)].map((e) => ({ index: m.index, number: m.number, type: /type="([^"]*)"/.exec(e[1] ?? '')?.[1] ?? '' })),
  );
}

/** Navigation of the file, read by its own rules, de-duplicated by measure, kind and id, then resolved by unique ids. */
function srcNavigation(xml: string): { measure: string; kind: string; dest: string }[] {
  const found: { index: number; measure: string; kind: string; id: string | null; words: string }[] = [];
  const seen = new Set<string>();
  for (const m of srcMeasures(xml)) {
    for (const d of m.body.matchAll(/<direction\b[^>]*>([\s\S]*?)<\/direction>/g)) {
      const body = d[1] ?? '';
      const sound = (name: string): string | null => new RegExp(`<sound\\b[^>]*\\b${name}="([^"]+)"`).exec(body)?.[1] ?? null;
      const words = /<words\b[^>]*>([^<]*)<\/words>/.exec(body)?.[1]?.trim().replace(/\s+/g, ' ') ?? '';
      const push = (kind: string, id: string | null): void => {
        const key = `${m.index}|${kind}|${id ?? ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        found.push({ index: m.index, measure: m.number, kind, id, words });
      };
      if (/<segno\b/.test(body) || sound('segno') !== null) push('segno', sound('segno'));
      if (/<coda\b/.test(body) || sound('coda') !== null) push('coda', sound('coda'));
      if (/^(d\.?\s?s\.?|dal segno)/i.test(words) || sound('dalsegno') !== null) push('dalsegno', sound('dalsegno'));
      if (/^(d\.?\s?c\.?|da capo)/i.test(words) || sound('dacapo') === 'yes') push('dacapo', sound('dacapo'));
      if (/^fine\.?$/i.test(words) || sound('fine') === 'yes') push('fine', null);
      if (/^to coda/i.test(words) || sound('tocoda') !== null) push('tocoda', sound('tocoda'));
    }
  }
  const unique = (kind: string, id: string | null): string => {
    const at = found.filter((f) => f.kind === kind && (id === null || f.id === id));
    return new Set(at.map((f) => f.index)).size === 1 ? `measure ${at[0]?.measure ?? ''}` : 'not identified';
  };
  return found.map((f) => {
    let dest = '';
    if (f.kind === 'dalsegno') {
      dest = f.id === null ? 'not identified' : unique('segno', f.id);
      if (/al coda/i.test(f.words)) {
        const codas = [...new Set(found.filter((t) => t.kind === 'tocoda' && t.id !== null).map((t) => unique('coda', t.id)))];
        dest += codas.length === 1 && codas[0] !== 'not identified' ? ` / coda ${codas[0]}` : ' / coda not identified';
        if (dest.endsWith('coda not identified')) dest = 'not identified / coda not identified';
      }
      if (/al fine/i.test(f.words)) dest += ` / fine ${unique('fine', null)}`;
    } else if (f.kind === 'dacapo') {
      dest = f.id === 'yes' ? 'start' : 'not identified';
      if (/al fine/i.test(f.words)) dest += ` / fine ${unique('fine', null)}`;
    } else if (f.kind === 'tocoda') dest = f.id === null ? 'not identified' : unique('coda', f.id);
    return { measure: f.measure, kind: f.kind, dest };
  });
}

function viewNavigation(view: ScoreView): { measure: string; kind: string; dest: string }[] {
  const d = (x: { status: string; measure?: string } | undefined): string =>
    x === undefined ? '' : x.status === 'resolved' ? `measure ${x.measure ?? ''}` : x.status === 'start-of-score' ? 'start' : 'not identified';
  return view.measures.flatMap((m) =>
    (m.marks ?? []).map((k) => ({
      measure: m.number,
      kind: k.kind,
      dest: `${d(k.destination)}${k.al === undefined ? '' : ` / ${k.al.kind} ${d(k.al.destination)}`}`,
    })),
  );
}

const sortNav = (list: { measure: string; kind: string; dest: string }[]): string[] => list.map((x) => `${x.measure}|${x.kind}|${x.dest}`).sort();

// ---- files -------------------------------------------------------------------------------------------------------

interface Case {
  path: string;
  what: string;
  /** Minimum counts the file must show, so a test cannot pass vacuously. */
  min: { fermatas?: number; doubles?: number; times?: number; endings?: number; marks?: number; repeats?: number };
}

const CASES: Case[] = [
  { path: `${CORPUS}/bach/B001.musicxml`, what: 'Bach chorale: fermatas, final barline', min: { fermatas: 4 } },
  { path: `${CORPUS}/bach/B097.musicxml`, what: 'Bach chorale: repeat, first/second ending, fermatas', min: { fermatas: 4, endings: 1, repeats: 1 } },
  { path: `${CORPUS}/bach/B077.musicxml`, what: 'Bach chorale: double barlines', min: { doubles: 1, fermatas: 1 } },
  { path: `${CORPUS}/bach/B203.musicxml`, what: 'Bach chorale: double barlines and repeat', min: { doubles: 1, repeats: 1 } },
  { path: `${CORPUS}/lieder/9e667ed0fbb0.mxl`, what: 'Lied: repeat with times', min: { times: 1 } },
  { path: `${CORPUS}/lieder/d8ccea2f133b.mxl`, what: 'Lied: segno, Fine, D.S. al Fine, endings', min: { marks: 3, endings: 1 } },
  { path: `${CORPUS}/lieder/378da9e36a9d.mxl`, what: 'Lied: segno, Fine, D.S. al Fine', min: { marks: 3 } },
  { path: `${CORPUS}/lieder/fea55e5f29a6.mxl`, what: 'Lied: Fine, D.C. al Fine, repeat times, endings', min: { marks: 2, times: 1 } },
  { path: `${CORPUS}/lieder/1ebc6a2f0f05.mxl`, what: 'Lied: coda and To Coda with ids that do not match (destination not identified)', min: { marks: 2, times: 1 } },
  { path: `${CORPUS}/mt/Hungarian_Sonata.mxl`, what: 'Piano: segno, To Coda, D.S. al Coda, coda', min: { marks: 4, fermatas: 1 } },
  { path: `${CORPUS}/mt/Fur_Elise_-_Beethoven_-_for_beginner_piano.mxl`, what: 'Piano: repeats and endings', min: { endings: 1, repeats: 1 } },
  { path: `${SUITE}/45b-RepeatWithAlternatives.musicxml`, what: 'W3C suite: repeat with alternatives', min: { endings: 1, repeats: 1 } },
  { path: `${SUITE}/45c-RepeatMultipleTimes.musicxml`, what: 'W3C suite: repeat times', min: { repeats: 1 } },
  { path: `${SUITE}/46a-Barlines.musicxml`, what: 'W3C suite: every bar style', min: { doubles: 1 } },
  { path: `${SUITE}/32e-Fermatas.musicxml`, what: 'W3C suite: fermata shapes above and below', min: { fermatas: 2 } },
  { path: `${SUITE}/46h-Barline-Fermata.musicxml`, what: 'W3C suite: fermata on a barline', min: {} },
];

describe('compact markings against real MusicXML (D-055)', () => {
  for (const c of CASES) {
    const present = fs.existsSync(c.path);
    describe.skipIf(!present)(c.path.slice(c.path.lastIndexOf('/') + 1), () => {
      it(c.what, async () => {
        const loaded = await load(c.path);
        if (loaded === null) return;
        const { xml, view } = loaded;

        // Fermatas: every source fermata on the matching token (source part + measure + event ordinal). A split part
        // (shared staff) is compared as the multiset over its voices, because voices interleave in the file.
        const src = srcFermatas(xml);
        const got = viewFermatas(view);
        let total = 0;
        for (const [key, events] of src) {
          const [part, number] = key.split('|') as [string, string];
          const exact = got.get(key);
          const flat = (lists: string[][]): string => lists.flat().sort().join(',');
          if (exact !== undefined) {
            expect(exact.map((s) => s.join('+')), `${key}`).toEqual(events.map((s) => s.join('+')));
          } else {
            const split = [...got.entries()].filter(([k]) => k.startsWith(`${part}~`) && k.endsWith(`|${number}`)).map(([, v]) => v.flat());
            expect(flat(split.map((x) => x)), `${key} (split)`).toBe(flat(events));
          }
          total += events.filter((e) => e.length > 0).length;
        }
        const shown = view.measures.flatMap((m) => m.rows.flatMap((r) => r.cells.flatMap((cell) => cell.items))).filter((i) => i.fermata !== undefined).length;
        expect(shown).toBe(total);
        expect(total).toBeGreaterThanOrEqual(c.min.fermatas ?? 0);

        // Barlines and repeat counts per measure edge.
        const bars = srcBars(xml);
        let doubles = 0;
        let times = 0;
        let repeats = 0;
        for (const [index, m] of view.measures.entries()) {
          const s = bars.get(index) ?? {};
          for (const side of ['left', 'right'] as const) {
            expect(m.bars?.[side]?.kind, `measure ${m.number} ${side}`).toBe(s[side]?.kind);
            expect(m.bars?.[side]?.repeat?.times ?? null, `times ${m.number} ${side}`).toBe(s[side]?.times ?? null);
            if (s[side]?.kind === 'double') doubles += 1;
            if ((s[side]?.times ?? null) !== null) times += 1;
            if (s[side]?.kind.startsWith('repeat') === true) repeats += 1;
          }
        }
        expect(doubles).toBeGreaterThanOrEqual(c.min.doubles ?? 0);
        expect(times).toBeGreaterThanOrEqual(c.min.times ?? 0);
        expect(repeats).toBeGreaterThanOrEqual(c.min.repeats ?? 0);
        // A double or final barline alone never produces the repeats notice.
        expect(view.notices.some((n) => n.kind === 'repeats')).toBe(/<repeat\b|<ending\b/.test(xml));

        // Endings: every start begins a span, every stop or discontinue ends one, in the first part's measures.
        const endings = srcEndings(xml);
        for (const e of endings) {
          const span = view.measures[e.index]?.endingSpan;
          expect(span, `ending ${e.type} at ${e.number}`).toBeDefined();
          if (e.type === 'start') expect(['start', 'only']).toContain(span?.position);
          else expect(['end', 'only']).toContain(span?.position);
        }
        expect(endings.filter((e) => e.type === 'start').length).toBeGreaterThanOrEqual(c.min.endings ?? 0);

        // Navigation markings and their destinations.
        const nav = srcNavigation(xml);
        expect(sortNav(viewNavigation(view))).toEqual(sortNav(nav));
        expect(nav.length).toBeGreaterThanOrEqual(c.min.marks ?? 0);
        expect(view.notices.some((n) => n.kind === 'navigation')).toBe(nav.length > 0);
        expect(view.notices.some((n) => n.kind === 'fermatas')).toBe(shown > 0 || /<fermata\b/.test(xml));
      });

      it('plays exactly as the same file without the markings', async () => {
        const loaded = await load(c.path);
        if (loaded === null) return;
        // Fermatas and navigation directions are removed from the file. Barlines are kept in the file (a barline that
        // closes a repeat can complete a pickup, D-052) and removed from the Score object instead.
        const stripped = loaded.xml
          .replace(/<fermata\b[^>]*\/>|<fermata\b[^>]*>[^<]*<\/fermata>/g, '')
          .replace(/<direction\b[^>]*>(?:(?!<\/direction>)[\s\S])*?(?:<segno|<coda|dalsegno=|dacapo=|fine=|tocoda=)[\s\S]*?<\/direction>/g, '');
        const { buildScore } = await import('../../music/buildScore.ts');
        const plain = buildScore(parseMusicXml(stripped));
        const bare: Score = {
          ...loaded.score,
          parts: loaded.score.parts.map((p) => ({ ...p, measures: p.measures.map((m) => ({ ...m, barlines: undefined, navigation: undefined })) })),
        };
        const timeline = buildTimeline(loaded.score);
        // Since D-062 repeats and navigation are followed, so a file that has them plays a different order from
        // the same file without them. A file without any still has exactly the timeline of the stripped file
        // (fermatas and bar styles change nothing); a file with them is checked pass by pass against the written
        // measures. The order itself is tested in audio/__tests__/playOrder*.test.ts.
        const navigated = /<repeat\b|<ending\b|dalsegno=|dacapo=|tocoda=|<direction\b[\s\S]*?(?:<segno|<coda)/.test(loaded.xml);
        if (!navigated) {
          expect(timeline).toEqual(buildTimeline(plain));
          expect(timeline).toEqual(buildTimeline(bare));
          expect(JSON.stringify(timeline)).toBe(JSON.stringify(buildTimeline(plain)));
        } else {
          // Every pass of every measure sounds the notes the written measure has, at the same offsets.
          const written = buildTimeline(bare);
          expect(written.playOrder).toBeUndefined();
          const order = timeline.playOrder ?? [];
          const slots = timeline.slotStartBeats ?? [];
          expect(order.length).toBeGreaterThan(0);
          const key = (note: { frequency: number; startBeat: number }, origin: number): string =>
            `${note.frequency.toFixed(3)}@${(note.startBeat - origin).toFixed(6)}`;
          order.forEach((m, i) => {
            const from = slots[i] ?? 0;
            const to = slots[i + 1] ?? timeline.totalBeats;
            const mStart = written.measureStartBeats[m] ?? 0;
            const mEnd = written.measureStartBeats[m + 1] ?? written.totalBeats;
            timeline.parts.forEach((part, partIndex) => {
              const heard = new Set(part.notes.filter((x) => x.startBeat >= from - 1e-9 && x.startBeat < to - 1e-9).map((x) => key(x, from)));
              const wrote = (written.parts[partIndex]?.notes ?? []).filter((x) => x.startBeat >= mStart - 1e-9 && x.startBeat < mEnd - 1e-9);
              for (const note of wrote) expect(heard.has(key(note, mStart)), `slot ${i} (measure ${m}) part ${partIndex}`).toBe(true);
            });
          });
        }
      });
    });
  }

  const chopin = `${CORPUS}/mai/maialib_xml-scores-examples_Chopin_Fantasie_Impromptu.mxl`;
  it.skipIf(!fs.existsSync(chopin))('Chopin Fantasie-Impromptu (rejected by the importer): the raw parser is not reached, so no marking can be lost silently', async () => {
    const bytes = fs.readFileSync(chopin);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const result = await runImportPipeline(new File([buffer], 'chopin.mxl'));
    expect(result.ok).toBe(false);
    const xml = await decompressMxl(buffer);
    expect(/<segno\b|dalsegno=|tocoda=/.test(xml)).toBe(true);
    expect(() => parseMusicXml(xml)).toThrow();
  });
});
