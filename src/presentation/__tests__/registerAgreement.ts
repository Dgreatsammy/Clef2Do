// Test-only: for every pitched tone of a score, the pitch the DISPLAYED sol-fa stands for (the sounding Do of the key in
// force, plus the syllable's interval, plus the register marks) must equal the pitch PLAYBACK sounds (src/audio/timeline.ts).
import { buildTimeline } from '../../audio/timeline.ts';
import { toneContinuesTie, tonesOf } from '../../music/ties.ts';
import type { Score, ScoreEvent } from '../../music/types.ts';
import { splitRegisterMarks } from '../../music/solfa/register.ts';
import type { ScoreView } from '../scoreViewModel.ts';
import { midiOfDisplayed, oracleMedian } from './registerOracle.ts';

export interface Agreement {
  /** Tones sounded by playback (a tone held by a tie is one note). */
  sounded: number;
  /** Of those, tones shown as a syllable and checked against the displayed pitch. */
  checkedSyllables: number;
  /** Tones shown as a letter name (no approved syllable): checked for the register mark only. */
  letters: number;
}

const midiOfFrequency = (f: number): number => Math.round(69 + 12 * Math.log2(f / 440));

/** Throws (via the returned mismatches) nothing: returns the list of disagreements, empty when display and playback agree. */
export function compareDisplayAndPlayback(score: Score, view: ScoreView, transposeSemitones = 0): { agreement: Agreement; mismatches: string[] } {
  const timeline = buildTimeline(score, { transposeSemitones });
  const mismatches: string[] = [];
  const agreement: Agreement = { sounded: 0, checkedSyllables: 0, letters: 0 };
  score.parts.forEach((part, p) => {
    const played = (timeline.parts[p]?.notes ?? []).map((n) => midiOfFrequency(n.frequency));
    // The part's reference median, taken from what PLAYBACK sounds (one note per attack, ties held once), so it does not
    // depend on the engine's own sampling. Playback's extra shift is not part of the displayed score, so it is removed.
    const median = oracleMedian(played.map((m) => m - transposeSemitones));
    const shown: { midi: number | null; where: string }[] = [];
    let previous: ScoreEvent | null = null;
    part.measures.forEach((measure, m) => {
      const row = view.measures[m]?.rows.find((r) => r.partId === part.id);
      measure.beatCells.forEach((cell, k) => {
        const items = (row?.cells[k]?.items ?? []).filter((i) => i.kind === 'note');
        let noteIndex = 0;
        for (const event of cell.isContinuation ? [] : cell.events) {
          if (event.kind !== 'note') {
            previous = event;
            continue;
          }
          const tokens = (items[noteIndex]?.compact ?? '').split('/');
          noteIndex += 1;
          tonesOf(event).forEach((tone, t) => {
            const { base, marks } = splitRegisterMarks(tokens[t] ?? '');
            const register = marks.startsWith("'") ? marks.length : -marks.length;
            const midi = midiOfDisplayed(base, register, measure.activeKey.fifths, measure.activeKey.mode, median ?? 0, part.transpose);
            if (!toneContinuesTie(previous, tone)) {
              shown.push({ midi: midi === null ? null : midi + transposeSemitones, where: `${part.id} measure ${measure.number} beat ${cell.beatIndex} tone ${t} "${tokens[t]}"` });
            }
          });
          previous = event;
        }
      });
    });
    agreement.sounded += played.length;
    if (played.length !== shown.length) {
      mismatches.push(`${part.id}: playback has ${played.length} notes, the display has ${shown.length}`);
      return;
    }
    shown.forEach((s, i) => {
      if (s.midi === null) agreement.letters += 1;
      else {
        agreement.checkedSyllables += 1;
        if (s.midi !== played[i]) mismatches.push(`${s.where}: displays MIDI ${s.midi}, playback sounds ${played[i]}`);
      }
    });
  });
  return { agreement, mismatches };
}
