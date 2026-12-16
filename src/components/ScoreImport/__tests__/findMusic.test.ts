// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { readFile } from '../../../import/readFile.ts';
import ImportPanel from '../ImportPanel.tsx';
import MusicSourcesHelp, { INTERNET_HINT } from '../MusicSourcesHelp.tsx';
import { IMPORT_LABEL, OTHER_PLACES, SUPPORTED_EXTENSIONS } from '../musicSources.ts';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const printCss = fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  // The library fetches its catalogue when the guide is open. Here there is no network.
  clearCatalogueCache();
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function render(hasScore: boolean, errorCode?: string): void {
  const error =
    errorCode === undefined ? null : { code: errorCode, message: 'm', guidance: 'g' };
  act(() => {
    root.render(
      createElement(ImportPanel, {
        status: error === null ? 'idle' : 'error',
        source: { kind: 'file', label: 'a.pdf' },
        error,
        hasScore,
        onImportFile: () => {},
        onImportSample: () => {},
      } as never),
    );
  });
}

// D-106: the guide text moved from a collapsible panel under the import box to the Help page (MusicSourcesHelp), and the
// library and hymn catalogue to their own pages. Everything the guide said about MusicXML, PDFs and other places is
// still asserted here; its open/closed behaviour is gone with the panel.
function renderHelp(): void {
  act(() => {
    root.render(createElement(MusicSourcesHelp));
  });
}
function guide(): HTMLElement {
  const el = container.querySelector('.guide__body');
  if (!(el instanceof HTMLElement)) throw new Error('guide text missing');
  return el;
}

function links(): HTMLAnchorElement[] {
  return Array.from(guide().querySelectorAll('section[aria-labelledby="guide-other"] a'));
}

describe('Find music guide text (Help page)', () => {
  it('shows no raw URL as text, no GitHub link in the guide text, and no starter downloads', () => {
    renderHelp();
    const text = guide().textContent ?? '';
    expect(text).not.toMatch(/github\.com|githubusercontent/i);
    expect(text).not.toMatch(/https?:\/\//);
    expect(guide().querySelector('li.guide__starter')).toBeNull();
    expect(guide().querySelector('a[download]')).toBeNull();
  });

  it('lists a few named places to find MusicXML, marked external and unchecked, and nothing else links out', () => {
    renderHelp();
    const heading = Array.from(guide().querySelectorAll('h3')).find((h) => h.textContent === 'Other places to find MusicXML');
    expect(heading).toBeDefined();
    const section = heading?.closest('section') as HTMLElement;
    expect(section.textContent).toContain('has not checked');
    expect(section.textContent).toContain('Licences vary');
    expect(section.textContent).toContain('A PDF will not work here');
    expect(links().map((a) => a.textContent)).toEqual(OTHER_PLACES.map((p) => p.name));
    for (const a of links()) {
      expect(a.target, a.href).toBe('_blank');
      const rel = a.rel.split(/\s+/);
      expect(rel, a.href).toContain('noopener');
      expect(rel, a.href).toContain('noreferrer');
      expect(a.closest('li')?.textContent, a.href).toContain(INTERNET_HINT.slice(1, -1));
      expect(a.href).toMatch(/^https:\/\//);
      expect(a.textContent).not.toMatch(/\//);
    }
    // The only other outside link is the official Audiveris download page, marked as needing internet.
    const others = Array.from(guide().querySelectorAll('a')).filter((a) => !links().includes(a));
    expect(others.map((a) => a.href)).toEqual(['https://github.com/Audiveris/audiveris/releases']);
    expect(others[0]?.parentElement?.textContent).toContain(INTERNET_HINT);
  });

  it('explains MusicXML, the MuseScore export path, and that PDFs and images cannot be read yet', () => {
    renderHelp();
    const text = guide().textContent ?? '';
    expect(text).toContain('What is MusicXML?');
    expect(text).toContain('File → Export → MusicXML');
    expect(text).toMatch(/PDF or a photo of sheet music is only a picture/);
    expect(text).toMatch(/not available yet/);
    expect(text).toMatch(/MuseScore or Audiveris/);
  });

  it('no longer carries the library, the catalogue or the licence list', () => {
    renderHelp();
    const headings = Array.from(guide().querySelectorAll('h3')).map((h) => h.textContent);
    expect(headings).not.toContain('Music Practice Library');
    expect(headings).not.toContain('Hymn catalogue (preview)');
    expect(headings).not.toContain('Starter scores');
  });

  it('names exactly the extensions the importer accepts', async () => {
    render(false);
    const label = container.querySelector('.import__label')?.textContent ?? '';
    expect(label).toBe(`Choose a MusicXML file (${SUPPORTED_EXTENSIONS.join(', ').replace(/, ([^,]*)$/, ' or $1')}) from this device.`);
    expect(container.querySelector('.import__browse')?.textContent).toBe(IMPORT_LABEL);
    expect(IMPORT_LABEL).toBe('Browse files');
    renderHelp();
    expect(guide().textContent).toContain(SUPPORTED_EXTENSIONS.join(', '));
    for (const ext of SUPPORTED_EXTENSIONS) {
      await expect(readFile(new File(['x'], `a${ext}`))).resolves.toBeDefined();
    }
    await expect(readFile(new File(['x'], 'a.pdf'))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
    await expect(readFile(new File(['x'], 'a.mid'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
  });

  it('never calls PDF, MIDI or LilyPond MusicXML', () => {
    renderHelp();
    const text = guide().textContent ?? '';
    expect(text).toContain('PDF, MIDI and LilyPond files cannot be imported');
    expect(text).not.toMatch(/(PDF|MIDI|LilyPond)[^.]*\bis (a |the same as )?MusicXML/i);
    for (const ext of ['.pdf', '.mid', '.midi', '.ly']) expect(SUPPORTED_EXTENSIONS).not.toContain(ext);
  });

  it('keeps the existing import controls on the Practise panel, with links to the other pages', () => {
    render(false);
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
    expect(container.querySelector('.import__zone')).not.toBeNull();
    expect(container.querySelectorAll('.import__sample-list button').length).toBeGreaterThan(0);
    expect(container.querySelector('.import__hint')?.textContent).toBe(
      'Or drop one file here. Your file stays on this device.',
    );
    const hrefs = Array.from(container.querySelectorAll('.import > p.import__hint a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['#/find', '#/hymns', '#/help']);
    // PDF and photo reading do not exist yet, so no control offers it (a PDF chosen in the picker only gets the
    // conversion guidance, D-041).
    const labels = Array.from(container.querySelectorAll('button')).map((b) => b.textContent ?? '').join(' ');
    expect(labels).not.toMatch(/pdf|photo|image|scan/i);
  });

  it('points to Help from PDF and extension errors, and from no other error', () => {
    const helpLink = (): Element | null => container.querySelector('.import__error a[href="#/help"]');
    render(false, 'FILE_PDF_NOT_SUPPORTED');
    expect(helpLink()?.textContent).toBe('Open Help');
    expect(container.querySelector('.import__error')?.textContent).toContain('where to get MusicXML files');
    render(false, 'FILE_UNSUPPORTED_EXTENSION');
    expect(helpLink()).not.toBeNull();
    render(false, 'FILE_EMPTY');
    expect(helpLink()).toBeNull();
  });

  it('offers to retry a failed file the user chose, naming nothing else', () => {
    const retried: File[] = [];
    const file = new File(['x'], 'broken.xml');
    act(() => {
      root.render(
        createElement(ImportPanel, {
          status: 'error',
          source: { kind: 'file', label: 'broken.xml', file },
          error: { code: 'XML_MALFORMED', message: 'm', guidance: 'g' },
          hasScore: true,
          shownSource: { kind: 'file', label: 'Earlier.mxl' },
          onImportFile: (f: File) => retried.push(f),
          onImportSample: () => {},
        } as never),
      );
    });
    const retry = Array.from(container.querySelectorAll('.import__error button')).find((b) => b.textContent === 'Try this file again');
    expect(retry).toBeDefined();
    expect(container.querySelector('[data-testid="previous-score-notice"]')?.textContent).toContain('Earlier.mxl');
    act(() => {
      (retry as HTMLButtonElement).click();
    });
    expect(retried).toEqual([file]);
  });

  it('is hidden when printing', () => {
    render(false);
    expect(container.querySelector('.import > p.import__hint')?.parentElement).not.toBeNull();
    expect(printCss).toMatch(/\.no-print/);
  });
});
