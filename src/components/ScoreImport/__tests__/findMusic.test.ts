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
import {
  IMPORT_STEPS,
  MUSICXML_EXAMPLES_URL,
  MUSESCORE_URL,
  OPENSCORE_HOME_URL,
  SCORE_SOURCES,
  SUPPORTED_EXTENSIONS,
} from '../musicSources.ts';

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

  it('contains the required source links with the exact URLs', () => {
    render(false);
    const hrefs = links().map((a) => a.href);
    expect(hrefs).toContain(OPENSCORE_HOME_URL);
    expect(hrefs).toContain(MUSICXML_EXAMPLES_URL);
    expect(hrefs).toContain(MUSESCORE_URL);
    expect(OPENSCORE_HOME_URL).toBe('https://fourscoreandmore.org/openscore/');
    expect(MUSICXML_EXAMPLES_URL).toBe('https://www.musicxml.com/music-in-musicxml/example-set/');
    expect(MUSESCORE_URL).toBe('https://musescore.org/');
  });

  it('shows no raw GitHub URL as text or link, and no starter downloads', () => {
    render(false);
    const text = guide().textContent ?? '';
    expect(text).not.toMatch(/github\.com|githubusercontent/i);
    expect(text).not.toMatch(/https?:\/\//);
    for (const href of links().map((a) => a.href)) expect(href).not.toMatch(/github/i);
    expect(guide().querySelector('li.guide__starter')).toBeNull();
    expect(guide().querySelector('a[download]')).toBeNull();
    expect(SCORE_SOURCES.map((s) => s.id)).not.toContain('openscore-lieder');
  });

  it('has a library search and an About the Music Practice Library and its licences section', () => {
    render(false);
    expect(guide().querySelector('input[type="search"]')).not.toBeNull();
    const headings = Array.from(guide().querySelectorAll('h3')).map((h) => h.textContent);
    expect(headings).toContain('About the Music Practice Library and its licences');
    expect(headings).not.toContain('Starter scores');
    expect(guide().textContent).toContain('No congregational SATB hymn set with clear rights is included yet');
  });

  it('opens every external link safely and says it needs internet', () => {
    render(false);
    for (const a of links()) {
      expect(a.target, a.href).toBe('_blank');
      const rel = a.rel.split(/\s+/);
      expect(rel, a.href).toContain('noopener');
      expect(rel, a.href).toContain('noreferrer');
      const item = a.closest('li');
      expect(item?.textContent, a.href).toContain(INTERNET_HINT.slice(1, -1));
    }
  });

  it('shows the seven steps in order, with the real control label', () => {
    render(false);
    const steps = Array.from(guide().querySelectorAll('ol.guide__steps li')).map((li) => li.textContent);
    expect(steps).toHaveLength(7);
    expect(steps).toEqual([...IMPORT_STEPS]);
    expect(steps[0]).toBe('Open one of the recommended score collections.');
    expect(steps[6]).toBe('Begin practising.');
    const label = container.querySelector('label.import__label')?.textContent ?? '';
    expect(steps[4]).toContain('Choose a MusicXML file');
    expect(label).toContain('Choose a MusicXML file');
  });

  it('names exactly the extensions the importer accepts', async () => {
    render(false);
    const label = container.querySelector('label.import__label')?.textContent ?? '';
    expect(label).toBe(`Choose a MusicXML file (${SUPPORTED_EXTENSIONS.join(', ').replace(/, ([^,]*)$/, ' or $1')})`);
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

  it('has a verification status for every source and never labels unverified ones verified', () => {
    for (const s of SCORE_SOURCES) {
      expect(s.status.length).toBeGreaterThan(10);
      expect(s.status.startsWith('Checked by Clef2Do:'), s.id).toBe(s.verified);
      if (!s.verified) expect(s.status).toMatch(/^Not checked yet:/);
    }
    for (const id of ['openscore-home', 'musicxml-examples', 'musescore']) {
      expect(SCORE_SOURCES.find((s) => s.id === id)?.verified).toBe(false);
    }
  });

  it('"Go to import" focuses the file input', () => {
    render(false);
    const button = Array.from(guide().querySelectorAll('button')).find((b) => b.textContent === 'Go to import');
    expect(button).toBeDefined();
    act(() => {
      button?.click();
    });
    expect(document.activeElement).toBe(container.querySelector('input[type="file"]'));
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
