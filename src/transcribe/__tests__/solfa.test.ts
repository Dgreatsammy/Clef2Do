// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Melody } from '../melody.ts';
import { UNCONFIRMED_KEY, choiceOf, engineKey, keyChoices, keyFromChoice, melodyToSolfa, pitchName, pitchOf, transcriptionKeyLabel } from '../solfa.ts';
import type { TranscriptionKey } from '../solfa.ts';
import { melodyToMusicXml, suggestKey } from '../toMusicXml.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { compactSolfaForPitch } from '../../music/solfa/convert.ts';
import { partReferenceMedian, registerMarks } from '../../music/solfa/register.ts';

const melodyOf = (midis: (number | null)[], steps = 4): Melody => ({
  bpm: 80,
  notes: midis.map((midi, i) => ({ id: i + 1, midi, steps })),
});
const texts = (m: Melody, key: TranscriptionKey): string[] => melodyToSolfa(m, key).map((t) => t.text);
const C_MAJOR: TranscriptionKey = { fifths: 0, mode: 'major' };

async function importedTexts(m: Melody, key: TranscriptionKey): Promise<string[]> {
  const xml = melodyToMusicXml(m, { fifths: key.fifths, ...(key.mode === undefined ? {} : { mode: key.mode }) });
  const result = await runImportPipeline(new File([xml], 'melody.musicxml', { type: 'application/xml' }));
  if (!result.ok) throw new Error('import failed');
  const part = result.value.parts[0]!;
  const referenceMedian = partReferenceMedian(part) ?? undefined;
  const out: string[] = [];
  for (const measure of part.measures) {
    for (const cell of measure.beatCells) {
      for (const event of cell.events) {
        if (event.kind === 'rest') out.push('_');
        if (event.kind !== 'note') continue;
        const r = compactSolfaForPitch(event.pitch, measure.activeKey, { referenceMedian });
        if (r.kind === 'syllable') out.push(r.syllable + registerMarks(r.register));
      }
    }
  }
  return out;
}


describe('pitch to sol-fa for a transcription', () => {
  // The app's octave rule (D-058, part-relative nearest-Do) decides which octave is unmarked: the tonic nearest the
  // MEDIAN of the melody's pitches, a tie going to the lower tonic. C4 D4 E4 F4 G4 A4 B4 C5 = 60 62 64 65 67 69 71 72
  // has eight notes, so its median is (65 + 67) / 2 = 66: exactly 6 semitones from C4 and from C5. The tie picks the
  // lower tonic, C4 is the unmarked Do and C5 is d'. So the request's illustrative table holds under the app's own
  // rule, with no special case for the recorder.
  it('maps C4..C5 in C major to d r m f s l t d\' (median 66 is a tie, which picks C4 as the unmarked Do)', () => {
    const tokens = melodyToSolfa(melodyOf([60, 62, 64, 65, 67, 69, 71, 72]), C_MAJOR);
    expect(tokens.map((t) => t.text)).toEqual(['d', 'r', 'm', 'f', 's', 'l', 't', "d'"]);
    expect(tokens.map((t) => t.pitchName)).toEqual(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']);
    expect(tokens.map((t) => t.label)).toEqual(['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti', 'Do, upper octave']);
  });

  it('follows the same rule when the median is not a tie: the unmarked Do is the tonic nearest the median', () => {
    // Median 62 here, so C4 (2 away) is the unmarked Do; C5 is d'.
    expect(texts(melodyOf([60, 62, 64]), C_MAJOR)).toEqual(['d', 'r', 'm']);
    // Median 72 (C5 melody): C5 is unmarked, the C4 below it is d,.
    expect(texts(melodyOf([72, 74, 76, 60]), C_MAJOR)).toEqual(['d', 'r', 'm', 'd,']);
  });

  it('reads the same melody transposed up a fifth in G major as the same syllables', () => {
    const c = texts(melodyOf([60, 62, 64, 65, 67, 69, 71, 72]), C_MAJOR);
    const g = texts(melodyOf([67, 69, 71, 72, 74, 76, 78, 79]), { fifths: 1, mode: 'major' });
    expect(g).toEqual(c);
    const f = texts(melodyOf([65, 67, 69, 70, 72, 74, 76, 77]), { fifths: -1, mode: 'major' });
    expect(f).toEqual(c);
  });

  it('is relative to the tonic: the same notes read differently in another key', () => {
    const notes = melodyOf([60, 62, 64, 65, 67, 69, 71, 72]);
    // Read in G major, C D E are f s l (octave marks aside: they follow the median, which is no longer on a Do).
    const inG = texts(notes, { fifths: 1, mode: 'major' }).map((x) => x.replace(/[',]+$/, ''));
    expect(inG.slice(0, 3)).toEqual(['f', 's', 'l']);
    expect(inG[0]).not.toBe('d');
  });

  it('reads a minor key Do-based on the minor tonic (D-054): natural minor is d r moh f s loh toh d', () => {
    const a = [57, 59, 60, 62, 64, 65, 67, 69];
    expect(texts(melodyOf(a), { fifths: 0, mode: 'minor' })).toEqual(['d', 'r', 'moh', 'f', 's', 'loh', 'toh', "d'"]);
    // E minor (one sharp) is the same pattern a fifth higher.
    expect(texts(melodyOf(a.map((x) => x + 7)), { fifths: 1, mode: 'minor' })).toEqual(['d', 'r', 'moh', 'f', 's', 'loh', 'toh', "d'"]);
    // The raised 7th (G#) of A harmonic minor is t (a register mark may follow it).
    expect(texts(melodyOf([57, 68, 69]), { fifths: 0, mode: 'minor' })[1]).toMatch(/^t[',]*$/);
  });

  it('shows sharps and flats with the approved chromatic syllables, and a letter name where none is approved', () => {
    const chromatic = melodyToSolfa(melodyOf([60, 61, 63, 66, 68, 70, 72]), C_MAJOR);
    expect(chromatic.map((t) => t.text)).toEqual(['d', 'de', 'ri', 'fi', 'se', 'le', "d'"]);
    expect(chromatic.map((t) => t.pitchName)).toEqual(['C4', 'C♯4', 'D♯4', 'F♯4', 'G♯4', 'A♯4', 'C5']);
    expect(chromatic.some((t) => t.unsupported)).toBe(false);
    // In F major (a flat key) the notes are spelled with flats, and G♭ (a lowered 2nd) has no approved syllable.
    const flat = melodyToSolfa(melodyOf([65, 66, 70, 71, 72]), { fifths: -1, mode: 'major' });
    // (Review fix: that note has an approved name as raised Do, so it is spelled F♯ and read as de, not G♭.)
    expect(flat.map((t) => t.pitchName)).toEqual(['F4', 'F♯4', 'B♭4', 'B4', 'C5']);
    expect(flat.map((t) => t.text)).toEqual(['d', 'de', 'f', 'fi', 's']);
    expect(flat.some((t) => t.unsupported)).toBe(false);
  });

  it('marks octaves with \' per octave up and , per octave down after the syllable', () => {
    const m = melodyOf([48, 60, 72, 84]);
    // Median (60 + 72) / 2 = 66: the tie picks C4, so C3 is d, and C6 is d''.
    expect(texts(m, C_MAJOR)).toEqual(['d,', 'd', "d'", "d''"]);
    // Median 48 (C3): C3 is unmarked, C2 is d, and C4 is d'. Three octaves below the unmarked Do is d,,,.
    expect(texts(melodyOf([36, 48, 60]), C_MAJOR)).toEqual(['d,', 'd', "d'"]);
    expect(texts(melodyOf([24, 60, 60, 60]), C_MAJOR)).toEqual(['d,,,', 'd', 'd', 'd']);
  });

  it('keeps rests, note order and every duration', () => {
    const m: Melody = {
      bpm: 100,
      notes: [
        { id: 7, midi: 60, steps: 6 },
        { id: 3, midi: null, steps: 2 },
        { id: 9, midi: 67, steps: 1 },
        { id: 4, midi: null, steps: 16 },
        { id: 5, midi: 72, steps: 32 },
      ],
    };
    const tokens = melodyToSolfa(m, C_MAJOR);
    expect(tokens.map((t) => [t.id, t.kind, t.steps])).toEqual([[7, 'note', 6], [3, 'rest', 2], [9, 'note', 1], [4, 'rest', 16], [5, 'note', 32]]);
    // Median of 60, 67, 72 is 67: C5 (5 away) is nearer than C4 (7 away), so C5 is the unmarked Do.
    expect(tokens.map((t) => t.text)).toEqual(['d,', '_', 's,', '_', 'd']);
    expect(tokens[1]?.pitchName).toBe('');
  });

  it('gives an empty list for an empty melody and for rests only', () => {
    expect(melodyToSolfa({ bpm: 80, notes: [] }, C_MAJOR)).toEqual([]);
    expect(texts(melodyOf([null, null]), C_MAJOR)).toEqual(['_', '_']);
  });
});

describe('the key of a transcription', () => {
  it('reads an unconfirmed key (no mode) as the engine reads any score without a mode: Do on the major tonic, said plainly', () => {
    const key: TranscriptionKey = { fifths: 1 };
    expect(engineKey(key)).toEqual({ fifths: 1, mode: 'unknown' });
    expect(transcriptionKeyLabel(key)).toBe('1 sharp · mode not specified · Do = G');
    expect(texts(melodyOf([67, 71, 74]), key)).toEqual(texts(melodyOf([67, 71, 74]), { fifths: 1, mode: 'major' }));
  });

  it('labels confirmed keys with where Do is', () => {
    expect(transcriptionKeyLabel({ fifths: 1, mode: 'major' })).toBe('G major · Do = G');
    expect(transcriptionKeyLabel({ fifths: 0, mode: 'minor' })).toBe('A minor · Do = A');
    expect(transcriptionKeyLabel({ fifths: -3, mode: 'minor' })).toBe('C minor · Do = C');
  });

  it('offers major and minor keys and round-trips the selector values', () => {
    const choices = keyChoices();
    expect(choices.map((c) => c.label)).toContain('A minor');
    expect(choices.map((c) => c.label)).toContain('E♭ major');
    for (const c of choices) {
      expect(keyFromChoice(c.value)).toEqual(c.key);
      expect(choiceOf(c.key)).toBe(c.value);
    }
    expect(keyFromChoice(UNCONFIRMED_KEY)).toBeNull();
    expect(choiceOf({ fifths: 2 })).toBe(UNCONFIRMED_KEY);
  });

  it('changing the key changes only the sol-fa: the melody is not touched', () => {
    const m = melodyOf([60, null, 64, 67, 72]);
    const frozen = JSON.parse(JSON.stringify(m)) as Melody;
    const inC = melodyToSolfa(m, C_MAJOR);
    const inA = melodyToSolfa(m, { fifths: 0, mode: 'minor' });
    const inEb = melodyToSolfa(m, { fifths: -3, mode: 'major' });
    expect(m).toEqual(frozen);
    expect(inC.map((t) => t.text)).not.toEqual(inA.map((t) => t.text));
    expect(inC.map((t) => t.text)).not.toEqual(inEb.map((t) => t.text));
    for (const other of [inA, inEb]) {
      expect(other.map((t) => [t.id, t.kind, t.steps])).toEqual(inC.map((t) => [t.id, t.kind, t.steps]));
    }
  });

  it('names notes the way the score writes them in the key', () => {
    expect(pitchName(70, 0)).toBe('A♯4');
    expect(pitchName(70, -2)).toBe('B♭4');
    expect(pitchName(60, 3)).toBe('C4');
  });
});

describe('the on-screen sol-fa equals the score engine after export and re-import', () => {
  it.each<[string, (number | null)[], TranscriptionKey]>([
    ['C major', [60, 62, 64, 65, 67, 69, 71, 72], C_MAJOR],
    ['G major', [67, 69, 71, 72, 74, 76, 78, 79], { fifths: 1, mode: 'major' }],
    ['A minor', [57, 59, 60, 62, 64, 65, 67, 69], { fifths: 0, mode: 'minor' }],
    ['chromatic with a rest', [60, 61, null, 66, 68, 72], C_MAJOR],
    ['unconfirmed key', [62, 66, 69, 74], { fifths: 2 }],
  ])('%s', async (_name, midis, key) => {
    const m = melodyOf(midis);
    // Rests at the end of the written measures are added by the export, so compare the sung part only.
    const shown = texts(m, key);
    const imported = await importedTexts(m, key);
    expect(imported.slice(0, shown.length)).toEqual(shown);
  });

  it('writes <mode> only for a confirmed key and the suggestion otherwise', () => {
    const m = melodyOf([62, 66, 69]);
    expect(melodyToMusicXml(m, { fifths: suggestKey(m) })).not.toContain('<mode>');
    expect(melodyToMusicXml(m, { fifths: 0, mode: 'minor' })).toContain('<key><fifths>0</fifths><mode>minor</mode></key>');
  });

  // Review finding 1 and 4: the spelling follows the key, so the key's own degrees are never shown as letter names.
  it.each<[string, number[], TranscriptionKey, string[], string[]]>([
    ['D minor: harmonic leading tone C♯ is t', [62, 61, 62], { fifths: -1, mode: 'minor' }, ['d', 't,', 'd'], ['D4', 'C♯4', 'D4']],
    ['G minor: harmonic leading tone F♯ is t', [67, 66, 67], { fifths: -2, mode: 'minor' }, ['d', 't,', 'd'], ['G4', 'F♯4', 'G4']],
    ['G♭ major: 4th degree C♭ is f', [66, 71, 66], { fifths: -6, mode: 'major' }, ['d', 'f', 'd'], ['G♭4', 'C♭5', 'G♭4']],
    ['F♯ major: 7th degree E♯ is t', [66, 65, 66], { fifths: 6, mode: 'major' }, ['d', 't,', 'd'], ['F♯4', 'E♯4', 'F♯4']],
    ['D♯ minor: raised 7th (C double sharp) is t', [63, 62, 63], { fifths: 6, mode: 'minor' }, ['d', 't,', 'd'], ['D♯4', 'C𝄪4', 'D♯4']],
    ['E♭ minor: raised 6th (C natural) is l', [63, 60, 63], { fifths: -6, mode: 'minor' }, ['d', 'l,', 'd'], ['E♭4', 'C4', 'E♭4']],
  ])('%s', async (_name, midis, key, solfa, names) => {
    const m = melodyOf(midis);
    const tokens = melodyToSolfa(m, key);
    expect(tokens.map((t) => t.text)).toEqual(solfa);
    expect(tokens.map((t) => t.pitchName)).toEqual(names);
    expect(tokens.some((t) => t.unsupported)).toBe(false);
    expect((await importedTexts(m, key)).slice(0, solfa.length)).toEqual(solfa);
  });

  it('uses an approved syllable for every pitch class the vocabulary covers, in every key (the set does not depend on the key)', () => {
    for (const mode of ['major', 'minor'] as const) {
      const lettered = new Set<string>();
      for (const c of keyChoices().filter((k) => k.key.mode === mode)) {
        const tonic = (((c.key.fifths * 7) % 12) + 12) % 12;
        const base = mode === 'minor' ? (tonic + 9) % 12 : tonic;
        const midis = Array.from({ length: 12 }, (_, i) => 60 + i);
        const tokens = melodyToSolfa(melodyOf(midis), c.key);
        const offsets = tokens.flatMap((t, i) => (t.unsupported ? [(((60 + i - base) % 12) + 12) % 12] : []));
        lettered.add(offsets.join(','));
      }
      expect(lettered.size).toBe(1);
    }
  });

  it('keeps pitch exactly: every spelling sounds the recorded MIDI note', () => {
    for (let fifths = -6; fifths <= 6; fifths++) {
      for (const mode of ['major', 'minor', undefined] as const) {
        for (let midi = 36; midi <= 96; midi++) {
          const p = pitchOf(midi, fifths, mode);
          const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[p.step];
          expect((p.octave + 1) * 12 + natural + p.alter).toBe(midi);
        }
      }
    }
  });

  it('counts one sample per attack for the median when a note is tied across a barline', async () => {
    // 60 starts at step 12 and lasts 8 steps, so it is written as two tied notes. Attacks 67, 60, 72: median 67.
    const m: Melody = { bpm: 80, notes: [{ id: 1, midi: 67, steps: 12 }, { id: 2, midi: 60, steps: 8 }, { id: 3, midi: 72, steps: 4 }] };
    const shown = texts(m, C_MAJOR);
    // Median 67 is nearer C5, so C5 is the unmarked Do. Counting the tied piece twice would give 63.5 and move Do to C4.
    expect(shown).toEqual(['s,', 'd,', 'd']);
    const xml = melodyToMusicXml(m, { fifths: 0, mode: 'major' });
    expect(xml).toContain('<tie type="start"/>');
    // The tied continuation is another written note of the same pitch; it reads the same, and the later notes agree.
    expect((await importedTexts(m, C_MAJOR)).slice(0, 4)).toEqual(['s,', 'd,', 'd,', 'd']);
  });
});
