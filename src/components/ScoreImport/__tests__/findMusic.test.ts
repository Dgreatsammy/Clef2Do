// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from '../../../import/readFile.ts';
import ImportPanel from '../ImportPanel.tsx';
import { INTERNET_HINT } from '../FindMusicGuide.tsx';
import {
  IMPORT_STEPS,
  LIEDER_COMMIT,
  MUSICXML_EXAMPLES_URL,
  MUSESCORE_URL,
  OPENSCORE_HOME_URL,
  SCORE_SOURCES,
  STARTER_SCORES,
  SUPPORTED_EXTENSIONS,
  starterDownloadUrl,
  starterViewUrl,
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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(hasScore: boolean, errorCode?: string): void {
  const error =
    errorCode === undefined ? null : { code: errorCode, message: 'm', guidance: 'g' };
  act(() => {
    root.render(
      createElement(ImportPanel, {
        status: error === null ? 'idle' : 'error',
        source: { kind: 'file', name: 'a.pdf' },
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
    expect(hrefs).toContain('https://github.com/OpenScore/Lieder');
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

  it('lists starter scores with pinned CC0 download links', () => {
    render(false);
    expect(LIEDER_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(STARTER_SCORES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(STARTER_SCORES.map((s) => s.time)).size).toBeGreaterThanOrEqual(4);
    const items = Array.from(guide().querySelectorAll('li.guide__starter'));
    expect(items).toHaveLength(STARTER_SCORES.length);
    for (const [i, score] of STARTER_SCORES.entries()) {
      const url = starterDownloadUrl(score);
      expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/OpenScore\/Lieder\/[0-9a-f]{40}\/.+\.mxl$/);
      expect(url).toContain(LIEDER_COMMIT);
      expect(url).not.toMatch(/Bach_JS|musetrainer|maialib/i);
      expect(starterViewUrl(score)).toContain(`/blob/${LIEDER_COMMIT}/`);
      const item = items[i];
      const dl = item?.querySelector(`a[href="${url}"]`);
      expect(dl?.hasAttribute('download')).toBe(true);
      expect(item?.textContent).toContain('CC0');
      expect(item?.textContent).toContain(score.time);
    }
  });

  it('has a verification status for every source and never labels unverified ones verified', () => {
    for (const s of SCORE_SOURCES) {
      expect(s.status.length).toBeGreaterThan(10);
      expect(s.status.startsWith('Checked by Solfa Studio:'), s.id).toBe(s.verified);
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
