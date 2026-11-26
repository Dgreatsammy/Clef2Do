// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImportPanel from '../ImportPanel.tsx';
import { ACCEPT } from '../importAccept.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('import file input accept list (D-075)', () => {
  const tokens = ACCEPT.split(',');
  // The open guide asks for the library catalogue. There is no network here.
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists every supported extension', () => {
    for (const ext of ['.mxl', '.musicxml', '.xml', '.pdf']) expect(tokens).toContain(ext);
  });

  it('lists the generic types phone pickers report for .mxl and .musicxml', () => {
    for (const type of ['application/octet-stream', 'application/zip', 'application/x-zip-compressed']) {
      expect(tokens).toContain(type);
    }
  });

  it('keeps the MusicXML and PDF MIME types', () => {
    for (const type of [
      'application/vnd.recordare.musicxml+xml',
      'application/vnd.recordare.musicxml',
      'application/xml',
      'text/xml',
      'application/pdf',
    ]) {
      expect(tokens).toContain(type);
    }
  });

  it('has no blanks or duplicates', () => {
    expect(tokens.every((t) => t.trim() === t && t !== '')).toBe(true);
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it('puts the list on the one file input', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        createElement(ImportPanel, {
          status: 'idle',
          source: null,
          error: null,
          hasScore: false,
          onImportFile: () => undefined,
          onImportSample: () => undefined,
        }),
      );
    });
    const inputs = container.querySelectorAll('input[type=file]');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.getAttribute('accept')).toBe(ACCEPT);
    act(() => root.unmount());
    container.remove();
  });
});
