// @vitest-environment happy-dom
// Two voices on one staff (D-042, resolves U-009): timing reconstruction, splitting into
// separate parts, strict rejection, and SATB identification that never guesses roles.
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline } from '../pipeline.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { transposeScore } from '../../music/transpose.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { buildZip, containerXml, enc } from './zipFixtures.ts';
import { ATTRS, measureXml, partXml, restXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { RawNote } from '../types.ts';
import type { NoteEvent, Score } from '../../music/types.ts';

const dir = (import.meta as ImportMeta & { dirname: string }).dirname;

async function readText(path: string): Promise<string> {
  const spec = 'node:fs';
  const fs: unknown = await import(/* @vite-ignore */ spec);
  const read = (fs as { readFileSync?: (p: string, enc: string) => string }).readFileSync;
  if (typeof read !== 'function') throw new Error('node:fs.readFileSync is unavailable in the test environment');
  return read(path, 'utf8');
}

const SAMPLES = ['alleluia', 'evening-song'] as const;
const FIXTURES = await Promise.all(
  SAMPLES.map(async (name) => ({
    name,
    openXml: await readText(`${dir}/../samples/${name}.musicxml`),
    closedXml: await readText(`${dir}/fixtures/${name}-closed-score.musicxml`),
  })),
);

/** A voiced note: pitch step/octave/alter, duration in ticks (divisions 4), type, voice, extras. */
function vn(voice: string, step = 'C', octave = 4, duration = 4, type = 'quarter', extra = '', alter = ''): string {
  const a = alter === '' ? '' : `<alter>${alter}</alter>`;
  return `<note><pitch><step>${step}</step>${a}<octave>${octave}</octave></pitch><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${extra}</note>`;
}
const vr = (voice: string, duration = 4, type = 'quarter'): string => restXml(`<voice>${voice}</voice>`, duration, type);
const backup = (d: number): string => `<backup><duration>${d}</duration></backup>`;
const forward = (d: number): string => `<forward><duration>${d}</duration></forward>`;

/** One shared-staff part (P1) with the given measure bodies; ATTRS (divisions 4, 4/4) goes in measure 1. */
function shared(name: string, ...bodies: string[]): string {
  const measures = bodies.map((b, i) => measureXml(String(i + 1), (i === 0 ? ATTRS : '') + b)).join('');
  return scoreXml({ list: scorePartXml('P1', name), parts: partXml('P1', measures) });
}

const notesOf = (score: Score, part: number): NoteEvent[] =>
  (score.parts[part]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
const pitches = (score: Score, part: number): string[] => notesOf(score, part).map((n) => `${n.pitch.step}${n.pitch.alter === 1 ? '#' : n.pitch.alter === -1 ? 'b' : ''}${n.pitch.octave}`);
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const msg = (fn: () => unknown): string => {
  const e = caught(fn);
  return e instanceof Error ? e.message : '';
};

describe('closed-score SATB: realistic fixtures equal the four-part samples', () => {
  for (const { name, openXml, closedXml } of FIXTURES) {
    describe(name, () => {
      const open = build(openXml);
      const closed = build(closedXml);

      it('two shared staves become four parts, in staff then voice order', () => {
        expect(closed.parts.map((p) => p.id)).toEqual(['P1~1', 'P1~2', 'P2~1', 'P2~2']);
        expect(closed.parts.map((p) => p.split)).toEqual([
          { sourceId: 'P1', sourceIndex: 0, voice: '1', order: 1, restFromOtherVoice: [] },
          { sourceId: 'P1', sourceIndex: 0, voice: '2', order: 2, restFromOtherVoice: [] },
          { sourceId: 'P2', sourceIndex: 1, voice: '1', order: 1, restFromOtherVoice: [] },
          { sourceId: 'P2', sourceIndex: 1, voice: '2', order: 2, restFromOtherVoice: [] },
        ]);
      });

      it('every measure of every voice equals the matching separate part: pitches, rhythms, rests, ties, lyrics, keys, meters', () => {
        expect(closed.parts).toHaveLength(open.parts.length);
        closed.parts.forEach((part, i) => {
          expect(part.measures).toEqual(open.parts[i]?.measures);
        });
      });

      it('sol-fa is identical to the four-part score (part ids differ by design)', () => {
        const strip = (sc: Score): unknown => solfaForScore(sc).parts.map((p) => p.measures);
        expect(strip(closed)).toEqual(strip(open));
      });

      it('playback timing and pitch are identical, before and after transposing', () => {
        expect(buildTimeline(closed)).toEqual(buildTimeline(open));
        const up = (s: Score): Score => {
          const r = transposeScore(s, 2);
          if (r === null) throw new Error('transpose failed');
          return r;
        };
        expect(buildTimeline(up(closed))).toEqual(buildTimeline(up(open)));
      });

      it('no role is guessed: the split parts have no SATB voice, and the view explains why', () => {
        expect(open.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
        expect(closed.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
        const view = buildScoreView(closed, solfaForScore(closed), DEFAULT_CONVENTIONS);
        expect(view.summary.parts.map((p) => [p.abbreviation, p.name])).toEqual([
          ['1a', 'Soprano Alto (staff 1), voice 1'],
          ['1b', 'Soprano Alto (staff 1), voice 2'],
          ['2a', 'Tenor Bass (staff 2), voice 1'],
          ['2b', 'Tenor Bass (staff 2), voice 2'],
        ]);
        expect(view.notices.map((n) => n.kind)).toContain('sharedStaff');
        expect(view.measures[0]?.rows.map((r) => r.label)).toEqual(['1a', '1b', '2a', '2b']);
        expect(new Set(view.measures[0]?.rows.map((r) => r.partId)).size).toBe(4);
      });

      it('imports through the pipeline as .musicxml and as .mxl', async () => {
        const plain = await runImportPipeline(new File([closedXml], `${name}.musicxml`));
        expect(plain.ok).toBe(true);
        const zip = await buildZip([
          { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
          { name: 'score.xml', data: enc(closedXml) },
        ]);
        const packed = await runImportPipeline(new File([zip], `${name}.mxl`));
        expect(packed.ok).toBe(true);
        if (plain.ok && packed.ok) expect(packed.value).toEqual(plain.value);
      });
    });
  }

  it('the bundled four-part samples still parse with no split parts', () => {
    for (const { openXml } of FIXTURES) {
      const raw = parseMusicXml(openXml);
      expect(raw.parts.map((p) => [p.id, p.voiceSplit])).toEqual([['P1', null], ['P2', null], ['P3', null], ['P4', null]]);
    }
  });
});

describe('timing reconstruction', () => {
  it('different rhythms in the two voices (treble staff)', () => {
    const s = build(shared('Soprano Alto', vn('1', 'E', 5, 8, 'half') + vn('1', 'D', 5, 8, 'half') + backup(16) + vn('2', 'C', 5) + vn('2', 'B', 4) + vn('2', 'A', 4) + vn('2', 'B', 4)));
    expect(pitches(s, 0)).toEqual(['E5', 'D5']);
    expect(pitches(s, 1)).toEqual(['C5', 'B4', 'A4', 'B4']);
    expect(s.parts[0]?.measures[0]?.beatCells.map((c) => c.isContinuation)).toEqual([false, true, false, true]);
    expect(s.parts[1]?.measures[0]?.beatCells.map((c) => c.isContinuation)).toEqual([false, false, false, false]);
  });

  it('tenor and bass on a bass staff, with a rest in one voice while the other sings', () => {
    const s = build(shared('Tenor Bass', vn('1', 'G', 3) + vn('1', 'A', 3) + vn('1', 'B', 3, 8, 'half') + backup(16) + vr('2', 8, 'half') + vn('2', 'G', 2, 8, 'half')));
    expect(pitches(s, 0)).toEqual(['G3', 'A3', 'B3']);
    expect(pitches(s, 1)).toEqual(['G2']);
    const cells = s.parts[1]?.measures[0]?.beatCells ?? [];
    expect(cells.map((c) => c.isRest)).toEqual([true, false, false, false]);
  });

  it('interleaved writing: the voices alternate in document order and are rebuilt in time order', () => {
    // Voice 1 beats 1-2, back up, voice 2 beats 1-2, voice 1 beats 3-4, back up, voice 2 beats 3-4.
    const body = vn('1', 'E', 5) + vn('1', 'F', 5) + backup(8) + vn('2', 'C', 5) + vn('2', 'D', 5) +
      vn('1', 'G', 5) + vn('1', 'A', 5) + backup(8) + vn('2', 'E', 5) + vn('2', 'F', 5);
    const s = build(shared('Soprano Alto', body));
    expect(pitches(s, 0)).toEqual(['E5', 'F5', 'G5', 'A5']);
    expect(pitches(s, 1)).toEqual(['C5', 'D5', 'E5', 'F5']);
  });

  it('a voice written out of time order is placed by onset, not by document order', () => {
    // Voice 2's second half is written first: backup to 0, forward to beat 3, write beats 3-4,
    // then back up to beat 1 and write beats 1-2.
    const body = vn('1', 'G', 5, 16, 'whole') + backup(16) + forward(8) + vn('2', 'E', 5) + vn('2', 'F', 5) + backup(16) + vn('2', 'C', 5) + vn('2', 'D', 5);
    const s = build(shared('Soprano Alto', body));
    expect(pitches(s, 1)).toEqual(['C5', 'D5', 'E5', 'F5']);
  });

  it('a voice that moves the cursor within itself stays contiguous on a shared staff', () => {
    // Voice 1 writes beats 1-2, skips beats 3-4 with <forward>, then backs up to fill them.
    const body = vn('1', 'C', 5) + vn('1', 'D', 5) + forward(8) + backup(8) + vn('1', 'E', 5) + vn('1', 'F', 5) + backup(16) + vn('2', 'A', 4, 16, 'whole');
    const s = build(shared('Soprano Alto', body));
    expect(pitches(s, 0)).toEqual(['C5', 'D5', 'E5', 'F5']);
    expect(pitches(s, 1)).toEqual(['A4']);
  });

  it('voice numbers order the split parts numerically even when voice 2 is written first', () => {
    const s = build(shared('Soprano Alto', vn('2', 'C', 5, 16, 'whole') + backup(16) + vn('1', 'E', 5, 16, 'whole')));
    expect(s.parts.map((p) => p.split?.voice)).toEqual(['1', '2']);
    expect(pitches(s, 0)).toEqual(['E5']);
  });

  it('non-numeric voice names keep first-appearance order', () => {
    const s = build(shared('Soprano Alto', vn('upper', 'E', 5, 16, 'whole') + backup(16) + vn('lower', 'C', 5, 16, 'whole')));
    expect(s.parts.map((p) => p.split?.voice)).toEqual(['upper', 'lower']);
  });

  it('ties and accidentals stay with their own voice across the barline', () => {
    const m1 = vn('1', 'A', 4, 16, 'whole') + backup(16) + vn('2', 'D', 4) + vn('2', 'E', 4) + vn('2', 'F', 4, 8, 'half', '<tie type="start"/>', '1');
    const m2 = vn('1', 'G', 4, 16, 'whole') + backup(16) + vn('2', 'F', 4, 8, 'half', '<tie type="stop"/>', '1') + vn('2', 'D', 4, 8, 'half');
    const s = build(shared('Soprano Alto', m1, m2));
    expect(pitches(s, 1)).toEqual(['D4', 'E4', 'F#4', 'F#4', 'D4']);
    const alto = notesOf(s, 1);
    expect(alto.map((n) => [n.tieStart, n.tieStop])).toEqual([[false, false], [false, false], [true, false], [false, true], [false, false]]);
    expect(notesOf(s, 0).every((n) => !n.tieStart && !n.tieStop)).toBe(true);
    expect(buildTimeline(s).parts[1]?.notes).toHaveLength(4);
  });

  it('lyrics stay attached to the voice that carries them', () => {
    const lyr = (t: string): string => `<lyric number="1"><syllabic>single</syllabic><text>${t}</text></lyric>`;
    const s = build(shared('Soprano Alto', vn('1', 'E', 5, 8, 'half', lyr('Sing')) + vn('1', 'D', 5, 8, 'half', lyr('now')) + backup(16) + vn('2', 'C', 5, 16, 'whole', lyr('Ah'))));
    expect(notesOf(s, 0).map((n) => n.lyrics.map((l) => l.text))).toEqual([['Sing'], ['now']]);
    expect(notesOf(s, 1).map((n) => n.lyrics.map((l) => l.text))).toEqual([['Ah']]);
  });

  it('a unison written once in each voice keeps both notes', () => {
    const s = build(shared('Soprano Alto', vn('1', 'G', 4, 16, 'whole') + backup(16) + vn('2', 'G', 4, 16, 'whole')));
    expect(pitches(s, 0)).toEqual(['G4']);
    expect(pitches(s, 1)).toEqual(['G4']);
  });

  it('a mid-measure key change on a shared staff is rejected (D-043 item 2)', () => {
    const key = '<attributes><key><fifths>2</fifths></key></attributes>';
    const m1 = vn('1', 'E', 5, 8, 'half') + key + vn('1', 'D', 5, 8, 'half') + backup(16) + vn('2', 'C', 5, 16, 'whole');
    const m2 = vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole');
    expect(caught(() => build(shared('Soprano Alto', m1, m2)))).toMatchObject({
      code: 'UNSUPPORTED_NOTATION',
      message: 'A key change in the middle of part P1~1 (Soprano Alto), measure 1 is not supported. Put the key change at the start of a measure.',
    });
  });

  it('a key after the last event of both voices still applies from the next measure', () => {
    const key = '<attributes><key><fifths>2</fifths></key></attributes>';
    const m1 = vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole') + key;
    const m2 = vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole');
    const s = build(shared('Soprano Alto', m1, m2));
    for (const part of s.parts) expect(part.measures.map((m) => m.activeKey.fifths)).toEqual([0, 2]);
  });
});

describe('strict rejection', () => {
  const reject = (xml: string): { code: unknown; message: string } => {
    const e = caught(() => build(xml));
    return { code: (e as { code?: unknown }).code, message: e instanceof Error ? e.message : '' };
  };

  it('three voices', () => {
    const r = reject(shared('Choir', vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole') + backup(16) + vn('3', 'A', 4, 16, 'whole')));
    expect(r).toEqual({ code: 'UNSUPPORTED_VOICE_STRUCTURE', message: 'A third voice ("3") was found in part P1 (Choir), measure 1. At most two voices per staff are supported.' });
  });

  it('more than one staff in a part, a note on staff 2, and a forward on staff 2', () => {
    const staves = '<attributes><staves>2</staves></attributes>';
    expect(reject(shared('Piano', staves + vn('1', 'C', 5, 16, 'whole'))).code).toBe('UNSUPPORTED_NOTATION');
    expect(reject(shared('Choir', vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'C', 3, 16, 'whole', '<staff>2</staff>'))).code).toBe('UNSUPPORTED_NOTATION');
    expect(reject(shared('Choir', vn('1', 'C', 5, 16, 'whole') + backup(16) + '<forward><duration>16</duration><staff>2</staff></forward>')).code).toBe('UNSUPPORTED_NOTATION');
  });

  it('a chord inside a voice', () => {
    const chord = '<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>';
    expect(reject(shared('Soprano Alto', vn('1', 'C', 5, 16, 'whole') + chord + backup(16) + vn('2', 'A', 4, 16, 'whole'))).code).toBe('UNSUPPORTED_CHORD');
  });

  it('a unison shared by both voices but written only once leaves the other voice empty', () => {
    const r = reject(shared('Soprano Alto', vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4, 16, 'whole'), vn('1', 'G', 4, 16, 'whole')));
    expect(r).toEqual({
      code: 'UNSUPPORTED_VOICE_STRUCTURE',
      message: 'Voice 2 in part P1 (Soprano Alto), measure 2 has no notes or rests, but voice 1 does. Both voices must fill every measure.',
    });
  });

  it('a gap in a voice (hidden rest written as <forward>)', () => {
    const r = reject(shared('Soprano Alto', vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4, 8, 'half') + forward(8)));
    expect(r.code).toBe('UNSUPPORTED_VOICE_STRUCTURE');
    // Voice 2 is 8 ticks long and voice 1 is 16: reported as unequal lengths.
    expect(r.message).toBe('The two voices in part P1 (Soprano Alto), measure 1 have different lengths (16 and 8 ticks). Both voices must fill the measure.');
    const inner = reject(shared('Soprano Alto', vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4) + forward(4) + vn('2', 'B', 4, 8, 'half')));
    expect(inner.message).toBe('Voice 2 in part P1 (Soprano Alto), measure 1 has a 4-tick gap with no note or rest, so its timing cannot be rebuilt.');
  });

  it('overlapping notes in one voice', () => {
    const r = reject(shared('Soprano Alto', vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4, 16, 'whole') + backup(8) + vn('2', 'B', 4, 8, 'half')));
    expect(r).toEqual({
      code: 'UNSUPPORTED_VOICE_STRUCTURE',
      message: 'Voice 2 in part P1 (Soprano Alto), measure 1 has notes or rests that overlap in time, so its timing cannot be rebuilt.',
    });
  });

  it('unequal voice lengths, also in a pickup (implicit) measure', () => {
    const r = reject(shared('Soprano Alto', vn('1') + vn('1') + vn('1') + vn('1') + backup(16) + vn('2') + vn('2') + vn('2')));
    expect(r.message).toBe('The two voices in part P1 (Soprano Alto), measure 1 have different lengths (16 and 12 ticks). Both voices must fill the measure.');
    const pickup = scoreXml({
      list: scorePartXml('P1', 'Soprano Alto'),
      parts: partXml('P1', measureXml('0', ATTRS + vn('1') + backup(4) + vn('2') + vn('2'), ' implicit="yes"')),
    });
    expect(reject(pickup).message).toMatch(/different lengths \(4 and 8 ticks\)/);
  });

  it('a backup before the start of the measure, and a backup with no duration', () => {
    expect(reject(shared('Soprano Alto', vn('1') + backup(8))).message).toBe(
      'A <backup> in part P1 (Soprano Alto), measure 1 moves before the start of the measure, so the voices cannot be timed.',
    );
    expect(reject(shared('Soprano Alto', vn('1') + '<backup><duration>x</duration></backup>')).message).toMatch(/missing or invalid duration/);
  });

  it('an incorrect measure duration is reported for the split part, by id', () => {
    const r = reject(shared('Soprano Alto', vn('1') + vn('1') + vn('1') + backup(12) + vn('2') + vn('2') + vn('2')));
    expect(r.code).toBe('MEASURE_DURATION_MISMATCH');
    expect(r.message).toBe('part P1~1 (Soprano Alto), measure 1 has 12 ticks but its time signature needs 16.');
  });

  it('nothing is partially imported: the pipeline returns only the error', async () => {
    const result = await runImportPipeline(new File([shared('Choir', vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole') + backup(16) + vn('3', 'A', 4, 16, 'whole'))], 'c.musicxml'));
    expect(result.ok).toBe(false);
    expect(Object.keys(result).sort()).toEqual(['error', 'ok']);
  });
});

describe('SATB identification never guesses for split voices', () => {
  const twoVoices = (id = 'P1'): string =>
    partXml(id, measureXml('1', ATTRS + vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole')));
  const oneVoice = (id: string): string => partXml(id, measureXml('1', ATTRS + vn('1', 'C', 4, 16, 'whole')));

  it('a part named for one role ("Soprano") that holds two voices: neither voice is labelled Soprano', () => {
    const s = build(scoreXml({ list: scorePartXml('P1', 'Soprano', 'S'), parts: twoVoices() }));
    expect(s.parts.map((p) => p.voice)).toEqual([null, null]);
  });

  it('two unnamed shared staves give four parts that are not assigned S, A, T, B by position', () => {
    const s = build(scoreXml({ list: scorePartXml('P1') + scorePartXml('P2'), parts: twoVoices('P1') + twoVoices('P2') }));
    expect(s.parts).toHaveLength(4);
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
    const view = buildScoreView(s, solfaForScore(s), DEFAULT_CONVENTIONS);
    expect(view.summary.parts.map((p) => p.name)).toEqual(['Staff 1, voice 1', 'Staff 1, voice 2', 'Staff 2, voice 1', 'Staff 2, voice 2']);
  });

  it('named single-voice parts keep their roles next to a split staff', () => {
    const s = build(scoreXml({
      list: scorePartXml('P1', 'Soprano') + scorePartXml('P2', 'Alto') + scorePartXml('P3', 'Tenor Bass'),
      parts: oneVoice('P1') + oneVoice('P2') + twoVoices('P3'),
    }));
    expect(s.parts.map((p) => [p.id, p.voice])).toEqual([['P1', 'Soprano'], ['P2', 'Alto'], ['P3~1', null], ['P3~2', null]]);
  });

  it('four unnamed single-voice parts are not assigned S, A, T, B by order (D-043 item 1)', () => {
    const s = build(scoreXml({
      list: scorePartXml('P1') + scorePartXml('P2') + scorePartXml('P3') + scorePartXml('P4'),
      parts: oneVoice('P1') + oneVoice('P2') + oneVoice('P3') + oneVoice('P4'),
    }));
    expect(s.parts.map((p) => p.voice)).toEqual([null, null, null, null]);
    expect(s.parts.every((p) => p.split === null)).toBe(true);
  });
});

describe('raw output', () => {
  it('split parts are plain single-voice RawParts that survive a JSON round trip', () => {
    const raw = parseMusicXml(shared('Soprano Alto', vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole')));
    expect(JSON.parse(JSON.stringify(raw))).toEqual(raw);
    for (const p of raw.parts) {
      const voices = new Set(p.measures.flatMap((m) => m.events.map((e) => e.voice)));
      expect(voices.size).toBe(1);
      expect((p.measures[0]?.events[0] as RawNote).isChord).toBe(false);
    }
  });

  it('a message for every rejection fits 200 characters with the longest part label', () => {
    const id = 'P'.repeat(30);
    const name = 'N'.repeat(30);
    const big = '9'.repeat(20);
    const cases = [
      vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4) + forward(4) + vn('2', 'B', 4, 8, 'half'),
      vn('1', 'C', 5, 16, 'whole') + backup(16) + vn('2', 'A', 4, 16, 'whole') + backup(8) + vn('2', 'B', 4, 8, 'half'),
      vn('1') + vn('1') + vn('1') + vn('1') + backup(16) + vn('2') + vn('2') + vn('2'),
      vn('1') + backup(8),
      vn('1', 'E', 5, 16, 'whole') + backup(16) + vn('2', 'C', 5, 16, 'whole') + backup(16) + vn('3', 'A', 4, 16, 'whole'),
    ];
    for (const body of cases) {
      const xml = scoreXml({ list: scorePartXml(id, name), parts: partXml(id, measureXml(big, ATTRS + body)) });
      const m = msg(() => parseMusicXml(xml));
      expect(m.length).toBeGreaterThan(0);
      expect(m.length).toBeLessThanOrEqual(200);
      expect(m).not.toContain('…');
    }
  });
});
