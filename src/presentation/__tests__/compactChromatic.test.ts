// @vitest-environment happy-dom
// Compact style: approved chromatic vocabulary, Do-based minor and the "not yet supported" status (D-054),
// through the real path: MusicXML -> parseMusicXml -> buildScore -> solfaForScore -> buildScoreView.
// The standard style must keep its letter names exactly (D-018, U-002, U-003 stay as they are there).
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../../import/parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { solfaForPitch } from '../../music/solfa/convert.ts';
import { partReferenceMedian } from '../../music/solfa/register.ts';
import type { Part } from '../../music/types.ts';
import {
  MINOR_COMPACT_NOTICE,
  NOT_YET_SUPPORTED_TEXT,
  compactBeatTokens,
  compactRowText,
  countUnsupportedPitches,
  unsupportedPitchNotice,
} from '../compactNotation.ts';
import { DEFAULT_CONVENTIONS } from '../conventions.ts';
import { formatNote } from '../formatNote.ts';
import type { ScoreView, ViewItem } from '../scoreViewModel.ts';
import { fixtureScore, fixtureView, fixtureXml, viewOf } from './compactFixtures.ts';

const rowTexts = (view: ScoreView, p = 0): string[] => view.measures.map((m) => compactRowText(m.rows[p]?.cells ?? []));
const itemsOf = (view: ScoreView, p = 0): ViewItem[] => view.measures.flatMap((m) => m.rows[p]?.cells.flatMap((c) => c.items) ?? []);
const tokensOf = (view: ScoreView, p = 0): ReturnType<typeof compactBeatTokens> =>
  view.measures.flatMap((m) => m.rows[p]?.cells.flatMap((c) => compactBeatTokens(c)) ?? []);

describe('every approved syllable through the real path', () => {
  it('C major: de ri fi se le moh loh toh', () => {
    const view = fixtureView([[['C#4:2', 'D#4:2', 'F#4:2', 'G#4:2'], ['A#4:2', 'Eb4:2', 'Ab4:2', 'Bb4:2']]]);
    // Sounding 61 63 66 68 | 70 63 68 70: median 67, C4 is 7 away and C5 is 5 away, so Do = C5 and all eight are one octave below it.
    expect(rowTexts(view)).toEqual(['de,:ri,:fi,:se,:', 'le,:moh,:loh,:toh,:']);
    for (const item of itemsOf(view)) {
      expect(item.compactLetter).toBe(false);
      expect(item.compactStatus).toBeUndefined();
    }
    // Standard style fields are unchanged: letter names, the old reason and title.
    expect(itemsOf(view).map((i) => i.text)).toEqual(['C♯,', 'D♯,', 'F♯,', 'G♯,', 'A♯,', 'E♭,', 'A♭,', 'B♭,']); // each one octave below Do = C5
    expect(itemsOf(view).every((i) => i.letter && i.letterReason === 'chromatic')).toBe(true);
    expect(itemsOf(view)[0]?.title).toBe('Chromatic sol-fa syllables are not decided yet, so the letter name is shown.');
    // Compact tooltip and screen-reader text name the syllable, its meaning and the written pitch.
    expect(itemsOf(view)[0]?.compactTitle).toBe('de, (raised Do), written as C♯');
    expect(itemsOf(view)[0]?.compactAriaLabel).toBe('de, raised Do, lower octave, written as C sharp');
    expect(itemsOf(view)[4]?.compactAriaLabel).toBe('le, raised La, lower octave, written as A sharp');
    expect(itemsOf(view)[5]?.compactAriaLabel).toBe('moh, lowered Mi, lower octave, written as E flat');
  });

  it('A minor (Do = A): the same syllables from the pitch against the A tonic', () => {
    // Raised: A♯ B♯ D♯ E♯ ; F double sharp is raised La. Lowered: C natural, F natural, G natural.
    const view = fixtureView([[['A#4:2', 'B#4:2', 'D#5:2', 'E#5:2'], ['Fx4:2', 'C5:2', 'F5:2', 'G5:2']]], { mode: 'minor' });
    // Do = A4: F double sharp 4 is raised La in the octave below (le,), everything else is in A4..G#5 (D-058).
    expect(rowTexts(view)).toEqual(['de:ri:fi:se:', 'le,:moh:loh:toh:']);
  });

  it('natural minor scale d r moh f s loh toh d in A minor, E minor and C minor', () => {
    const a = fixtureView([[['A4:2', 'B4:2', 'C5:2', 'D5:2'], ['E5:2', 'F5:2', 'G5:2', 'A5:2']]], { fifths: 0, mode: 'minor' });
    // The closing tonic is an octave above the first (D-058): d'.
    expect(rowTexts(a).join('')).toBe("d:r:moh:f:s:loh:toh:d':");
    const e = fixtureView([[['E4:2', 'F#4:2', 'G4:2', 'A4:2'], ['B4:2', 'C5:2', 'D5:2', 'E5:2']]], { fifths: 1, mode: 'minor' });
    expect(rowTexts(e).join('')).toBe("d:r:moh:f:s:loh:toh:d':");
    const c = fixtureView([[['C4:2', 'D4:2', 'Eb4:2', 'F4:2'], ['G4:2', 'Ab4:2', 'Bb4:2', 'C5:2']]], { fifths: -3, mode: 'minor' });
    expect(rowTexts(c).join('')).toBe("d:r:moh:f:s:loh:toh:d':");
  });

  it('harmonic and melodic raised notes read as plain t and l', () => {
    const view = fixtureView([[['A4:2', 'F#4:2', 'G#4:2', 'A4:2']]], { fifths: 0, mode: 'minor' });
    // The median is (68 + 69) / 2 = 68.5, just below A4: A3 is 11.5 away and A4 is 0.5 away, so the reference Do is A4 (D-058, nearest tonic).
    // F#4 and G#4 lie below it: l, and t,.
    expect(rowTexts(view)).toEqual(['d:l,:t,:d:']);
  });

  it('key signatures with accidentals and local accidentals use the actual pitch', () => {
    // G major: F♯ (key signature, written as alter 1) is t; F natural (a local accidental) is toh.
    const g = fixtureView([[['G4:2', 'F#4:2', 'F4:2', 'C#5:2']]], { fifths: 1, mode: 'major' });
    // The median is (66 + 67) / 2 = 66.5, just below G4 (0.5 away; G3 is 11.5 away), so the reference Do is G4: F#4 and F4 are below it (t, toh,); C#5 is fi.
    expect(rowTexts(g)).toEqual(['d:t,:toh,:fi:']);
    // F major: B♭ is plain f; B natural is fi.
    const f = fixtureView([[['F4:2', 'Bb4:2', 'B4:2', 'F4:2']]], { fifths: -1, mode: 'major' });
    expect(rowTexts(f)).toEqual(['d:f:fi:d:']);
  });

  it('E♯ = me (D-102); the other enharmonic readings stay: B♯ = d, F♭ = m, C♭ = t in C major', () => {
    const view = fixtureView([[['E#4:2', 'B#4:2', 'Fb4:2', 'Cb5:2']]]);
    // Sounding 65 72 64 71: median 68 (C5 is 4 away, C4 is 8 away), so Do = C5. E#4 is me (raised Mi), and F♭4 is m, (one octave below),
    // B#4 sounds C5 so it is d (D-058), and Cb5 sounds B4 so it is t, (the octave below C5).
    expect(rowTexts(view)).toEqual(['me,:d:m,:t,:']);
    expect(itemsOf(view)[0]?.compactTitle).toBe('me, (raised Mi), written as E♯');
    expect(itemsOf(view)[0]?.compactAriaLabel).toBe('me, raised Mi, lower octave, written as E sharp');
    expect(itemsOf(view).every((i) => !i.compactLetter && i.compactStatus === undefined)).toBe(true);
  });

  it('D-102: raised Mi reads me in another key (A♯ in F major) and a natural Fa stays f', () => {
    const view = fixtureView([[['A#4:2', 'A4:2', 'B4:2', 'Bb4:2']]], { fifths: -1 });
    // F major, Do = F: A♯ is raised Mi (me), A is Mi (m), B natural is raised Fa (fi), B♭ is Fa (f). Nothing else changes.
    expect(rowTexts(view)).toEqual(['me:m:fi:f:']);
    expect(itemsOf(view)[0]?.compactTitle).toMatch(/^me,? \(raised Mi\), written as A♯$/);
    expect(itemsOf(view)[3]?.compactLetter).toBe(false);
  });

  it('an unknown mode is read as major, and the standard notice about it stays', () => {
    const view = fixtureView([[['C#4:2', 'Eb4:2', 'D4:2', 'F#4:2']]], { mode: null });
    expect(rowTexts(view)).toEqual(['de:moh:r:fi:']);
    expect(view.notices.map((n) => n.kind)).toContain('modeAssumed');
  });

  it('a minor key never produces modeAssumed; the shared minor notice is unchanged', () => {
    const view = fixtureView([[['A4:2', 'B4:2', 'C5:2', 'D5:2']]], { mode: 'minor' });
    expect(view.notices.map((n) => n.kind)).toEqual(['minor']);
    expect(view.notices[0]?.text).toBe('Sol-fa for minor keys is not available yet. Letter names are shown for measure 1.');
  });
});

describe('standard style is unchanged for the same pitches', () => {
  const key = (fifths: number, mode: 'major' | 'minor'): { fifths: number; mode: 'major' | 'minor' } => ({ fifths, mode });
  it('item text, kind, label and title equal formatNote(solfaForPitch) in major and minor', () => {
    const cases: [string, ReturnType<typeof key>][] = [
      ['C#4:2', key(0, 'major')], ['Eb4:2', key(0, 'major')], ['E#4:2', key(0, 'major')], ['Db4:2', key(0, 'major')],
      ['A4:2', key(0, 'minor')], ['G#4:2', key(0, 'minor')], ['C5:2', key(0, 'minor')], ['Bb4:2', key(0, 'minor')],
    ];
    for (const [text, k] of cases) {
      const score = fixtureScore([[[text, text, text, text]]], k);
      const view = viewOf(score);
      const event = score.parts[0]?.measures[0]?.beatCells[0]?.events[0];
      if (event?.kind !== 'note') throw new Error('fixture');
      const expected = formatNote(solfaForPitch(event.pitch, score.parts[0]?.measures[0]?.activeKey ?? k, { referenceMedian: partReferenceMedian(score.parts[0] as Part) ?? undefined }), event.pitch, DEFAULT_CONVENTIONS);
      const item = itemsOf(view)[0];
      expect(item?.text, text).toBe(expected.text);
      expect(item?.ariaLabel.startsWith(expected.ariaLabel), text).toBe(true);
      expect(item?.title, text).toBe(expected.title);
      expect(item?.letter, text).toBe(expected.kind === 'letter');
      expect(item?.letterReason ?? undefined, text).toBe(expected.letterReason);
    }
  });

  it('minor key letter names in the standard style are exactly as before', () => {
    const view = fixtureView([[['A4:2', 'B4:2', 'C5:2', 'D5:2'], ['E5:2', 'F5:2', 'G5:2', 'A5:2']]], { mode: 'minor' });
    expect(itemsOf(view).map((i) => i.text)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', "A'"]); // the last A is A5, one octave above Do = A4 (D-058)
    expect(itemsOf(view).every((i) => i.letter && i.letterReason === 'minor')).toBe(true);
  });
});

describe('a chromatic alteration with no approved syllable', () => {
  const view = fixtureView([[['Db4:2', 'Gb4:2', 'Cx4:2', 'Dbb4:2'], ['G4:4', 'Db4:2', 'C4:2']]]);

  it('shows the letter name and keeps the duration', () => {
    expect(rowTexts(view)).toEqual(['D♭:G♭:C𝄪:D𝄫:', 's:-D♭:d:']);
    expect(tokensOf(view).map((t) => [t.kind, t.duration])).toEqual([
      ['note', ':'], ['note', ':'], ['note', ':'], ['note', ':'], ['note', ':-'], ['note', ':'], ['note', ':'],
    ]);
  });

  it('carries the exact status text on the item, title and screen-reader label', () => {
    expect(NOT_YET_SUPPORTED_TEXT).toBe('Not yet supported — under consideration');
    const flagged = itemsOf(view).filter((i) => i.compactStatus === 'not-yet-supported');
    expect(flagged.length).toBe(5);
    for (const item of flagged) {
      expect(item.compactTitle).toBe('Not yet supported — under consideration');
      expect(item.compactAriaLabel).toContain('Not yet supported — under consideration');
      expect(item.kind).toBe('note');
      expect(item.compactLetter).toBe(true);
    }
    expect(flagged[0]?.compactAriaLabel).toBe('D flat, Not yet supported — under consideration');
    expect(itemsOf(view)[6]?.compactStatus).toBeUndefined();
  });

  it('is not a rest, a missing note or unresolved time', () => {
    for (const token of tokensOf(view).filter((t) => t.pitchUnsupported)) {
      expect(token.kind).toBe('note');
      expect(token.letter).not.toBe('_');
      expect(token.letter).not.toBe('?');
      expect(token.letter.length).toBeGreaterThan(0);
    }
    const cells = view.measures.flatMap((m) => m.rows[0]?.cells ?? []);
    expect(cells.filter((c) => c.kind === 'notes').length).toBeGreaterThan(0);
    expect(cells.some((c) => c.kind === 'rest' || c.kind === 'unresolved' || c.kind === 'empty')).toBe(false);
  });

  it('is counted for the one compact notice, with the approved wording', () => {
    expect(countUnsupportedPitches(view)).toBe(5);
    expect(unsupportedPitchNotice(5)).toBe(
      '5 notes use a chromatic alteration that has no approved sol-fa syllable yet: Not yet supported — under consideration. They are shown by pitch name; the pitch, the score data and playback are unchanged.',
    );
    expect(unsupportedPitchNotice(1).startsWith('1 note uses a chromatic alteration that has no approved sol-fa syllable yet:')).toBe(true);
    expect(countUnsupportedPitches(fixtureView([[['C#4:2', 'D4:2', 'E4:2', 'F4:2']]]))).toBe(0);
  });

  it('lowered Re and lowered Sol in a minor key are unsupported too (A minor: B♭, E♭)', () => {
    const minor = fixtureView([[['Bb4:2', 'Eb4:2', 'A4:2', 'C#5:2']]], { mode: 'minor' });
    expect(rowTexts(minor)).toEqual(['B♭:E♭,:d:m:']); // E♭4 is below the tonic A4
    expect(countUnsupportedPitches(minor)).toBe(2);
  });

  it('a chord with one unsupported tone shows that tone by letter name, the others by syllable', () => {
    const chord = fixtureView([[['C4:2+Db4:2', 'E4:2+G4:2', 'C#4:4']]]);
    expect(rowTexts(chord)).toEqual(['d/D♭:m/s:de:-']);
    const item = itemsOf(chord)[0];
    expect(item?.compactStatus).toBe('not-yet-supported');
    expect(item?.compactTones).toEqual(['syllable', 'not-yet-supported']);
    expect(itemsOf(chord)[1]?.compactStatus).toBeUndefined();
    expect(countUnsupportedPitches(chord)).toBe(1);
  });

  it('a microtone keeps its letter name exactly as before and is not "not yet supported"', () => {
    const xml = fixtureXml([[['Cx4:2', 'D4:2', 'E4:2', 'F4:2']]]).replace('<alter>2</alter>', '<alter>0.5</alter>');
    const micro = viewOf(buildScore(parseMusicXml(xml)));
    const item = itemsOf(micro)[0];
    expect(item?.compactStatus).toBeUndefined();
    expect(item?.compactLetter).toBe(true);
    expect(item?.compact).toBe(item?.text);
    expect(item?.compactTitle).toBe('This pitch is not on the semitone scale, so the letter name is shown.');
  });
});

describe('score data is never touched', () => {
  it('the Score is deep-equal before and after building the view (chromatic, minor, unsupported)', () => {
    const score = fixtureScore([[['C#4:2', 'Db4:2', 'Cx4:2', 'Eb4:2'], ['A4:4', 'G#4:2', 'F#4:2']]], { mode: 'minor' });
    const before = structuredClone(score);
    viewOf(score);
    expect(score).toEqual(before);
  });
});

describe('compact-only wording', () => {
  it('has the exact minor-key note', () => {
    expect(MINOR_COMPACT_NOTICE).toBe('Minor keys are read Do-based on the minor tonic (natural minor: d r moh f s loh toh d).');
  });
});
