// Creates the AudioContext. Small and kept out of engine.ts on purpose: it must run synchronously
// inside the Play click handler (iOS Safari only unlocks audio from a user gesture), before the
// lazily loaded engine (D-013) has arrived.

export const UNAVAILABLE_MESSAGE =
  'This browser does not support Web Audio, so playback is not available. The score still works.';

interface WebAudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/** Throws an Error with a user-readable message when Web Audio is missing or the constructor fails. */
export function createAudioContext(): AudioContext {
  const source: WebAudioWindow = window;
  const ContextClass = source.AudioContext ?? source.webkitAudioContext;
  if (ContextClass === undefined) throw new Error(UNAVAILABLE_MESSAGE);
  try {
    return new ContextClass();
  } catch {
    throw new Error(UNAVAILABLE_MESSAGE);
  }
}
