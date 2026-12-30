// Shared audio types (playback spec, tasks 1.1-1.3). Types only: no DOM or Web Audio use.
import type { TempoPoint } from './tempoMap.ts';

/** One sounding note on the beat grid. Ties are already merged (D-036 item 3). */
export interface TimelineNote {
  /** Start position in displayed beats from the start of the score. */
  startBeat: number;
  /** Length in displayed beats. */
  lengthBeats: number;
  /** Hertz, 12-tone equal temperament, A4 = 440. */
  frequency: number;
  /** Measure (index in Part.measures) where the note starts. */
  measureIndex: number;
  /** Beat cell (BeatCell.beatIndex) where the note starts. */
  beatIndex: number;
  /** True when the next note of the part starts where this one ends on the same pitch, so a short gap is left (D-094). */
  repeatsNext?: boolean;
  /** Gain at the start of the note from the written dynamics (1 = nominal), present only for a part that has dynamics or a note with an accent sign (D-111). */
  gain?: number;
  /** Gain at the end of the note, present only when a crescendo or diminuendo changes it across the note. */
  gainEnd?: number;
  /** Gain of a short accent at the attack (sf, sfz, fp, an accent sign), falling back to `gain`. */
  accent?: number;
  /** True when the note is slurred into the note that follows it at once: no gap is left before it (D-111). Playback only. */
  legato?: true;
  /** True when the note is staccato: its sounding length, not its written length, is shortened (D-111). Playback only. */
  staccato?: true;
}

export interface PartTimeline {
  /** Index in Score.parts. */
  partIndex: number;
  notes: TimelineNote[];
}

export interface BeatStart {
  measureIndex: number;
  beatIndex: number;
  startBeat: number;
}

export interface Timeline {
  parts: PartTimeline[];
  /**
   * Start beat of each measure; one entry per measure index. With repeats or navigation (D-062) a
   * measure may sound several times; this is its first pass, and a measure never played points at
   * the one before it.
   */
  measureStartBeats: number[];
  /** Measure index of each pass, in playing order. Present only when the score navigates (D-062). */
  playOrder?: number[];
  /** Start beat of each pass in `playOrder`, same length. Present only when the score navigates (D-062). */
  slotStartBeats?: number[];
  totalBeats: number;
  /** Every beat cell, in time order. */
  beatStarts: BeatStart[];
  /**
   * The tempo markings of the score in play order, in displayed beats per minute as the file states them (D-111). Absent when the score
   * states no tempo: it then plays at the tempo control alone, as it always did. See tempoMap.ts for how the control scales it.
   */
  tempoMap?: TempoPoint[];
  /** True when some note carries written dynamics (D-111): the "Follow written dynamics" switch applies to this score. */
  dynamics?: true;
}

export interface TimelineOptions {
  transposeSemitones?: number;
}

/** Solo state of one part (D-036 item 6, amended by D-063: there is no mute). */
export interface PartMixState {
  soloed: boolean;
}

/** The beat cell that is sounding. */
export interface BeatPosition {
  measureIndex: number;
  beatIndex: number;
}

export interface PlaybackPosition extends BeatPosition {
  /** Position in beats from the start of the score. */
  beat: number;
}

/** Whole measures, zero-based, both ends inclusive. */
export interface LoopRange {
  startMeasure: number;
  endMeasure: number;
}

/** A note handed to the sink; times are on the audio clock, in seconds. */
export interface ScheduledNote {
  partIndex: number;
  frequency: number;
  startTime: number;
  duration: number;
  /** Index of the note in its part's timeline (`Timeline.parts[partIndex].notes`). Lets an instrument look the note up in a plan. */
  noteIndex?: number;
  /** Seconds cut from the front of the note: it was already sounding at a pass start, or it was scheduled late. */
  skipped?: number;
  /** Written dynamics of the note (D-111), as on TimelineNote; present only when the note has them. */
  gain?: number;
  gainEnd?: number;
  accent?: number;
  /** Slurred into the next note; `gapCut` is the repeat gap (seconds) the scheduler took off its end, which a legato voice puts back. */
  legato?: true;
  gapCut?: number;
  /** Staccato: a voice that follows it shortens the sounding length (never the written one). */
  staccato?: true;
}

export interface NoteSink {
  schedule(note: ScheduledNote): void;
  cancelAll(): void;
}

export interface Clock {
  now(): number;
}

export interface SchedulerOptions {
  timeline: Timeline;
  clock: Clock;
  sink: NoteSink;
  /** Starts a one-shot timer. The handle is passed back to clearTimer unchanged. */
  setTimer: (callback: () => void, delayMs: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** Seconds of audio scheduled ahead of the clock. Default 0.25. */
  lookahead?: number;
  /** Seconds between scheduler runs. Default 0.025. */
  interval?: number;
  /** Seconds between play() and the first note, so no note is scheduled in the past. Default 0.05. */
  startDelay?: number;
  /** Starting tempo in beats per minute. Default 80. */
  tempo?: number;
  /** Called when the beat cell changes, and with null on stop. */
  onBeat?: (position: BeatPosition | null) => void;
  /** Called when playback reaches the end of the score with looping off. */
  onEnd?: () => void;
}

export interface Scheduler {
  play(fromBeat?: number): void;
  pause(): void;
  stop(): void;
  setTempo(bpm: number): void;
  setLoop(range: LoopRange | null): void;
  getPosition(): PlaybackPosition;
  isPlaying(): boolean;
}

/** Playback voice: the original triangle synthesiser, the additive Pipe Organ (D-068), the Choir Voice prototype (D-105) or ACAPELLA (recorded singers, D-150). */
export type InstrumentId = 'default' | 'pipe-organ' | 'choir-voice' | 'recorded-choir-baseline';

/** Vowel of the Choir Voice instrument: Ah, Oo or a nasal Mm (D-105). */
export type ChoirVowel = 'ah' | 'oo' | 'mm';

/** Identified SATB voice of a part (D-043), or null when the file does not say. */
export type PartVoice = 'Soprano' | 'Alto' | 'Tenor' | 'Bass' | null;

export interface PlaybackEngine {
  /**
   * Replaces the score. Stops anything that is playing. `voices` (one per part) lets Choir Voice pick a voice
   * range from the part identification; without it the part's median pitch decides.
   */
  load(timeline: Timeline, partCount: number, voices?: readonly PartVoice[]): void;
  /**
   * Starts playing. The caller has already resumed the AudioContext inside the user gesture. Resolves true when playback started, and
   * false when the start was cancelled while it waited (Pause, Stop, a new score, another instrument): nothing is playing then.
   */
  play(fromBeat?: number): Promise<boolean>;
  pause(): void;
  stop(): void;
  setTempo(bpm: number): void;
  setLoop(range: LoopRange | null): void;
  setMix(states: PartMixState[], myPart: number | null): void;
  /** Follow the written dynamics (D-111): notes are shaped by their part's dynamics gain. Default on. Does nothing for a score without dynamics. */
  setFollowDynamics(on: boolean): void;
  /** Voice for notes scheduled from now on. Notes already sounding finish in their own voice. */
  setInstrument(instrument: InstrumentId): void;
  /** Vowel for Choir Voice; ignored by the other instruments. */
  setVowel(vowel: ChoirVowel): void;
  /** Called when the beat cell changes, and with null on stop. Returns an unsubscribe function. */
  onBeat(listener: (position: BeatPosition | null) => void): () => void;
  /** Called when playback reaches the end of the score. Returns an unsubscribe function. */
  onEnd(listener: () => void): () => void;
  dispose(): void;
}

/** Shape of the dynamically imported `engine.ts` module. */
export interface EngineModule {
  /** Takes the AudioContext created (and resumed) in the Play click handler. */
  createEngine: (context: AudioContext) => PlaybackEngine;
}
