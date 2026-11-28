// Pipe Organ voice (D-068): additive sine partials, no samples or assets. Same contract as playNote
// in synthesiser.ts, which is untouched and remains the default sound.
import type { NoteHandle } from './synthesiser.ts';

/**
 * Flue-organ registration as harmonic ratios of the note: 8' (unison), 4' (octave), 2 2/3' (twelfth)
 * and 2' (fifteenth). Relative gains fall off with height so the tone is warm rather than reedy.
 */
export const ORGAN_PARTIALS: readonly { ratio: number; gain: number }[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.5 },
  { ratio: 3, gain: 0.25 },
  { ratio: 4, gain: 0.12 },
];

/**
 * Soft organ-style onset, slower than the default voice. The fade-out runs from the written end of
 * the note to ORGAN_RELEASE seconds after it and equals the attack, so a note that starts exactly
 * where the previous one of the part ends crosses over with it at a constant summed level (a
 * 200 ms fade inside a 250 ms note made every legato join dip to near silence).
 */
export const ORGAN_ATTACK = 0.05;
export const ORGAN_RELEASE = ORGAN_ATTACK;
/**
 * Peak of the summed voice. Partial gains are normalised to sum to 1, so one voice peaks at this
 * level at most; four voices through the 0.8 master gain stay at or below 0.64.
 */
export const ORGAN_PEAK = 0.2;
/** Time constant of the quick fade used when a note is stopped early. */
const STOP_FADE = 0.012;
/** Partials above this fraction of the sample rate are left out so they cannot alias. */
const NYQUIST_FRACTION = 0.45;

const TOTAL_GAIN = ORGAN_PARTIALS.reduce((sum, p) => sum + p.gain, 0);

/**
 * Plays one organ note: sine partials -> partial gains -> envelope gain -> stop gain -> destination.
 * The envelope rises over 50 ms, holds until `duration` has passed and falls over the next 50 ms, so
 * there are no clicks and the sounding length is the written length. The stop gain lets a note be cut
 * without cancelling the envelope.
 */
export function playOrganNote(
  ctx: AudioContext,
  destination: AudioNode,
  frequency: number,
  startTime: number,
  duration: number,
): NoteHandle {
  const envelope = ctx.createGain();
  const killer = ctx.createGain();

  const end = startTime + duration;
  const releaseStart = Math.max(startTime + ORGAN_ATTACK, end);
  const releaseEnd = releaseStart + ORGAN_RELEASE;
  envelope.gain.setValueAtTime(0, startTime);
  envelope.gain.linearRampToValueAtTime(ORGAN_PEAK, startTime + ORGAN_ATTACK);
  envelope.gain.setValueAtTime(ORGAN_PEAK, releaseStart);
  envelope.gain.linearRampToValueAtTime(0, releaseEnd);
  envelope.connect(killer);
  killer.connect(destination);

  const limit = ctx.sampleRate * NYQUIST_FRACTION;
  const stopAt = releaseEnd + 0.02;
  const oscillators: OscillatorNode[] = [];
  const partialGains: GainNode[] = [];
  for (const partial of ORGAN_PARTIALS) {
    const partialFrequency = frequency * partial.ratio;
    if (partial.ratio !== 1 && partialFrequency > limit) continue;
    const oscillator = ctx.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.value = partialFrequency;
    const level = ctx.createGain();
    level.gain.value = partial.gain / TOTAL_GAIN;
    oscillator.connect(level);
    level.connect(envelope);
    oscillator.start(startTime);
    oscillator.stop(stopAt);
    oscillators.push(oscillator);
    partialGains.push(level);
  }

  // Release every node once the last oscillator has ended.
  let remaining = oscillators.length;
  for (const oscillator of oscillators) {
    oscillator.onended = (): void => {
      oscillator.disconnect();
      remaining -= 1;
      if (remaining > 0) return;
      for (const level of partialGains) level.disconnect();
      envelope.disconnect();
      killer.disconnect();
    };
  }

  return {
    endTime: stopAt,
    stop(when: number): void {
      killer.gain.setTargetAtTime(0, when, STOP_FADE);
      for (const oscillator of oscillators) {
        try {
          oscillator.stop(Math.min(stopAt, when + 0.1));
        } catch {
          // Already stopped.
        }
      }
    },
  };
}
