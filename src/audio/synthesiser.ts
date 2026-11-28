// Placeholder voice pending U-014 (audio synthesis approach). D-036 item 5: a plain oscillator with a
// short attack and release; no samples or soundfonts. A later decision replaces only this module.

const ATTACK = 0.01;
/**
 * The fade-out runs from the written end of the note to RELEASE seconds after it, and equals the
 * attack, so a note that starts exactly where the previous one of the part ends crosses over with it
 * at a constant summed level. A fade inside the note made every legato join dip to near silence.
 */
export const RELEASE = ATTACK;
const PEAK = 0.25;
/** Time constant of the quick fade used when a note is stopped early. */
const STOP_FADE = 0.012;

export interface NoteHandle {
  /** Audio-clock time after which the note is silent and its nodes are released. */
  readonly endTime: number;
  /** Fades the note out from `when` and stops it. Safe to call more than once. */
  stop(when: number): void;
}

/**
 * Plays one note: oscillator -> envelope gain -> stop gain -> destination.
 * The envelope rises over 10 ms, holds until `duration` has passed and falls over the next 10 ms, so
 * there are no clicks and the sounding length is the written length.
 * The separate stop gain lets a note be cut without cancelling the envelope mid-ramp, which would
 * make the level jump.
 */
export function playNote(
  ctx: AudioContext,
  destination: AudioNode,
  frequency: number,
  startTime: number,
  duration: number,
): NoteHandle {
  const oscillator = ctx.createOscillator();
  oscillator.type = 'triangle';
  oscillator.frequency.value = frequency;

  const envelope = ctx.createGain();
  const killer = ctx.createGain();

  const end = startTime + duration;
  const releaseStart = Math.max(startTime + ATTACK, end);
  const releaseEnd = releaseStart + RELEASE;
  envelope.gain.setValueAtTime(0, startTime);
  envelope.gain.linearRampToValueAtTime(PEAK, startTime + ATTACK);
  envelope.gain.setValueAtTime(PEAK, releaseStart);
  envelope.gain.linearRampToValueAtTime(0, releaseEnd);

  oscillator.connect(envelope);
  envelope.connect(killer);
  killer.connect(destination);

  const stopAt = releaseEnd + 0.02;
  oscillator.start(startTime);
  oscillator.stop(stopAt);
  oscillator.onended = (): void => {
    oscillator.disconnect();
    envelope.disconnect();
    killer.disconnect();
  };

  return {
    endTime: stopAt,
    stop(when: number): void {
      killer.gain.setTargetAtTime(0, when, STOP_FADE);
      try {
        oscillator.stop(Math.min(stopAt, when + 0.1));
      } catch {
        // Already stopped.
      }
    },
  };
}
