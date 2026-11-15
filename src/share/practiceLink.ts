// Practice links for bundled samples (D-039 item 2). The fragment holds only the sample name and
// view settings, never a user's score content or file name (D-039 item 3). Pure: no DOM.

export const MIN_SHIFT = -6;
export const MAX_SHIFT = 6;

export interface PracticeSettings {
  sample: string;
  /** Semitones, an integer from -6 to +6 (0 when absent or invalid). */
  shift: number;
  /** A voice name such as 'Alto', or null for all parts. */
  part: string | null;
}

export interface PracticeLinkContext {
  /** Names of the bundled samples. */
  samples: readonly string[];
  /** Voice names the loaded part list may contain. */
  partNames: readonly string[];
}

/** `baseUrl` is the page URL; any existing fragment is replaced. Zero shift and no part are omitted. */
export function buildPracticeLink(baseUrl: string, settings: PracticeSettings): string {
  const hashAt = baseUrl.indexOf('#');
  const base = hashAt === -1 ? baseUrl : baseUrl.slice(0, hashAt);
  const params = new URLSearchParams();
  params.set('sample', settings.sample);
  if (Number.isInteger(settings.shift) && settings.shift !== 0) params.set('shift', String(settings.shift));
  if (settings.part !== null) params.set('part', settings.part);
  return `${base}#${params.toString()}`;
}

/** Validated settings, or null when the fragment does not name a known sample. Bad values are ignored. */
export function parsePracticeLink(hash: string, context: PracticeLinkContext): PracticeSettings | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const sample = params.get('sample');
  if (sample === null || !context.samples.includes(sample)) return null;

  let shift = 0;
  const rawShift = params.get('shift');
  if (rawShift !== null && /^[+-]?\d{1,2}$/.test(rawShift)) {
    const value = Number(rawShift);
    if (value >= MIN_SHIFT && value <= MAX_SHIFT) shift = value === 0 ? 0 : value; // normalises -0
  }

  const rawPart = params.get('part');
  const part = rawPart !== null && context.partNames.includes(rawPart) ? rawPart : null;
  return { sample, shift, part };
}

/**
 * The part to put in a practice link for the chosen "my part". A link can only name a voice such
 * as 'Alto', so a chosen part without one (for example a voice split from a shared staff, D-042)
 * is left out and reported as omitted, never replaced by a guessed voice.
 */
export function practiceLinkPart(chosen: { voice: string | null } | null): { part: string | null; omitted: boolean } {
  if (chosen === null) return { part: null, omitted: false };
  return chosen.voice === null ? { part: null, omitted: true } : { part: chosen.voice, omitted: false };
}

export const PART_OMITTED_NOTE =
  'It does not include your part choice, because that part has no Soprano, Alto, Tenor or Bass name.';

/** Status text after copying a practice link. */
export function linkCopiedMessage(partOmitted: boolean): string {
  return partOmitted ? `Link copied. ${PART_OMITTED_NOTE}` : 'Link copied';
}

/** Status text when the link could not be copied and is shown for manual copying. */
export function manualCopyMessage(partOmitted: boolean): string {
  const base = 'Could not copy automatically. Copy the link below.';
  return partOmitted ? `${base} ${PART_OMITTED_NOTE}` : base;
}

