// Plays a Melody through the existing playback engine (D-065) by describing it as a one-part Timeline.
import type { Timeline, TimelineNote } from '../audio/types.ts';
import { STEPS_PER_BEAT, STEPS_PER_MEASURE } from './melody.ts';
import type { Melody } from './melody.ts';
import { midiToFrequency } from './pitch.ts';

export function melodyTimeline(melody: Melody): Timeline {
  const notes: TimelineNote[] = [];
  let step = 0;
  for (const note of melody.notes) {
    if (note.midi !== null) {
      notes.push({
        startBeat: step / STEPS_PER_BEAT,
        lengthBeats: note.steps / STEPS_PER_BEAT,
        frequency: midiToFrequency(note.midi),
        measureIndex: Math.floor(step / STEPS_PER_MEASURE),
        beatIndex: Math.floor((step % STEPS_PER_MEASURE) / STEPS_PER_BEAT),
      });
    }
    step += note.steps;
  }
  const measures = Math.max(1, Math.ceil(step / STEPS_PER_MEASURE));
  const perMeasure = STEPS_PER_MEASURE / STEPS_PER_BEAT;
  const measureStartBeats: number[] = [];
  const beatStarts: Timeline['beatStarts'] = [];
  for (let m = 0; m < measures; m++) {
    measureStartBeats.push(m * perMeasure);
    for (let b = 0; b < perMeasure; b++) beatStarts.push({ measureIndex: m, beatIndex: b, startBeat: m * perMeasure + b });
  }
  return { parts: [{ partIndex: 0, notes }], measureStartBeats, totalBeats: step / STEPS_PER_BEAT, beatStarts };
}
