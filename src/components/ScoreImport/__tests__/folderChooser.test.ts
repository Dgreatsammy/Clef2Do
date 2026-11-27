// @vitest-environment happy-dom
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import FolderChooser from '../FolderChooser.tsx';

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

const noInputSupport = { document: { createElement: () => ({}) } } as unknown as Window;

describe('FolderChooser', () => {
  it('renders nothing where the browser cannot choose a folder', () => {
    act(() => root.render(createElement(FolderChooser, { busy: false, onImportFile: () => {}, win: noInputSupport })));
    expect(container.textContent).toBe('');
    expect(container.querySelector('button')).toBeNull();
  });

  it('lists the files in the chosen folder and imports the one picked', async () => {
    const imported: File[] = [];
    const file = new File(['x'], 'hymn.mxl');
    const handle = {
      kind: 'directory',
      name: 'Music',
      async *values() {
        yield { kind: 'file', name: 'hymn.mxl', getFile: () => Promise.resolve(file) };
        yield { kind: 'file', name: 'cover.pdf', getFile: () => Promise.resolve(new File([], 'cover.pdf')) };
      },
    };
    const win = { showDirectoryPicker: () => Promise.resolve(handle), document } as unknown as Window;
    act(() => root.render(createElement(FolderChooser, { busy: false, onImportFile: (f: File) => imported.push(f), win })));
    expect(container.textContent).toContain('sees only the folder you choose');
    const choose = container.querySelector('button.import__button') as HTMLButtonElement;
    expect(choose.textContent).toBe('Choose a folder');
    await act(async () => {
      choose.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const items = container.querySelectorAll('.import__folder-item');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('hymn.mxl');
    act(() => (items[0] as HTMLButtonElement).click());
    expect(imported).toEqual([file]);
  });

  it('says so when the folder holds no music files, and stays quiet when the picker is closed', async () => {
    let mode: 'empty' | 'abort' = 'empty';
    const win = {
      showDirectoryPicker: () =>
        mode === 'abort'
          ? Promise.reject(new DOMException('closed', 'AbortError'))
          : Promise.resolve({ kind: 'directory', name: 'e', async *values() {} }),
      document,
    } as unknown as Window;
    act(() => root.render(createElement(FolderChooser, { busy: false, onImportFile: () => {}, win })));
    const choose = container.querySelector('button.import__button') as HTMLButtonElement;
    await act(async () => {
      choose.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.textContent).toContain('No .mxl, .musicxml or .xml files were found');
    mode = 'abort';
    await act(async () => {
      choose.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.textContent).not.toContain('could not open');
  });
});
