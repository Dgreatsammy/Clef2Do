// Pipeline coordinator (task 4.2; design section 1). Never throws to the caller.
import type { Score } from '../music/types.ts';
import type { RawScore } from './types.ts';
import { buildScore } from '../music/buildScore.ts';
import { decompressMxl } from './decompressMxl.ts';
import { ImportError } from './errors.ts';
import { readFile } from './readFile.ts';
import { selectChoirParts } from './selectChoirParts.ts';
import { SAMPLE_CATALOGUE } from './samples/catalogue.ts';
import { validateXml } from './validateXml.ts';

export type PipelineResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ImportError };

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

/** Stage 4: parse (lazily loaded); `partIds` limits the parts read (D-047). */
async function parseOnly(xml: string, fallbackTitle: string, partIds?: readonly string[]): Promise<PipelineResult<RawScore>> {
  // The ONLY import of the parser in production code (static specifier so Vite splits a chunk).
  return runStage(async () => {
    const { parseMusicXml } = await import('./parseMusicXml.ts').catch(() => {
      throw new ImportError(
        'PARSER_LOAD_FAILED',
        'Could not load the parser module. Check your connection and reload the page.',
      );
    });
    return parseMusicXml(xml, partIds === undefined ? { fallbackTitle } : { partIds, fallbackTitle });
  });
}

/** Stage 5: build; `strict` is the reading before D-090 (see `BuildScoreOptions`). */
function buildStage(parsed: PipelineResult<RawScore>, strict: boolean): Promise<PipelineResult<Score>> | PipelineResult<Score> {
  return parsed.ok ? runStage(() => buildScore(parsed.value, { strict })) : parsed;
}

/** The ids of the one Soprano, Alto, Tenor and Bass part of a multi-part file, else null (D-047). */
async function choirPartIds(xml: string): Promise<string[] | null> {
  const listed = await runStage(async () => {
    const { listParts } = await import('./parseMusicXml.ts');
    return listParts(xml);
  });
  return listed.ok ? selectChoirParts(listed.value) : null;
}

/** Stages 3-5: validate, parse, build. */
async function runXmlStages(xml: string, fallbackTitle = ''): Promise<PipelineResult<Score>> {
  const validated = await runStage(() => validateXml(xml));
  if (!validated.ok) return validated;

  // The strict reading goes first (D-090), so a file that imported before the "read bars as written" rule gives
  // exactly the same score: whole file, then the choir-only retry. Only a file both of them refuse is read as written.
  const wholeParsed = await parseOnly(validated.value, fallbackTitle);
  if (!wholeParsed.ok && wholeParsed.error.code === 'PARSER_LOAD_FAILED') return wholeParsed;
  const strictWhole = await buildStage(wholeParsed, true);
  if (strictWhole.ok) return strictWhole;

  // D-047: a file with more than four parts that names one Soprano, Alto, Tenor and Bass part is
  // retried with only those parts, so an unsupported instrument part cannot block the choir.
  const ids = await choirPartIds(validated.value);
  const choirParsed = ids === null ? null : await parseOnly(validated.value, fallbackTitle, ids);
  if (choirParsed !== null) {
    const strictChoir = await buildStage(choirParsed, true);
    if (strictChoir.ok) return strictChoir;
  }

  // D-090: read the bars as written. The error of the whole-file reading is reported when that does not work either.
  const whole = await buildStage(wholeParsed, false);
  if (whole.ok) return whole;
  if (choirParsed !== null) {
    const choir = await buildStage(choirParsed, false);
    if (choir.ok) return choir;
  }
  return whole;
}

/** A file name without its MusicXML extension, the title of last resort (D-074). */
export function titleFromFileName(name: string): string {
  return name.replace(/\.(musicxml|mxl|xml)$/i, '').trim();
}

export async function runImportPipeline(file: File): Promise<PipelineResult<Score>> {
  const content = await runStage(() => readFile(file));
  if (!content.ok) return content;

  if (content.value.kind === 'text' && content.value.warning !== undefined) console.warn(content.value.warning);
  const xml = await runStage(() =>
    content.value.kind === 'binary' ? decompressMxl(content.value.data) : content.value.data,
  );
  if (!xml.ok) return xml;

  return runXmlStages(xml.value, titleFromFileName(file.name));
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

  return runXmlStages(xml.value);
}
