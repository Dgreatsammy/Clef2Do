// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCatalogueCache } from '../../../library/libraryClient.ts';
import { readFile } from '../../../import/readFile.ts';
import ImportPanel from '../ImportPanel.tsx';
import { INTERNET_HINT } from '../FindMusicGuide.tsx';
import { IMPORT_LABEL, IMPORT_STEPS, OTHER_PLACES, SUPPORTED_EXTENSIONS } from '../musicSources.ts';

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

function guide(): HTMLDetailsElement {
  const el = container.querySelector('details.guide');
  if (!(el instanceof HTMLDetailsElement)) throw new Error('guide missing');
  return el;
}

function links(): HTMLAnchorElement[] {
  return Array.from(guide().querySelectorAll('a'));
}

describe('Find music to practise guide', () => {
  it('has the exact title and is open for a first-time visitor', () => {
    render(false);
    expect(guide().querySelector('summary')?.textContent).toBe('Find music to practise');
    expect(guide().open).toBe(true);
  });

  it('is closed when a score is loaded, and closes when one loads after the page opened', () => {
    render(true);
    expect(guide().open).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    render(false);
    expect(guide().open).toBe(true);
    render(true);
    expect(guide().open).toBe(false);
  });

  it('is never changed automatically after the user opened or closed it', () => {
    render(false);
    act(() => {
      guide().querySelector('summary')?.click();
    });
    expect(guide().open).toBe(false);
    render(false);
    expect(guide().open).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    render(true);
    act(() => {
      guide().querySelector('summary')?.click();
    });
    expect(guide().open).toBe(true);
    render(true);
    expect(guide().open).toBe(true);
  });

  it('shows no raw URL as text, no GitHub link in the guide text, and no starter downloads', () => {
    render(false);
    const text = guide().textContent ?? '';
    expect(text).not.toMatch(/github\.com|githubusercontent/i);
    expect(text).not.toMatch(/https?:\/\//);
    expect(guide().querySelector('li.guide__starter')).toBeNull();
    expect(guide().querySelector('a[download]')).toBeNull();
  });

  it('lists a few named places to find MusicXML, marked external and unchecked, and nothing else links out', () => {
    render(false);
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
  });

  it('explains MusicXML, the MuseScore export path, and that PDFs and images cannot be read', () => {
    render(false);
    const text = guide().textContent ?? '';
    expect(text).toContain('What is MusicXML?');
    expect(text).toContain('File → Export → MusicXML');
    expect(text).toMatch(/PDF or a photo of sheet music is only a picture/);
  });

  it('has an About the Music Practice Library and its licences section', () => {
    render(false);
    const headings = Array.from(guide().querySelectorAll('h3')).map((h) => h.textContent);
    expect(headings).toContain('About the Music Practice Library and its licences');
    expect(headings).not.toContain('Starter scores');
  });

  it('shows the steps in order, with the real control label', () => {
    render(false);
    const steps = Array.from(guide().querySelectorAll('ol.guide__steps li')).map((li) => li.textContent);
    expect(steps).toEqual([...IMPORT_STEPS]);
    expect(steps[1]).toContain(IMPORT_LABEL);
    expect(container.querySelector('button.import__browse')?.textContent).toBe('Browse files');
    expect(IMPORT_LABEL).toBe('Browse files');
  });

  it('names exactly the extensions the importer accepts', async () => {
    render(false);
    const label = container.querySelector('.import__label')?.textContent ?? '';
    expect(label).toBe(`Choose a MusicXML file (${SUPPORTED_EXTENSIONS.join(', ').replace(/, ([^,]*)$/, ' or $1')}) from this device.`);
    expect(guide().textContent).toContain(SUPPORTED_EXTENSIONS.join(', '));
    for (const ext of SUPPORTED_EXTENSIONS) {
      await expect(readFile(new File(['x'], `a${ext}`))).resolves.toBeDefined();
    }
    await expect(readFile(new File(['x'], 'a.pdf'))).rejects.toMatchObject({ code: 'FILE_PDF_NOT_SUPPORTED' });
    await expect(readFile(new File(['x'], 'a.mid'))).rejects.toMatchObject({ code: 'FILE_UNSUPPORTED_EXTENSION' });
  });

  it('never calls PDF, MIDI or LilyPond MusicXML', () => {
    render(false);
    const text = guide().textContent ?? '';
    expect(text).toContain('PDF, MIDI and LilyPond files are not MusicXML and cannot be imported');
    expect(text).not.toMatch(/(PDF|MIDI|LilyPond)[^.]*\bis (a |the same as )?MusicXML/i);
    for (const ext of ['.pdf', '.mid', '.midi', '.ly']) expect(SUPPORTED_EXTENSIONS).not.toContain(ext);
  });

  it('"Go to import" focuses the Browse files button', () => {
    render(false);
    const button = Array.from(guide().querySelectorAll('button')).find((b) => b.textContent === 'Go to import');
    expect(button).toBeDefined();
    act(() => {
      button?.click();
    });
    expect(document.activeElement).toBe(container.querySelector('button.import__browse'));
  });

  it('keeps the existing import controls', () => {
    render(false);
    expect(container.querySelector('input[type="file"]')).not.toBeNull();
    expect(container.querySelector('.import__zone')).not.toBeNull();
    expect(container.querySelectorAll('.import__sample-list button').length).toBeGreaterThan(0);
    expect(container.querySelector('.import__hint')?.textContent).toBe(
      'Or drop one file here. Your file stays on this device.',
    );
  });

  it('points to the guide from PDF and extension errors, and from no other error', () => {
    render(false, 'FILE_PDF_NOT_SUPPORTED');
    const open = (): HTMLButtonElement | undefined =>
      Array.from(container.querySelectorAll('.import__error button')).find(
        (b): b is HTMLButtonElement => b.textContent === 'Open Find music to practise',
      );
    expect(container.querySelector('.import__error')?.textContent).toContain(
      'See Find music to practise for where to get MusicXML files.',
    );
    act(() => {
      guide().querySelector('summary')?.click();
    });
    expect(guide().open).toBe(false);
    act(() => {
      open()?.click();
    });
    expect(guide().open).toBe(true);
    render(false, 'FILE_UNSUPPORTED_EXTENSION');
    expect(open()).toBeDefined();
    render(false, 'FILE_EMPTY');
    expect(open()).toBeUndefined();
  });

  it('is hidden when printing', () => {
    render(false);
    expect(guide().classList.contains('no-print')).toBe(true);
    expect(printCss).toMatch(/\.guide,[^{}]*{\s*display:\s*none/);
    expect(printCss).toMatch(/\.no-print/);
  });
});
