// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ImportError } from '../errors.ts';
import { loadSampleScore, runImportPipeline } from '../pipeline.ts';
import type { PipelineResult } from '../pipeline.ts';
import { ATTRS, measureXml, noteXml, restXml, singlePart } from './musicXmlBuilders.ts';
import { buildZip, containerXml, enc } from './zipFixtures.ts';

const GOOD_MEASURE = measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + restXml());
const GOOD_XML = singlePart(GOOD_MEASURE);

function xmlFile(content: string, name = 'score.musicxml'): File {
  return new File([content], name, { type: 'application/xml' });
}

function failure<T>(result: PipelineResult<T>): ImportError {
  if (result.ok) throw new Error('expected a failed result');
  return result.error;
}

afterEach(() => {
  vi.doUnmock('../parseMusicXml.ts');
  vi.doUnmock('../samples/index.ts');
});

describe('runImportPipeline success', () => {
  it('imports a small .musicxml file', async () => {
    const result = await runImportPipeline(xmlFile(GOOD_XML));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parts).toHaveLength(1);
    expect(result.value.parts[0]?.voice).toBe('Soprano');
    expect(result.value.parts[0]?.measures).toHaveLength(1);
  });

  it('imports a .xml file', async () => {
    const result = await runImportPipeline(xmlFile(GOOD_XML, 'score.xml'));
    expect(result.ok).toBe(true);
  });

  it('imports a .mxl file', async () => {
    const zip = await buildZip([
      { name: 'META-INF/container.xml', data: enc(containerXml('score.xml')) },
      { name: 'score.xml', data: enc(GOOD_XML) },
    ]);
    const result = await runImportPipeline(new File([zip], 'score.mxl'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parts).toHaveLength(1);
  });
});

describe('runImportPipeline failures propagate typed codes', () => {
  it('FILE_UNSUPPORTED_EXTENSION', async () => {
    const result = await runImportPipeline(new File(['x'], 'score.docx'));
    expect(failure(result).code).toBe('FILE_UNSUPPORTED_EXTENSION');
    expect(failure(result)).toBeInstanceOf(ImportError);
  });

  it('FILE_PDF_NOT_SUPPORTED for a PDF (D-041)', async () => {
    const result = await runImportPipeline(new File(['%PDF-1.7'], 'score.pdf'));
    expect(failure(result).code).toBe('FILE_PDF_NOT_SUPPORTED');
    expect(failure(result)).toBeInstanceOf(ImportError);
  });

  it('FILE_EMPTY', async () => {
    const result = await runImportPipeline(new File([], 'score.musicxml'));
    expect(failure(result).code).toBe('FILE_EMPTY');
  });

  it('MXL_INVALID_ZIP for a corrupt .mxl', async () => {
    const result = await runImportPipeline(new File(['not a zip at all'], 'score.mxl'));
    expect(failure(result).code).toBe('MXL_INVALID_ZIP');
  });

  it('XML_MALFORMED', async () => {
    const result = await runImportPipeline(xmlFile('<score-partwise><part-list></score-partwise>'));
    expect(failure(result).code).toBe('XML_MALFORMED');
  });

  it('XML_NOT_MUSICXML', async () => {
    const result = await runImportPipeline(xmlFile('<html><body/></html>'));
    expect(failure(result).code).toBe('XML_NOT_MUSICXML');
  });

  it('UNSUPPORTED_CHORD from the parser', async () => {
    const xml = singlePart(measureXml('1', ATTRS + noteXml() + noteXml('<chord/>', 'E', 2, 'eighth') + noteXml() + noteXml() + noteXml()));
    const result = await runImportPipeline(xmlFile(xml));
    expect(failure(result).code).toBe('UNSUPPORTED_CHORD');
  });

  it('SCORE_BUILD_ERROR from buildScore when no divisions are declared', async () => {
    const xml = singlePart(measureXml('1', noteXml() + noteXml() + noteXml() + noteXml()));
    const result = await runImportPipeline(xmlFile(xml));
    expect(failure(result).code).toBe('SCORE_BUILD_ERROR');
  });

  it('never throws, even for a file whose reading rejects', async () => {
    const broken = new File(['x'], 'score.musicxml');
    // Text files are read as bytes since D3 (arrayBuffer); text() is kept rejecting too.
    for (const method of ['text', 'arrayBuffer']) {
      Object.defineProperty(broken, method, { value: () => Promise.reject(new TypeError('read failed')) });
    }
    const result = await runImportPipeline(broken);
    expect(failure(result).code).toBe('INTERNAL_ERROR');
  });
});

describe('parser module failures', () => {
  it('INTERNAL_ERROR for a non-ImportError thrown by the parser', async () => {
    vi.doMock('../parseMusicXml.ts', () => ({
      parseMusicXml: () => {
        throw new TypeError('boom');
      },
    }));
    const result = await runImportPipeline(xmlFile(GOOD_XML));
    const error = failure(result);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toContain('boom');
    expect(error.message.length).toBeLessThanOrEqual(200);
  });

  it('truncates a very long non-ImportError message to 200 characters', async () => {
    vi.doMock('../parseMusicXml.ts', () => ({
      parseMusicXml: () => {
        throw new Error('x'.repeat(1000));
      },
    }));
    const result = await runImportPipeline(xmlFile(GOOD_XML));
    expect(failure(result).code).toBe('INTERNAL_ERROR');
    expect(failure(result).message.length).toBeLessThanOrEqual(200);
  });

  it('PARSER_LOAD_FAILED when the parser module cannot be loaded', async () => {
    vi.doMock('../parseMusicXml.ts', () => {
      throw new Error('chunk load failed');
    });
    const result = await runImportPipeline(xmlFile(GOOD_XML));
    expect(failure(result).code).toBe('PARSER_LOAD_FAILED');
  });

  it('PARSER_NOT_IMPLEMENTED propagates from the parser', async () => {
    vi.doMock('../parseMusicXml.ts', () => ({
      parseMusicXml: () => {
        throw new ImportError('PARSER_NOT_IMPLEMENTED', 'The parser is not implemented yet.');
      },
    }));
    const result = await runImportPipeline(xmlFile(GOOD_XML));
    expect(failure(result).code).toBe('PARSER_NOT_IMPLEMENTED');
  });

  it('loadSampleScore also reports PARSER_LOAD_FAILED', async () => {
    vi.doMock('../parseMusicXml.ts', () => {
      throw new Error('chunk load failed');
    });
    const result = await loadSampleScore('alleluia');
    expect(failure(result).code).toBe('PARSER_LOAD_FAILED');
  });
});

describe('loadSampleScore', () => {
  it('loads a known sample', async () => {
    const result = await loadSampleScore('alleluia');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.parts).toHaveLength(4);
  });

  it('SAMPLE_NOT_FOUND for an unknown name', async () => {
    const result = await loadSampleScore('no-such-sample');
    expect(failure(result).code).toBe('SAMPLE_NOT_FOUND');
  });

  it('SAMPLE_NOT_FOUND for the empty string and prototype property names', async () => {
    expect(failure(await loadSampleScore('')).code).toBe('SAMPLE_NOT_FOUND');
    expect(failure(await loadSampleScore('constructor')).code).toBe('SAMPLE_NOT_FOUND');
    expect(failure(await loadSampleScore('__proto__')).code).toBe('SAMPLE_NOT_FOUND');
  });

  it('SAMPLE_NOT_FOUND names the unknown sample, truncated, within 200 chars', async () => {
    const error = failure(await loadSampleScore('no-such-sample'));
    expect(error.message).toContain('no-such-sample');
    const long = failure(await loadSampleScore('z'.repeat(500)));
    expect(long.message).toContain('z'.repeat(40));
    expect(long.message).not.toContain('z'.repeat(41));
    expect(long.message.length).toBeLessThanOrEqual(200);
  });

  it('does not load the sample registry for an unknown name', async () => {
    vi.doMock('../samples/index.ts', () => {
      throw new Error('registry must not load');
    });
    try {
      expect(failure(await loadSampleScore('nope')).code).toBe('SAMPLE_NOT_FOUND');
    } finally {
      vi.doUnmock('../samples/index.ts');
    }
  });

  it('a failed registry import for a valid name is a typed PARSER_LOAD_FAILED with a sample message', async () => {
    vi.doMock('../samples/index.ts', () => {
      throw new Error('chunk load failed');
    });
    const error = failure(await loadSampleScore('alleluia'));
    expect(error.code).toBe('PARSER_LOAD_FAILED');
    expect(error.message).toContain('sample');
    expect(error.message).not.toContain('chunk load failed');
    expect(error.message.length).toBeLessThanOrEqual(200);
  });
});
