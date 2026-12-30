// Import state machine for the app screen (D-016, Req 1.3-1.6). Pure: no React or DOM.
import type { ImportErrorCode } from '../import/errors.ts';
import type { Score } from '../music/types.ts';
import type { ScoreView } from '../presentation/scoreViewModel.ts';

export interface ImportSource {
  kind: 'file' | 'sample';
  label: string;
  /** The original file for a file import, kept so "Share score" can share it unchanged (D-039). */
  file?: File;
  /** Set when the file was opened from the saved list (D-100), so a failed import can offer to remove that record. */
  savedId?: string;
  /** 'microphone' for a melody sung or hummed into the recorder: it exists nowhere else, so replacing it loses it (D-106). */
  origin?: 'microphone';
  /** The catalogue name for a sample, used for practice links. */
  sampleName?: string;
  /** The catalogue id of a library score loaded from the music library or a library practice link (D-101). Absent for any file the user chose. */
  libraryId?: string;
  /** Settings from a practice link that loaded this sample (D-039): applied once the score is shown. */
  practice?: { shift: number; /** A validated voice name such as 'Alto', or null for all parts. A library link may carry a source part name (checked after loading). */ part: string | null };
}

export interface ImportFailure {
  code: ImportErrorCode;
  message: string;
  guidance: string;
}

export interface ImportState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  /** Not read by the screen yet (it renders `view`). Kept for playback and practice features,
   *  which need the engine Score rather than the display structure. */
  score: Score | null;
  view: ScoreView | null;
  error: ImportFailure | null;
  source: ImportSource | null;
  /** The source of the score now in `score`; unlike `source`, a pending or failed import does not change it. */
  loadedSource: ImportSource | null;
  requestId: number;
  /**
   * Plain-language notes about how the score now in `score` was read, shown only when the import had to recover from
   * something (a text encoding that could not be honoured). Absent when there is nothing to say; replaced by each new success.
   */
  warnings?: string[];
}

export type ImportAction =
  | { type: 'start'; requestId: number; source: ImportSource }
  | { type: 'success'; requestId: number; score: Score; view: ScoreView; warnings?: string[] }
  | { type: 'failure'; requestId: number; error: { code: ImportErrorCode; message: string } };

export const initialImportState: ImportState = {
  status: 'idle',
  score: null,
  view: null,
  error: null,
  source: null,
  loadedSource: null,
  requestId: 0,
};

const GUIDANCE_FILE = 'Choose a .mxl, .musicxml or .xml file that is not empty and is within the size limit.';
const GUIDANCE_DAMAGED =
  'The file looks damaged or is not readable MusicXML. Export it again from your notation program and try once more.';
const GUIDANCE_BAR =
  'A bar in this file is shorter or longer than its time signature, so its timing cannot be read with certainty. If it is a pickup (the music starts part-way through a bar), mark it as a pickup in your notation program. Otherwise complete the bar with rests. Then export the file again.';
const GUIDANCE_UNSUPPORTED =
  'This version reads chords, grace notes, transposing parts, up to two staves in a part, up to four voices on one staff, and voices and chords that cross between the two staves of a part. It does not read unpitched (percussion) notes, more than two staves in a part, a change of transposition, non-traditional keys, unusual chord notation, or hidden notes on a shared staff (on a one-voice staff they are read as ordinary notes). Simplify the score or export a simpler version.';
const GUIDANCE_PDF =
  'Convert the PDF to MusicXML on your own computer with Audiveris, a free music-recognition program, then import the MusicXML file here.';
const GUIDANCE_LOAD = 'Check your connection and reload the page.';
const GUIDANCE_INTERNAL = 'Try again. If it keeps happening, please report it.';

/** Short plain-language next step for an error code. Exhaustive over ImportErrorCode. */
export function guidanceFor(code: ImportErrorCode): string {
  switch (code) {
    case 'FILE_UNSUPPORTED_EXTENSION':
    case 'FILE_EMPTY':
    case 'FILE_TOO_LARGE':
      return GUIDANCE_FILE;
    case 'FILE_PDF_NOT_SUPPORTED':
      return GUIDANCE_PDF;
    case 'MXL_INVALID_ZIP':
    case 'MXL_MISSING_CONTAINER':
    case 'MXL_NO_ROOTFILE':
    case 'MXL_ROOTFILE_NOT_FOUND':
    case 'XML_MALFORMED':
    case 'XML_NOT_MUSICXML':
    case 'DURATION_UNKNOWN_TYPE':
    case 'DURATION_INVALID_DOT_COUNT':
    case 'TIME_SIG_INVALID':
    case 'SCORE_BUILD_ERROR':
      return GUIDANCE_DAMAGED;
    case 'MEASURE_DURATION_MISMATCH':
      return GUIDANCE_BAR;
    case 'XML_TIMEWISE_UNSUPPORTED':
      return 'This file uses the timewise MusicXML layout, which is not supported. Export it again as a standard (partwise) MusicXML or .mxl file.';
    case 'UNSUPPORTED_CHORD':
    case 'UNSUPPORTED_VOICE_STRUCTURE':
    case 'UNSUPPORTED_NOTE_DURATION':
    case 'UNSUPPORTED_NOTATION':
      return GUIDANCE_UNSUPPORTED;
    case 'SAMPLE_NOT_FOUND':
    case 'PARSER_LOAD_FAILED':
      return GUIDANCE_LOAD;
    case 'PARSER_NOT_IMPLEMENTED':
    case 'INTERNAL_ERROR':
      return GUIDANCE_INTERNAL;
  }
}

export function importReducer(state: ImportState, action: ImportAction): ImportState {
  switch (action.type) {
    case 'start':
      // Keeps any loaded score and view so they stay visible while a new import runs.
      return { ...state, status: 'loading', error: null, source: action.source, requestId: action.requestId };
    case 'success':
      if (action.requestId !== state.requestId || state.status !== 'loading') return state;
      {
        const { warnings: _previous, ...rest } = state;
        void _previous;
        return {
          ...rest,
          status: 'loaded',
          score: action.score,
          view: action.view,
          error: null,
          loadedSource: state.source,
          ...(action.warnings !== undefined && action.warnings.length > 0 ? { warnings: action.warnings } : {}),
        };
      }
    case 'failure':
      if (action.requestId !== state.requestId || state.status !== 'loading') return state;
      return {
        ...state,
        status: 'error',
        error: {
          code: action.error.code,
          message: action.error.message,
          guidance: guidanceFor(action.error.code),
        },
      };
  }
}

/**
 * Text for the polite live region. Empty in the error state: the role="alert" box announces
 * the failure, and repeating it here would make screen readers say it twice.
 */
export function liveStatusText(status: ImportState['status'], source: ImportSource | null, progress: string | null = null): string {
  const label = source?.label ?? 'score';
  switch (status) {
    case 'loading':
      // `progress` names the step of a long import (for example "Reading the parts (3 of 12)…"); a quick import has none.
      return progress === null ? `Loading ${label}…` : `Loading ${label}… ${progress}`;
    case 'loaded':
      return `Loaded ${label}.`;
    case 'error':
      return '';
    case 'idle':
      return 'Choose a file or a sample to begin.';
  }
}

/** Official Audiveris releases page. Look-alike .com and .net sites are not Audiveris (its README warns about them). */
export const AUDIVERIS_RELEASES_URL = 'https://github.com/Audiveris/audiveris/releases';

/** Steps for converting a PDF with Audiveris (D-041). Nothing is uploaded: every step runs on the user's computer. */
export const PDF_CONVERSION_STEPS: readonly string[] = [
  'Open the PDF in Audiveris on your computer.',
  'Compare the recognised music with the PDF and correct any mistakes in Audiveris, especially notes, rhythms, ties, lyrics and which notes belong to each part.',
  'Export the result from Audiveris as MusicXML.',
  'Import the exported .musicxml, .xml or .mxl file here.',
];

export const PDF_CONVERSION_NOTES: readonly string[] = [
  'Music recognition is not perfect. Mistakes can remain after conversion, so check the score before you rely on it.',
  'If a staff holds two or more parts, as many hymn books do, each part is shown as its own row (1a, 1b and so on), without Soprano, Alto, Tenor or Bass names. Beats a part does not write are shown as rests only where the whole staff rests; elsewhere they are marked ? and not played.',
  'Your PDF stays on this device. Clef2Do does not upload it or read its contents.',
];

/** Extra numbered steps and notes for an error, or null when the single next step is enough. */
export function conversionHelpFor(code: ImportErrorCode): { steps: readonly string[]; notes: readonly string[] } | null {
  return code === 'FILE_PDF_NOT_SUPPORTED' ? { steps: PDF_CONVERSION_STEPS, notes: PDF_CONVERSION_NOTES } : null;
}

/**
 * What the error box says about the score still on screen after a failed import. It names both files so
 * the old score is never taken for the file that failed. Null when no score is shown.
 */
export function previousScoreNotice(failed: ImportSource | null, shown: ImportSource | null): string | null {
  if (shown === null) return null;
  const what = (source: ImportSource): string => `“${source.label.slice(0, 80)}”`;
  if (failed === null) return `The score still shown is ${what(shown)}.`;
  if (failed.label === shown.label) return `${what(failed)} was not loaded. The earlier copy of ${what(shown)} is still shown below; the new upload failed.`;
  return `${what(failed)} was not loaded. The score still shown below is the previous one, ${what(shown)}, not ${what(failed)}.`;
}

/** Names the file that failed when there is no earlier score on screen, so every failed upload says which file it was. */
export function failedSourceNotice(failed: ImportSource | null): string | null {
  if (failed === null) return null;
  return `“${failed.label.slice(0, 80)}” was not loaded.`;
}

export function errorTitle(kind: ImportSource['kind']): string {
  switch (kind) {
    case 'file':
      return 'This file could not be imported.';
    case 'sample':
      return 'This sample could not be loaded.';
  }
}
