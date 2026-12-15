// @vitest-environment happy-dom
// A 9/8 hymn whose chorus is written in 6/8 (shape of "private test hymn P", D-045 amendment 6, D-090): 9/8 stated once in
// measure 1 (a one-eighth pickup), a "Refrain" direction before the first note of part 1 measure 10, six eighths in measures
// 10 to 16 and five in measure 17. Two files exist for that hymn: one that never states 6/8, and a corrected copy that adds
// <time> 6/8 at the start of measure 10 of every part and changes nothing else. Real files: realHymns.test.ts (env vars).
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { measureXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const time = (b: number, t: number): string => `<time><beats>${b}</beats><beat-type>${t}</beat-type></time>`;
const A98 = `<attributes><divisions>2</divisions><key><fifths>-3</fifths><mode>major</mode></key>${time(9, 8)}</attributes>`;
const A68 = `<attributes>${time(6, 8)}</attributes>`;
const REFRAIN = '<direction placement="above"><direction-type><words>Refrain</words></direction-type></direction>';
const STEPS = ['E', 'F', 'G', 'A', 'B', 'C', 'D'];
const SYL = ['Je', 'sus', 'is', 'my', 'Sav', 'iour', 'and', 'friend'];

/** A note of one eighth (divisions 2: one tick is a sixteenth), with a lyric. */
const eighth = (step: string, octave: number, i: number): string =>
  `<note><pitch><step>${step}</step>${step === 'E' || step === 'A' || step === 'B' ? '<alter>-1</alter>' : ''}<octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>eighth</type><lyric number="1"><syllabic>single</syllabic><text>${SYL[i % SYL.length]}${i}</text></lyric></note>`;
const bar = (count: number, octave: number, seed: number): string =>
  Array.from({ length: count }, (_, k) => eighth(STEPS[(seed + k) % STEPS.length] ?? 'E', octave, seed + k)).join('');

/** `corrected` adds 6/8 at the start of measure 10 in every part; `refrainFirst` writes the direction before the attributes. */
function hymn(options: { corrected: boolean; refrainFirst?: boolean }): string {
  const lengths = [1, 9, 9, 9, 9, 9, 9, 9, 9, 6, 6, 6, 6, 6, 6, 6, 5];
  const part = (octave: number, withRefrain: boolean): string =>
    lengths
      .map((n, i) => {
        const number = i + 1;
        const head = number === 1 ? A98 : '';
        const meter = number === 10 && options.corrected ? A68 : '';
        const refrain = number === 10 && withRefrain ? REFRAIN : '';
        const lead = options.refrainFirst === true ? refrain + meter : meter + refrain;
        return measureXml(String(number), head + lead + bar(n, octave, number));
      })
      .join('');
  return scoreXml({
    list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Bass'),
    parts: partXml('P1', part(4, true)) + partXml('P2', part(3, false)),
  });
}

const build = (xml: string) => buildScore(parseMusicXml(xml));
const view = (xml: string) => {
  const s = build(xml);
  return buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
};
/** Every note as shown: syllable text and lyric, per measure, per part. Cell grouping is left out on purpose. */
const shown = (xml: string): string[][] =>
  view(xml).measures.map((m) => m.rows.map((r) => r.cells.flatMap((c) => c.items.map((i) => `${i.compact}|${i.ariaLabel}`)).join(' ')));
const times = (xml: string): string[][] =>
  build(xml).parts.map((p) => p.measures.map((m) => `${m.number}:${m.timeSignature.beats}/${m.timeSignature.beatType}`));

describe('9/8 to 6/8 at measure 10', () => {
  const original = hymn({ corrected: false });
  const corrected = hymn({ corrected: true });

  it('the file that never states 6/8 stays 9/8 throughout and lists measures 1 and 10 to 17 as read as written', () => {
    for (const row of times(original)) expect(row.every((t) => t.endsWith(':9/8'))).toBe(true);
    const v = view(original);
    expect(v.measures.filter((m) => m.length !== undefined).map((m) => m.number)).toEqual(['1', '10', '11', '12', '13', '14', '15', '16', '17']);
    expect(v.notices.some((n) => n.kind === 'meterChange')).toBe(false);
  });

  it('the corrected copy reads 9/8 up to measure 9 and 6/8 from measure 10, in every part', () => {
    for (const row of times(corrected)) {
      expect(row.slice(0, 9).every((t) => t.endsWith(':9/8'))).toBe(true);
      expect(row.slice(9)).toEqual(['10:6/8', '11:6/8', '12:6/8', '13:6/8', '14:6/8', '15:6/8', '16:6/8', '17:6/8']);
    }
  });

  it('then no bar is irregular: measure 1 is a pickup completed by measure 17 (D-045 amendment 6), and the notices say so', () => {
    const s = build(corrected);
    for (const p of s.parts) {
      expect(p.measures.filter((m) => m.irregular !== undefined)).toEqual([]);
      expect(p.measures[0]).toMatchObject({ inferredPickup: true, inferredPickupBasis: 'completes-meter-change' });
    }
    const v = view(corrected);
    expect(v.measures.filter((m) => m.length !== undefined)).toEqual([]);
    expect(v.notices.some((n) => n.kind === 'irregularBars')).toBe(false);
    expect(v.notices.find((n) => n.kind === 'inferredPickup')?.text).toContain('The time signature changes from 9/8 to 6/8 in measure 10.');
    expect(v.notices.find((n) => n.kind === 'meterChange')?.text).toBe('The time signature changes: 9/8 to 6/8 in measure 10. Each bar is read against the time signature in force there.');
    expect(v.summary.timeSignature).toBe('9/8');
  });

  it('the chorus bars are two dotted-quarter beats of 6/8 (two cells), not three', () => {
    const v = view(corrected);
    expect(v.measures[9]?.rows[0]?.cells).toHaveLength(2);
    expect(v.measures[1]?.rows[0]?.cells).toHaveLength(3);
  });

  it('every note shows the same sol-fa and the same lyric with or without the stated 6/8', () => {
    expect(shown(corrected)).toEqual(shown(original));
    expect(shown(corrected)).toHaveLength(17);
    expect(shown(corrected)[9]?.[0]).toContain('lyric Sav12');
  });

  it('the music is identical: each note keeps its pitch, onset order and length, and the lyrics stay on their notes', () => {
    const flat = (xml: string): string =>
      JSON.stringify(build(xml).parts.map((p) => p.measures.flatMap((m) => m.beatCells.flatMap((c) => c.events.map((e) => (e.kind === 'note' ? [e.pitch, e.durationTicks, e.lyrics.map((l) => l.text)] : [e.kind, e.durationTicks]))))));
    expect(flat(corrected)).toBe(flat(original));
  });

  it('plays: the corrected copy builds a timeline', () => {
    expect(buildTimeline(build(corrected)).totalBeats).toBeGreaterThan(0);
  });

  it('the "Refrain" direction at the start of part 1 measure 10 changes nothing, whichever order the direction and the <time> come in', () => {
    const swapped = hymn({ corrected: true, refrainFirst: true });
    expect(times(swapped)).toEqual(times(corrected));
    expect(shown(swapped)).toEqual(shown(corrected));
    expect(view(swapped).notices.some((n) => n.kind === 'navigation')).toBe(false);
    expect(view(swapped).measures[9]?.marks ?? []).toEqual(view(corrected).measures[9]?.marks ?? []);
  });

  it('the 6/8 is stated in one part only: the parts disagree, so no pickup is inferred and nothing is guessed', () => {
    const oneOnly = original.replace('<measure number="10">', '<measure number="10">' + A68);
    expect(oneOnly).not.toBe(original);
    const s = build(oneOnly);
    expect(s.parts[0]?.measures[9]?.timeSignature).toMatchObject({ beats: 6, beatType: 8 });
    expect(s.parts[1]?.measures[9]?.timeSignature).toMatchObject({ beats: 9, beatType: 8 });
    expect(s.parts.every((p) => p.measures[0]?.inferredPickup !== true)).toBe(true);
  });
});
