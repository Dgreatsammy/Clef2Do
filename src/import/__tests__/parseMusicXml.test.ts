// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { ATTRS, measureXml, noteXml, partXml, restXml, scorePartXml, scoreXml, simpleMeasure, singlePart } from './musicXmlBuilders.ts';
import type { RawMeasure, RawNote } from '../types.ts';

function firstMeasure(xml: string): RawMeasure {
  const m = parseMusicXml(xml).parts[0]?.measures[0];
  if (m === undefined) throw new Error('no measure');
  return m;
}

function firstNote(xml: string): RawNote {
  const e = firstMeasure(xml).events[0];
  if (e === undefined || e.kind !== 'note') throw new Error('no note');
  return e;
}

function msg(fn: () => unknown): string {
  const e = caught(fn);
  return e instanceof Error ? e.message : '';
}

const one = (body: string, number: string | null = '1'): string => singlePart(measureXml(number, ATTRS + body));

describe('parseMusicXml: structure', () => {
  it('parses parts, measures, pitch, rests and attributes', () => {
    const xml = singlePart(
      measureXml('1', '<attributes><divisions>2</divisions><key><fifths>-1</fifths><mode>major</mode></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>' +
        '<note><pitch><step>B</step><alter>-1</alter><octave>3</octave></pitch><duration>2</duration><type>quarter</type><dot/></note>' + restXml('', 4, 'half')),
    );
    const r = parseMusicXml(xml);
    expect(r.parts).toHaveLength(1);
    expect(r.parts[0]).toMatchObject({ id: 'P1', name: 'Soprano', abbreviation: 'S.' });
    expect(r.parts[0]?.measures[0]).toStrictEqual({
      number: '1',
      implicit: false,
      divisions: 2,
      keys: [{ fifths: -1, mode: 'major', measureNumber: '1', eventIndex: 0 }],
      times: [{ beats: 3, beatType: 4, measureNumber: '1', eventIndex: 0 }],
      events: [
        { kind: 'note', pitch: { step: 'B', alter: -1, octave: 3 }, duration: 2, durationType: 'quarter', dotCount: 1, tieStart: false, tieStop: false, isChord: false, voice: '1', lyrics: [] },
        { kind: 'rest', duration: 4, durationType: 'half', dotCount: 0, voice: '1' },
      ],
    });
  });

  it('missing part-name and abbreviation become empty strings; parts follow score-part order', () => {
    const xml = scoreXml({
      list: scorePartXml('B') + scorePartXml('A', 'Alto', 'A.'),
      parts: partXml('A', simpleMeasure()) + partXml('B', simpleMeasure()),
    });
    const r = parseMusicXml(xml);
    expect(r.parts.map((p) => p.id)).toEqual(['B', 'A']);
    expect(r.parts[0]).toMatchObject({ name: '', abbreviation: '' });
  });

  it('decimal alter is recorded as parsed; absent alter is 0', () => {
    expect(firstNote(one('<note><pitch><step>C</step><alter>0.5</alter><octave>4</octave></pitch><duration>4</duration></note>')).pitch.alter).toBe(0.5);
    expect(firstNote(one(noteXml())).pitch.alter).toBe(0);
  });

  it('typeless rest keeps durationType null', () => {
    const e = firstMeasure(one('<note><rest measure="yes"/><duration>4</duration></note>')).events[0];
    // D-069: the measure="yes" attribute is recorded.
    expect(e).toStrictEqual({ kind: 'rest', duration: 4, durationType: null, dotCount: 0, voice: '1', measureRest: true });
    const plain = firstMeasure(one('<note><rest/><duration>4</duration></note>')).events[0];
    expect(plain).toStrictEqual({ kind: 'rest', duration: 4, durationType: null, dotCount: 0, voice: '1' });
    const no = firstMeasure(one('<note><rest measure="no"/><duration>4</duration></note>')).events[0];
    expect(no).toStrictEqual({ kind: 'rest', duration: 4, durationType: null, dotCount: 0, voice: '1' });
  });

  it('records both ties', () => {
    const n = firstNote(one(noteXml('<tie type="stop"/><tie type="start"/>')));
    expect(n.tieStart).toBe(true);
    expect(n.tieStop).toBe(true);
    expect(firstNote(one(noteXml())).tieStart).toBe(false);
  });

  it('records implicit and per-measure divisions (null when absent)', () => {
    const xml = singlePart(
      measureXml('0', ATTRS + noteXml(), ' implicit="yes"') + measureXml('1', '<attributes><divisions>8</divisions></attributes>' + noteXml()) + measureXml('2', noteXml()),
    );
    const ms = parseMusicXml(xml).parts[0]?.measures ?? [];
    expect(ms.map((m) => m.implicit)).toEqual([true, false, false]);
    expect(ms.map((m) => m.divisions)).toEqual([4, 8, null]);
  });

  it('last divisions before the first event wins', () => {
    const xml = singlePart(measureXml('1', '<attributes><divisions>2</divisions></attributes><attributes><divisions>4</divisions></attributes>' + noteXml()));
    expect(firstMeasure(xml).divisions).toBe(4);
  });

  it('skips unknown children of measure, attributes and note without losing siblings', () => {
    const xml = singlePart(
      measureXml(
        '1',
        '<print new-system="yes"/><direction><direction-type><words>x</words></direction-type></direction>' +
          '<attributes><divisions>1</divisions><clef><sign>G</sign></clef><foo-unknown><bar>1</bar></foo-unknown><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
          '<harmony><root><root-step>C</root-step></root></harmony><barline><bar-style>light-heavy</bar-style></barline><sound tempo="90"/>' +
          '<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><stem>up</stem><notations><slur type="start"/></notations><beam>begin</beam><type>quarter</type></note>' +
          noteXml('', 'E'),
      ),
    );
    const m = firstMeasure(xml);
    expect(m.divisions).toBe(1);
    expect(m.times).toHaveLength(1);
    expect(m.events).toHaveLength(2);
    expect(firstNote(xml).durationType).toBe('quarter');
  });

  it('nested elements are not mistaken for structural ones', () => {
    // <duration> nested inside <notations> must not satisfy the note's own duration.
    const e = caught(() => parseMusicXml(one('<note><pitch><step>C</step><octave>4</octave></pitch><notations><duration>4</duration></notations></note>')));
    expect(e).toMatchObject({ code: 'UNSUPPORTED_NOTE_DURATION' });
  });
});

describe('parseMusicXml: measure numbers', () => {
  it('keeps the attribute verbatim, including "X1"', () => {
    const xml = singlePart(simpleMeasure('X1') + simpleMeasure('12', false));
    expect(parseMusicXml(xml).parts[0]?.measures.map((m) => m.number)).toEqual(['X1', '12']);
  });

  it('missing or empty number becomes "#" plus 1-based position', () => {
    const xml = singlePart(simpleMeasure('1') + simpleMeasure(null, false) + simpleMeasure('', false));
    expect(parseMusicXml(xml).parts[0]?.measures.map((m) => m.number)).toEqual(['1', '#2', '#3']);
  });
});

describe('parseMusicXml: key and time', () => {
  it('mode defaults to "unknown"; other modes are verbatim; cancel is ignored', () => {
    const k = (inner: string): RawMeasure => firstMeasure(singlePart(measureXml('1', `<attributes><divisions>1</divisions><key>${inner}</key></attributes>` + noteXml())));
    expect(k('<cancel>1</cancel><fifths>2</fifths>').keys[0]).toMatchObject({ fifths: 2, mode: 'unknown' });
    expect(k('<fifths>0</fifths><mode>dorian</mode>').keys[0]).toMatchObject({ mode: 'dorian' });
    expect(k('<fifths>-3</fifths><mode>minor</mode>').keys[0]).toMatchObject({ fifths: -3, mode: 'minor' });
  });

  it('a mid-measure key is recorded with eventIndex > 0', () => {
    const xml = one(noteXml() + noteXml() + '<attributes><key><fifths>1</fifths></key></attributes>' + noteXml());
    expect(firstMeasure(xml).keys).toStrictEqual([{ fifths: 1, mode: 'unknown', measureNumber: '1', eventIndex: 2 }]);
  });

  it('rejects out-of-range, non-integer and missing fifths with UNSUPPORTED_NOTATION', () => {
    for (const inner of ['<fifths>8</fifths>', '<fifths>-8</fifths>', '<fifths>1.5</fifths>', '<fifths>x</fifths>', '<key-step>C</key-step><key-alter>1</key-alter>', '']) {
      const xml = singlePart(measureXml('3', `<attributes><divisions>1</divisions><key>${inner}</key></attributes>` + noteXml()));
      const e = caught(() => parseMusicXml(xml));
      expect(e).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
      expect(msg(() => parseMusicXml(xml))).toContain('P1');
      expect(msg(() => parseMusicXml(xml))).toContain('measure 3');
    }
  });

  it('time children are null when missing or non-numeric', () => {
    const t = (inner: string): RawMeasure => firstMeasure(singlePart(measureXml('1', `<attributes><divisions>1</divisions><time>${inner}</time></attributes>` + noteXml())));
    expect(t('<beats>3</beats>').times[0]).toMatchObject({ beats: 3, beatType: null });
    expect(t('<beat-type>8</beat-type>').times[0]).toMatchObject({ beats: null, beatType: 8 });
    // D5: an additive or composite meter that can be read gives its whole length and its beat groups; one that cannot stays null.
    expect(t('<beats>3+2</beats><beat-type>8</beat-type>').times[0]).toMatchObject({ beats: 5, beatType: 8, additive: { groups: [3, 2], label: '3+2/8' } });
    expect(t('<beats>3+x</beats><beat-type>8</beat-type>').times[0]).toMatchObject({ beats: null, beatType: null, unsupportedMeter: { kind: 'additive' } });
    expect(t('<senza-misura/>').times[0]).toMatchObject({ beats: null, beatType: null });
    expect(t('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>4</beat-type>').times[0]).toMatchObject({ beats: 5, beatType: 4, additive: { groups: [1, 1, 1, 1, 1] } });
    expect(t('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>x</beat-type>').times[0]).toMatchObject({ beats: null, beatType: null, unsupportedMeter: { kind: 'mixed' } });
  });

  it('time after the first event -> UNSUPPORTED_NOTATION', () => {
    const xml = one(noteXml() + '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>');
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(msg(() => parseMusicXml(xml))).toContain('measure 1');
  });

  it('divisions after the first event -> UNSUPPORTED_NOTATION', () => {
    const xml = one(noteXml() + '<attributes><divisions>2</divisions></attributes>');
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
  });

  it('non-positive or non-integer divisions -> SCORE_BUILD_ERROR', () => {
    for (const d of ['0', '-1', '1.5', 'x', '']) {
      const xml = singlePart(measureXml('1', `<attributes><divisions>${d}</divisions></attributes>` + noteXml()));
      expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
    }
  });

  it('staves 0 or negative -> UNSUPPORTED_NOTATION', () => {
    for (const n of ['0', '-1']) {
      const xml = singlePart(measureXml('1', `<attributes><divisions>1</divisions><staves>${n}</staves></attributes>` + noteXml()));
      expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    }
  });

  it('staves above the supported maximum -> UNSUPPORTED_NOTATION; 1 and 2 are fine', () => {
    const s = (n: string): string => singlePart(measureXml('1', `<attributes><divisions>1</divisions><staves>${n}</staves></attributes>` + noteXml()));
    expect(caught(() => parseMusicXml(s('3')))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(parseMusicXml(s('1')).parts).toHaveLength(1);
    expect(parseMusicXml(s('2')).parts).toHaveLength(1);
  });
});

describe('parseMusicXml: transpose (M1)', () => {
  const t = (inner: string): string => singlePart(measureXml('4', `<attributes><divisions>1</divisions>${inner}</attributes>` + noteXml()));

  // D-050: a non-zero transposition is now read (the old rejection was the M1 stop-gap). What stays
  // rejected is metadata that cannot be represented: inconsistent steps, <double>, a mid-score change.
  it('reads a non-zero chromatic, diatonic and octave-change into the part', () => {
    const p = parseMusicXml(t('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>')).parts[0];
    expect(p?.transpose).toEqual({ diatonic: -1, chromatic: -2, octaveChange: -1 });
  });

  it('rejects a diatonic that does not match the chromatic, and a missing or non-numeric chromatic', () => {
    expect(caught(() => parseMusicXml(t('<transpose><diatonic>1</diatonic><chromatic>0</chromatic></transpose>')))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(caught(() => parseMusicXml(t('<transpose><chromatic>x</chromatic></transpose>')))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(caught(() => parseMusicXml(t('<transpose><chromatic></chromatic></transpose>')))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(caught(() => parseMusicXml(t('<transpose><octave-change>-1</octave-change></transpose>')))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
  });

  it('checks every transpose element (per-staff numbers)', () => {
    const inner = '<transpose number="1"><chromatic>0</chromatic></transpose><transpose number="2"><chromatic>2</chromatic></transpose>';
    expect(caught(() => parseMusicXml(t(inner)))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
  });

  it('accepts chromatic 0 with octave-change or diatonic 0, and records no transposition for all zeros', () => {
    const octave = parseMusicXml(t('<transpose><chromatic>0</chromatic><octave-change>1</octave-change></transpose>')).parts[0];
    expect(octave?.transpose).toEqual({ diatonic: null, chromatic: 0, octaveChange: 1 });
    const zero = parseMusicXml(t('<transpose><diatonic>0</diatonic><chromatic>0</chromatic></transpose>')).parts[0];
    expect(zero?.transpose).toBeUndefined();
  });
});

describe('parseMusicXml: nested decoys are not structural (L2)', () => {
  const decoys = '<chord/><grace/><voice>2</voice><staff>2</staff><cue/><key><fifths>5</fifths></key><time><beats>7</beats><beat-type>8</beat-type></time><backup><duration>4</duration></backup><forward><duration>4</duration></forward>';

  it('inside <notations> of a note', () => {
    const xml = one(`<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations>${decoys}</notations></note>` + noteXml());
    const m = firstMeasure(xml);
    expect(m.events).toHaveLength(2);
    expect(m.keys).toEqual([]);
    expect(m.times).toHaveLength(1);
    expect(firstNote(xml)).toMatchObject({ isChord: false, voice: '1', pitch: { step: 'D' } });
  });

  it('inside <direction>/<direction-type> and other non-structural containers', () => {
    const xml = one(
      `<direction><direction-type><words>x</words>${decoys}</direction-type>${decoys}</direction>` +
        `<harmony>${decoys}</harmony><barline>${decoys}</barline><print>${decoys}</print>` +
        noteXml() + noteXml(),
    );
    const m = firstMeasure(xml);
    expect(m.events).toHaveLength(2);
    expect(m.keys).toEqual([]);
    expect(m.times).toHaveLength(1);
    expect(m.times[0]).toMatchObject({ beats: 4, beatType: 4 });
  });

  it('inside <lyric> and <attributes> sub-containers', () => {
    const xml = singlePart(
      measureXml('1', `<attributes><divisions>4</divisions><clef>${decoys}</clef><time><beats>4</beats><beat-type>4</beat-type></time></attributes>` + noteXml(`<lyric><text>la</text><extend>${decoys}</extend></lyric>`)),
    );
    const m = firstMeasure(xml);
    expect(m.keys).toEqual([]);
    expect(m.times[0]).toMatchObject({ beats: 4, beatType: 4 });
    expect(m.events).toHaveLength(1);
  });
});

describe('parseMusicXml: note rejections', () => {
  const cases: [string, string, string][] = [
    ['chord', noteXml('<chord/>'), 'UNSUPPORTED_CHORD'],
    ['missing duration', '<note><pitch><step>C</step><octave>4</octave></pitch><type>quarter</type></note>', 'UNSUPPORTED_NOTE_DURATION'],
    ['non-numeric duration', '<note><pitch><step>C</step><octave>4</octave></pitch><duration>abc</duration></note>', 'UNSUPPORTED_NOTE_DURATION'],
    ['fractional duration', '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1.5</duration></note>', 'UNSUPPORTED_NOTE_DURATION'],
    ['zero duration', '<note><pitch><step>C</step><octave>4</octave></pitch><duration>0</duration></note>', 'UNSUPPORTED_NOTE_DURATION'],
    ['unpitched', '<note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>4</duration></note>', 'UNSUPPORTED_NOTATION'],
    ['no pitch or rest', '<note><duration>4</duration></note>', 'UNSUPPORTED_NOTATION'],
    ['staff 2', noteXml('<staff>2</staff>'), 'UNSUPPORTED_NOTATION'],
    ['backup before the start of the measure', '<backup><duration>4</duration></backup>', 'UNSUPPORTED_VOICE_STRUCTURE'],
    ['forward that leaves a gap', '<forward><duration>4</duration></forward>' + noteXml(), 'UNSUPPORTED_VOICE_STRUCTURE'],
    ['backup without a duration', noteXml() + '<backup/>', 'UNSUPPORTED_VOICE_STRUCTURE'],
    ['forward on staff 2', '<forward><duration>4</duration><staff>2</staff></forward>', 'UNSUPPORTED_NOTATION'],
    ['bad lyric number', noteXml('<lyric number="verse1"><text>a</text></lyric>'), 'UNSUPPORTED_NOTATION'],
    ['negative lyric number', noteXml('<lyric number="-1"><text>a</text></lyric>'), 'UNSUPPORTED_NOTATION'],
  ];
  for (const [name, body, code] of cases) {
    it(`${name} -> ${code}, naming part and measure`, () => {
      const xml = singlePart(simpleMeasure('1') + measureXml('X7', body));
      expect(caught(() => parseMusicXml(xml))).toMatchObject({ code });
      const m = msg(() => parseMusicXml(xml));
      expect(m).toContain('P1');
      expect(m).toContain('Soprano');
      expect(m).toContain('measure X7');
      expect(m.length).toBeLessThanOrEqual(200);
    });
  }

  it('staff 1 is accepted', () => {
    expect(firstMeasure(one(noteXml('<staff>1</staff>'))).events).toHaveLength(1);
  });

  it('a fifth distinct voice is rejected at the first note that introduces it (D-044: at most four)', () => {
    const v = (n: string): string => noteXml(`<voice>${n}</voice>`);
    const xml = singlePart(measureXml('1', ATTRS + v('1') + v('1')) + measureXml('2', v('2')) + measureXml('3', v('3')) + measureXml('4', v('4')) + measureXml('5', v('5')));
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_VOICE_STRUCTURE' });
    expect(msg(() => parseMusicXml(xml))).toBe(
      'A fifth voice ("5") was found in part P1 (Soprano), measure 5. At most 4 voices per staff are supported.',
    );
  });

  it('a rest in a second voice written after the first voice, without a backup, keeps its onset (D-044)', () => {
    const raw = parseMusicXml(one(noteXml() + restXml('<voice>2</voice>')));
    expect(raw.parts.map((p) => p.id)).toEqual(['P1~1', 'P1~2']);
    const shape = (p: number): unknown[] =>
      (raw.parts[p]?.measures[0]?.events ?? []).map((e) => [e.kind, e.duration, e.kind === 'rest' && e.implied === true]);
    // Voice 2 writes nothing for the first 4 ticks while voice 1 sings: unresolved, then its own rest.
    expect(shape(1)).toEqual([['unresolved', 4, false], ['rest', 4, false]]);
    // Voice 1 is completed to the same length; voice 2 rests there, so the staff is silent: an implied rest.
    expect(shape(0)).toEqual([['note', 4, false], ['rest', 4, true]]);
  });

  it('voice is trimmed and a part using only voice "2" is accepted; absent voice is "1"', () => {
    expect(firstNote(one(noteXml('<voice> 2 </voice>'))).voice).toBe('2');
    expect(firstNote(one(noteXml())).voice).toBe('1');
    expect(firstNote(one(noteXml('<voice>  </voice>'))).voice).toBe('1');
  });
});

describe('parseMusicXml: precedence', () => {
  it('within a part the earlier offending element is reported', () => {
    const xml = singlePart(simpleMeasure('1') + measureXml('2', noteXml('<chord/>') + '<backup><duration>1</duration></backup>') + measureXml('3', noteXml('<cue/>')));
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_CHORD' });
    expect(msg(() => parseMusicXml(xml))).toContain('measure 2');
  });

  it('within a measure document order decides, not code priority', () => {
    const xml = singlePart(measureXml('1', ATTRS + '<backup><duration>1</duration></backup>' + noteXml('<chord/>')));
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_VOICE_STRUCTURE' });
    const later = singlePart(measureXml('1', ATTRS + noteXml('<chord/>') + '<backup><duration>8</duration></backup>'));
    expect(caught(() => parseMusicXml(later))).toMatchObject({ code: 'UNSUPPORTED_CHORD' });
  });

  it('a valid cursor move does not hide a later chord', () => {
    const xml = singlePart(measureXml('1', ATTRS + noteXml() + '<backup><duration>4</duration></backup><forward><duration>4</duration></forward>' + noteXml('<chord/>')));
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_CHORD' });
  });

  it('across parts the first part in part-list order is reported', () => {
    const xml = scoreXml({
      list: scorePartXml('P2', 'Alto') + scorePartXml('P1', 'Soprano'),
      parts: partXml('P1', measureXml('1', ATTRS + noteXml('<chord/>'))) + partXml('P2', measureXml('1', ATTRS + noteXml('<staff>2</staff>'))),
    });
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'UNSUPPORTED_NOTATION' });
    expect(msg(() => parseMusicXml(xml))).toContain('P2');
  });

  it('voice tracking is per part', () => {
    const xml = scoreXml({
      list: scorePartXml('P1', 'S') + scorePartXml('P2', 'A'),
      parts: partXml('P1', measureXml('1', ATTRS + noteXml('<voice>1</voice>'))) + partXml('P2', measureXml('1', ATTRS + noteXml('<voice>2</voice>'))),
    });
    expect(parseMusicXml(xml).parts).toHaveLength(2);
  });
});

describe('parseMusicXml: part-list mismatches', () => {
  it('part without score-part -> XML_NOT_MUSICXML naming the id', () => {
    const xml = scoreXml({ list: scorePartXml('P1', 'S'), parts: partXml('P1', simpleMeasure()) + partXml('P9', simpleMeasure()) });
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'XML_NOT_MUSICXML' });
    expect(msg(() => parseMusicXml(xml))).toContain('P9');
  });

  it('score-part without part -> XML_NOT_MUSICXML naming the id', () => {
    const xml = scoreXml({ list: scorePartXml('P1', 'S') + scorePartXml('P2', 'A'), parts: partXml('P1', simpleMeasure()) });
    expect(caught(() => parseMusicXml(xml))).toMatchObject({ code: 'XML_NOT_MUSICXML' });
    expect(msg(() => parseMusicXml(xml))).toContain('P2');
  });

  it('empty part-list -> XML_NOT_MUSICXML', () => {
    expect(caught(() => parseMusicXml(scoreXml({ list: '', parts: '' })))).toMatchObject({ code: 'XML_NOT_MUSICXML' });
  });
});

describe('parseMusicXml: lyrics', () => {
  const lyric = (inner: string, attrs = ''): string => noteXml(`<lyric${attrs}>${inner}</lyric>`);

  it('records a simple syllable with default syllabic and verse', () => {
    expect(firstNote(one(lyric('<text>La</text>'))).lyrics).toStrictEqual([{ syllabic: 'single', text: 'La', verse: 1 }]);
  });

  it('joins text segments with elision text, or U+203F when empty or absent', () => {
    expect(firstNote(one(lyric('<syllabic>single</syllabic><text>a</text><elision>_</elision><text>b</text>'))).lyrics[0]?.text).toBe('a_b');
    expect(firstNote(one(lyric('<text>a</text><elision/><text>b</text>'))).lyrics[0]?.text).toBe('a\u203Fb');
    expect(firstNote(one(lyric('<text>a</text><text>b</text><text>c</text>'))).lyrics[0]?.text).toBe('a\u203Fb\u203Fc');
  });

  it('takes syllabic from the last <syllabic>', () => {
    expect(firstNote(one(lyric('<syllabic>end</syllabic><text>a</text><elision/><syllabic>begin</syllabic><text>b</text>'))).lyrics[0]?.syllabic).toBe('begin');
    expect(firstNote(one(lyric('<syllabic>middle</syllabic><text>a</text>'))).lyrics[0]?.syllabic).toBe('middle');
  });

  it('reads verse numbers and keeps several verses in order', () => {
    const n = firstNote(one(noteXml('<lyric number="2"><text>two</text></lyric><lyric number="1"><text>one</text></lyric>')));
    expect(n.lyrics.map((l) => [l.verse, l.text])).toEqual([[2, 'two'], [1, 'one']]);
  });

  it('does not record lyrics without non-empty text', () => {
    expect(firstNote(one(lyric('<extend/>'))).lyrics).toHaveLength(0);
    expect(firstNote(one(lyric('<syllabic>end</syllabic><text>  </text>'))).lyrics).toHaveLength(0);
    expect(firstNote(one(lyric('<humming/>', ' number="x"'))).lyrics).toHaveLength(0);
  });

  it('rests carry no lyrics', () => {
    const e = firstMeasure(one(restXml('<lyric><text>x</text></lyric>'))).events[0];
    expect(e).toStrictEqual({ kind: 'rest', duration: 4, durationType: 'quarter', dotCount: 0, voice: '1' });
  });
});

describe('parseMusicXml: title', () => {
  const withHead = (head: string): string => singlePart(simpleMeasure(), head);

  it('joins a work-title and a different movement-title (D-074), trimmed', () => {
    expect(parseMusicXml(withHead('<work><work-title>  Ode  </work-title></work><movement-title>Move</movement-title>')).title).toBe('Ode: Move');
    expect(parseMusicXml(withHead('<work><work-title>  Ode  </work-title></work>')).title).toBe('Ode');
  });

  it('falls back to movement-title, also when work-title is blank', () => {
    expect(parseMusicXml(withHead('<movement-title> Move </movement-title>')).title).toBe('Move');
    expect(parseMusicXml(withHead('<work><work-title>   </work-title></work><movement-title>Move</movement-title>')).title).toBe('Move');
  });

  it('is null when absent or blank; credit-words is not used', () => {
    expect(parseMusicXml(withHead('')).title).toBeNull();
    expect(parseMusicXml(withHead('<movement-title>  </movement-title>')).title).toBeNull();
    expect(parseMusicXml(withHead('<credit><credit-words>Hymn</credit-words></credit>')).title).toBeNull();
  });
});

describe('parseMusicXml: documents and output', () => {
  it('non-partwise or malformed documents are rejected', () => {
    expect(caught(() => parseMusicXml('<foo/>'))).toMatchObject({ code: 'XML_NOT_MUSICXML' });
    expect(caught(() => parseMusicXml('<score-timewise/>'))).toMatchObject({ code: 'XML_TIMEWISE_UNSUPPORTED' });
    expect(caught(() => parseMusicXml('<score-partwise><part></score-partwise>'))).toMatchObject({ code: 'XML_MALFORMED' });
  });

  it('round-trips through JSON unchanged', () => {
    const xml = singlePart(
      measureXml('1', ATTRS + '<attributes><key><fifths>2</fifths></key></attributes>' + noteXml('<tie type="start"/><lyric><text>a</text></lyric>') + restXml()) + simpleMeasure('#x', false),
      '<work><work-title>T</work-title></work>',
    );
    const r = parseMusicXml(xml);
    expect(JSON.parse(JSON.stringify(r))).toStrictEqual(r);
  });

  it('source contains no descendant-search APIs', async () => {
    const spec = 'node:fs';
    const fs: unknown = await import(/* @vite-ignore */ spec);
    const read = (fs as { readFileSync?: (p: string, enc: string) => string }).readFileSync;
    // Vitest runs on Node, so node:fs must exist; a missing readFileSync is a real problem.
    if (typeof read !== 'function') throw new Error('node:fs.readFileSync is unavailable in the test environment');
    const src = read(`${(import.meta as ImportMeta & { dirname: string }).dirname}/../parseMusicXml.ts`, 'utf8');
    for (const api of ['getElementsByTagName', 'getElementsByTagNameNS', 'querySelector', 'querySelectorAll']) {
      expect(src).not.toContain(api);
    }
    expect(src).toContain('localName');
  });
});

describe('parseMusicXml -> buildScore (SATB contract)', () => {
  it('builds four parts with voices S/A/T/B and the right measure counts', () => {
    const names: [string, string, string][] = [['P1', 'Soprano', 'S.'], ['P2', 'Alto', 'A.'], ['P3', 'Tenor', 'T.'], ['P4', 'Bass', 'B.']];
    const xml = scoreXml({
      head: '<work><work-title>Four</work-title></work>',
      list: names.map(([id, n, a]) => scorePartXml(id, n, a)).join(''),
      parts: names
        .map(([id]) => partXml(id, measureXml('1', '<attributes><divisions>4</divisions><key><fifths>1</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' + noteXml('<lyric><syllabic>single</syllabic><text>la</text></lyric>') + noteXml() + noteXml() + noteXml()) + simpleMeasure('2', false) + simpleMeasure('3', false)))
        .join(''),
    });
    const score = buildScore(parseMusicXml(xml));
    expect(score.title).toBe('Four');
    expect(score.parts).toHaveLength(4);
    expect(score.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(score.parts.map((p) => p.measures.length)).toEqual([3, 3, 3, 3]);
    expect(score.parts[0]?.measures[2]?.activeKey).toEqual({ fifths: 1, mode: 'major' });
  });

  it('a key after the last note reaches the next measure through buildScore', () => {
    const xml = singlePart(
      measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + noteXml() + '<attributes><key><fifths>2</fifths></key></attributes>') + simpleMeasure('2', false),
    );
    const m = buildScore(parseMusicXml(xml)).parts[0]?.measures ?? [];
    expect(m[0]?.activeKey.fifths).toBe(0);
    expect(m[1]?.activeKey.fifths).toBe(2);
  });

  it('a key change between notes of a measure is rejected through buildScore (D-043 item 2; 13e shape)', () => {
    const k = (f: number): string => `<attributes><key><fifths>${f}</fifths></key></attributes>`;
    const xml = singlePart(measureXml('1', ATTRS + k(2) + noteXml() + k(-2) + noteXml() + k(0) + noteXml() + k(7) + noteXml()));
    expect(caught(() => buildScore(parseMusicXml(xml)))).toMatchObject({
      code: 'UNSUPPORTED_NOTATION',
      message: 'A key change in the middle of part P1 (Soprano), measure 1 is not supported. Put the key change at the start of a measure.',
    });
  });
});
