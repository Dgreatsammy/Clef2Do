// Pipeline coordinator (task 4.2; design section 1). Never throws to the caller.
import type { Score } from '../music/types.ts';
import type { RawPart, RawScore } from './types.ts';
import { buildScore } from '../music/buildScore.ts';
import { decompressMxl } from './decompressMxl.ts';
import { ImportError } from './errors.ts';
import { LARGE_DOCUMENT_CHARS, createStepper } from './progress.ts';
import type { ImportProgress, Stepper } from './progress.ts';
import { readFile } from './readFile.ts';
import { selectChoirParts } from './selectChoirParts.ts';
import { SAMPLE_CATALOGUE } from './samples/catalogue.ts';
import { validateXmlDocument } from './validateXml.ts';

export type PipelineResult<T> =
  /** `warnings` are plain-language notes for the user about something the import had to recover from (a text encoding that could not be honoured); absent when there is nothing to say. */
  | { ok: true; value: T; warnings?: string[] }
  | { ok: false; error: ImportError };

export interface ImportOptions {
  /** Called with a plain-language description of the step the import is on, for a large file; never called for a small one's fast steps. */
  onProgress?: ImportProgress;
}

const MAX_MESSAGE = 200;

function toImportError(err: unknown): ImportError {
  if (err instanceof ImportError) return err;
  let text: string;
  try {
    text = err instanceof Error ? err.message : String(err);
  } catch {
    text = 'unknown error';
  }
  return new ImportError('INTERNAL_ERROR', `Unexpected error: ${text}`.slice(0, MAX_MESSAGE));
}

async function runStage<T>(fn: () => Promise<T> | T): Promise<PipelineResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err: unknown) {
    return { ok: false, error: toImportError(err) };
  }
}

/** Stage 4: parse (lazily loaded); `partIds` limits the parts read (D-047). The DOM is the one built by stage 3. */
async function parseOnly(doc: Document, fallbackTitle: string, stepper: Stepper, partIds?: readonly string[]): Promise<PipelineResult<RawScore>> {
  // The ONLY import of the parser in production code (static specifier so Vite splits a chunk).
  return runStage(async () => {
    const parser = await import('./parseMusicXml.ts').catch(() => {
      throw new ImportError(
        'PARSER_LOAD_FAILED',
        'Could not load the parser module. Check your connection and reload the page.',
      );
    });
    const options = partIds === undefined ? { fallbackTitle } : { partIds, fallbackTitle };
    if (!stepper.isLarge()) return parser.parseMusicXml(doc, options);
    // A large score gives the browser a turn after every part, so the page keeps repainting and answering input.
    return parser.parseMusicXmlAsync(doc, options, (done, total) => (total > 1 ? stepper.step(`Reading the parts (${done} of ${total})…`, true) : Promise.resolve()));
  });
}

/** Stage 5: build; `strict` is the reading before D-090 (see `BuildScoreOptions`). */
function buildStage(parsed: PipelineResult<RawScore>, strict: boolean): Promise<PipelineResult<Score>> | PipelineResult<Score> {
  return parsed.ok ? runStage(() => buildScore(parsed.value, { strict })) : parsed;
}

/** The ids of the one Soprano, Alto, Tenor and Bass part of a multi-part file, else null (D-047). */
async function choirPartIds(doc: Document): Promise<string[] | null> {
  const listed = await runStage(async () => {
    const { listParts } = await import('./parseMusicXml.ts');
    return listParts(doc);
  });
  return listed.ok ? selectChoirParts(listed.value) : null;
}

/** True when the part, or the voice split from it, has a note, rest or chord tone written on another staff than its own (D4). */
function usesCrossStaff(part: RawPart): boolean {
  return part.measures.some((m) =>
    m.events.some((e) => e.kind !== 'unresolved' && (e.writtenStaff !== undefined || (e.kind === 'note' && e.chordTones?.some((t) => t.writtenStaff !== undefined) === true))),
  );
}

/**
 * True when the file names a choir set (`ids`) and only its other parts need the cross-staff reading (D4). The reading
 * before D4 refused such a file whole and imported the choir parts alone, so it still does: a file that imported before
 * gives the same score. A file whose choir parts themselves cross staves, or that has no choir set, is read whole.
 */
function crossStaffOnlyOutsideChoir(parsed: RawScore, ids: string[]): boolean {
  const sourceOf = (p: RawPart): string => p.voiceSplit?.sourceId ?? p.id;
  const choir = parsed.parts.filter((p) => ids.includes(sourceOf(p)));
  return !choir.some(usesCrossStaff) && parsed.parts.some((p) => !ids.includes(sourceOf(p)) && usesCrossStaff(p));
}

/** Stages 4-5: parse, build. The document was parsed once, in stage 3, and is read again for each retry, never parsed again. */
async function runDocumentStages(doc: Document, fallbackTitle: string, stepper: Stepper): Promise<PipelineResult<Score>> {
  // The strict reading goes first (D-090), so a file that imported before the "read bars as written" rule gives
  // exactly the same score: whole file, then the choir-only retry. Only a file both of them refuse is read as written.
  await stepper.step('Reading the score…');
  const wholeParsed = await parseOnly(doc, fallbackTitle, stepper);
  if (!wholeParsed.ok && wholeParsed.error.code === 'PARSER_LOAD_FAILED') return wholeParsed;
  await stepper.step('Building the score…');
  const ids = await choirPartIds(doc);
  // D4: a choir file whose extra parts are readable only through the cross-staff reading keeps the choir-only import.
  const choirOnly = wholeParsed.ok && ids !== null && crossStaffOnlyOutsideChoir(wholeParsed.value, ids);
  if (!choirOnly) {
    const strictWhole = await buildStage(wholeParsed, true);
    if (strictWhole.ok) return strictWhole;
  }

  // D-047: a file with more than four parts that names one Soprano, Alto, Tenor and Bass part is
  // retried with only those parts, so an unsupported instrument part cannot block the choir.
  const choirParsed = ids === null ? null : await parseOnly(doc, fallbackTitle, stepper, ids);
  if (choirParsed !== null) {
    const strictChoir = await buildStage(choirParsed, true);
    if (strictChoir.ok) return strictChoir;
  }

  // D-090: read the bars as written. The error of the whole-file reading is reported when that does not work either.
  // A file kept to its choir parts by D4 reads them as written first, as it did before.
  if (choirOnly && choirParsed !== null) {
    const choir = await buildStage(choirParsed, false);
    if (choir.ok) return choir;
  }
  const whole = await buildStage(wholeParsed, false);
  if (whole.ok) return whole;
  if (choirParsed !== null && !choirOnly) {
    const choir = await buildStage(choirParsed, false);
    if (choir.ok) return choir;
  }
  return whole;
}

/** Stages 3-5 for a document's text: validate it into a DOM once, then parse and build from that DOM. */
async function runXmlStages(xml: string, fallbackTitle: string, stepper: Stepper): Promise<PipelineResult<Score>> {
  const validated = await runStage(() => {
    stepper.setLarge(xml.length > LARGE_DOCUMENT_CHARS);
    return validateXmlDocument(xml);
  });
  if (!validated.ok) return validated;
  return runDocumentStages(validated.value, fallbackTitle, stepper);
}

/** A file name without its MusicXML extension, the title of last resort (D-074). */
export function titleFromFileName(name: string): string {
  return name.replace(/\.(musicxml|mxl|xml)$/i, '').trim();
}

export async function runImportPipeline(file: File, options: ImportOptions = {}): Promise<PipelineResult<Score>> {
  const stepper = createStepper(options.onProgress);
  // The document's text is only inside this function: once the DOM is built the text (up to 50 MB) can be released.
  const loaded = await runStage(async () => {
    const content = await readFile(file);
    const warnings = content.kind === 'text' && content.warning !== undefined ? [content.warning] : [];
    let xml: string;
    if (content.kind === 'binary') {
      stepper.setLarge(content.data.byteLength > 100_000);
      await stepper.step('Unpacking the file…');
      xml = await decompressMxl(content.data);
    } else {
      xml = content.data;
    }
    stepper.setLarge(xml.length > LARGE_DOCUMENT_CHARS);
    await stepper.step('Reading the XML…');
    return { doc: validateXmlDocument(xml), warnings };
  });
  if (!loaded.ok) return loaded;
  const result = await runDocumentStages(loaded.value.doc, titleFromFileName(file.name), stepper);
  return result.ok && loaded.value.warnings.length > 0 ? { ...result, warnings: loaded.value.warnings } : result;
}

/** Reads a bundled sample's MusicXML through the lazily loaded registry (D-013, D-027). */
async function readSampleXml(name: string): Promise<string> {
  if (!SAMPLE_CATALOGUE.some((entry) => entry.name === name)) {
    throw new ImportError('SAMPLE_NOT_FOUND', `The sample score "${name.slice(0, 40)}" is not available.`);
  }
  const { SAMPLE_SCORES } = await import('./samples/index.ts').catch(() => {
    throw new ImportError(
      'PARSER_LOAD_FAILED',
      'Could not load the sample scores. Check your connection and reload the page.',
    );
  });
  const content = Object.hasOwn(SAMPLE_SCORES, name) ? SAMPLE_SCORES[name] : undefined;
  if (content === undefined) {
    throw new ImportError('SAMPLE_NOT_FOUND', `The sample score "${name.slice(0, 40)}" is not available.`);
  }
  return content;
}

/** The sample's MusicXML text for sharing, or null when it cannot be loaded. */
export async function loadSampleXml(name: string): Promise<string | null> {
  try {
    return await readSampleXml(name);
  } catch {
    return null;
  }
}

export async function loadSampleScore(name: string): Promise<PipelineResult<Score>> {
  const xml = await runStage(() => readSampleXml(name));
  if (!xml.ok) return xml;

  return runXmlStages(xml.value, '', createStepper(undefined));
}
