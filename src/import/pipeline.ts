// Pipeline coordinator (task 4.2; design section 1). Never throws to the caller.
import type { Score } from '../music/types.ts';
import { buildScore } from '../music/buildScore.ts';
import { decompressMxl } from './decompressMxl.ts';
import { ImportError } from './errors.ts';
import { readFile } from './readFile.ts';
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

/** Stages 3-5: validate, parse (lazily loaded), build. */
async function runXmlStages(xml: string): Promise<PipelineResult<Score>> {
  const validated = await runStage(() => validateXml(xml));
  if (!validated.ok) return validated;

  // The ONLY import of the parser in production code (static specifier so Vite splits a chunk).
  const parsed = await runStage(async () => {
    const { parseMusicXml } = await import('./parseMusicXml.ts').catch(() => {
      throw new ImportError(
        'PARSER_LOAD_FAILED',
        'Could not load the parser module. Check your connection and reload the page.',
      );
    });
    return parseMusicXml(validated.value);
  });
  if (!parsed.ok) return parsed;

  return runStage(() => buildScore(parsed.value));
}

export async function runImportPipeline(file: File): Promise<PipelineResult<Score>> {
  const content = await runStage(() => readFile(file));
  if (!content.ok) return content;

  const xml = await runStage(() =>
    content.value.kind === 'binary' ? decompressMxl(content.value.data) : content.value.data,
  );
  if (!xml.ok) return xml;

  return runXmlStages(xml.value);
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
