// UI state for playback (playback spec Req 5; D-036). Pure: no React, DOM or Web Audio.
import { DEFAULT_TEMPO, MAX_TEMPO, MIN_TEMPO } from '../audio/tempo.ts';
import type { BeatPosition, PartMixState } from '../audio/types.ts';

export { DEFAULT_TEMPO, MAX_TEMPO, MIN_TEMPO };

export interface PlaybackState {
  status: 'idle' | 'loading-engine' | 'playing' | 'paused' | 'error';
  /** Beats per minute of the displayed beat (D-036 item 1). */
  tempo: number;
  loop: { enabled: boolean; startMeasure: number; endMeasure: number };
  parts: PartMixState[];
  /** Index of the part chosen as "my part", or null for all parts. */
  myPart: number | null;
  measureCount: number;
  /** The beat cell being sounded, or null when stopped. */
  position: BeatPosition | null;
  error: string | null;
}

export type PlaybackAction =
  /** `myPart` lets a practice link choose the part as part of the reset itself, so a repeated reset (StrictMode) cannot lose it. */
  | { type: 'reset'; partCount: number; measureCount: number; myPart?: number | null; /** The score's own first tempo (rounded, within the control's limits); 80 when it states none (D-111). */ tempo?: number }
  | { type: 'engineLoading' }
  | { type: 'playing' }
  | { type: 'paused' }
  | { type: 'stopped' }
  | { type: 'failed'; message: string }
  | { type: 'errorCleared'; message: string }
  | { type: 'setTempo'; bpm: number }
  | { type: 'setLoopEnabled'; enabled: boolean }
  | { type: 'setLoopStart'; measure: number }
  | { type: 'setLoopEnd'; measure: number }
  | { type: 'toggleSolo'; part: number }
  | { type: 'setMyPart'; part: number | null }
  | { type: 'position'; position: BeatPosition | null };

export const initialPlaybackState: PlaybackState = {
  status: 'idle',
  tempo: DEFAULT_TEMPO,
  loop: { enabled: false, startMeasure: 0, endMeasure: 0 },
  parts: [],
  myPart: null,
  measureCount: 0,
  position: null,
  error: null,
};

function clampMeasure(state: PlaybackState, measure: number): number {
  return Math.min(Math.max(0, state.measureCount - 1), Math.max(0, Math.round(measure)));
}

function updatePart(state: PlaybackState, part: number, change: (p: PartMixState) => PartMixState): PlaybackState {
  if (part < 0 || part >= state.parts.length) return state;
  return { ...state, parts: state.parts.map((p, i) => (i === part ? change(p) : p)) };
}

/** A new score resets everything, including the tempo and loop (Req 5.3). */
export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case 'reset':
      return {
        ...initialPlaybackState,
        tempo: action.tempo !== undefined && Number.isFinite(action.tempo) ? Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(action.tempo))) : DEFAULT_TEMPO,
        parts: Array.from({ length: action.partCount }, () => ({ soloed: false })),
        measureCount: action.measureCount,
        loop: { enabled: false, startMeasure: 0, endMeasure: Math.max(0, action.measureCount - 1) },
        myPart:
          action.myPart !== undefined && action.myPart !== null && Number.isInteger(action.myPart) && action.myPart >= 0 && action.myPart < action.partCount
            ? action.myPart
            : null,
      };
    case 'engineLoading':
      return { ...state, status: 'loading-engine', error: null };
    case 'playing':
      return { ...state, status: 'playing', error: null };
    case 'paused':
      return { ...state, status: 'paused' };
    case 'stopped':
      return { ...state, status: 'idle', position: null };
    case 'failed':
      return { ...state, status: 'error', position: null, error: action.message };
    case 'errorCleared':
      // Only the failure that was shown (a later, different error stays).
      return state.status === 'error' && state.error === action.message ? { ...state, status: 'idle', error: null } : state;
    case 'setTempo': {
      const bpm = Number.isFinite(action.bpm) ? Math.round(action.bpm) : DEFAULT_TEMPO;
      return { ...state, tempo: Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, bpm)) };
    }
    case 'setLoopEnabled':
      return { ...state, loop: { ...state.loop, enabled: action.enabled } };
    case 'setLoopStart': {
      const startMeasure = clampMeasure(state, action.measure);
      return { ...state, loop: { ...state.loop, startMeasure, endMeasure: Math.max(startMeasure, state.loop.endMeasure) } };
    }
    case 'setLoopEnd': {
      const endMeasure = clampMeasure(state, action.measure);
      return { ...state, loop: { ...state.loop, endMeasure, startMeasure: Math.min(endMeasure, state.loop.startMeasure) } };
    }
    case 'toggleSolo': {
      if (action.part < 0 || action.part >= state.parts.length) return state;
      const next = updatePart(state, action.part, (p) => ({ ...p, soloed: !p.soloed }));
      // My part follows the solo: one soloed part is my part; none or several leave it unset.
      const soloed = next.parts.flatMap((p, i) => (p.soloed ? [i] : []));
      return { ...next, myPart: soloed.length === 1 ? soloed[0]! : null };
    }
    case 'setMyPart':
      if (action.part !== null && (action.part < 0 || action.part >= state.parts.length)) return state;
      // Choosing a part isolates it; All parts clears every solo.
      return { ...state, myPart: action.part, parts: state.parts.map((p, i) => ({ ...p, soloed: i === action.part })) };
    case 'position':
      // A late beat event after Stop or an error must not bring the highlight back.
      if (state.status === 'idle' || state.status === 'error') return state;
      return { ...state, position: action.position };
  }
}
