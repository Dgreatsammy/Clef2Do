// @vitest-environment happy-dom
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App.tsx';
import { VIEW_MODE_STORAGE_KEY } from '../state/viewModePreference.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  window.location.hash = '#/practise'; // these tests drive the import panel, which is on the Practise page (D-106)
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  window.location.hash = '';
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

async function loadAlleluia(): Promise<void> {
  await act(async () => root.render(createElement(App)));
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Alleluia (sample)')!;
  await act(async () => button.click());
  await settle();
}

async function chooseView(label: string): Promise<void> {
  const radio = [...container.querySelectorAll<HTMLInputElement>('.view-mode-control input')].find((i) => i.parentElement?.textContent === label)!;
  await act(async () => radio.click());
  await settle();
}

async function chooseShift(shift: number): Promise<void> {
  const select = container.querySelector<HTMLSelectElement>('.transpose-control select')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(select, String(shift));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

describe('view mode in the app', () => {
  it('shows sol-fa only by default, with no staff markup and no staff section', async () => {
    await loadAlleluia();
    expect(container.querySelector('.view-mode-control input:checked')?.getAttribute('value')).toBe('solfa');
    expect(container.querySelector('.staff-section')).toBeNull();
    expect(container.querySelectorAll('.measures .system > .measure').length).toBeGreaterThan(4);
    expect(container.querySelector('.measures .measure')?.hasAttribute('data-measure-index')).toBe(false);
  });

  it('mounts the staff lazily in "both", numbers measures like sol-fa, and links picks', async () => {
    await loadAlleluia();
    await chooseView('Staff and sol-fa');
    expect(localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('both');
    expect(container.querySelector('.staff-section svg')).not.toBeNull();
    expect(container.querySelector('.system')).toBeNull();
    const solfa = container.querySelectorAll('.measures > .measure');
    const staff = container.querySelectorAll('.staff-measure');
    expect(staff.length).toBe(solfa.length);
    const solfaNumbers = [...solfa].map((m) => m.querySelector('.measure__number')?.textContent);
    expect([...staff].map((m) => m.getAttribute('data-measure-number'))).toEqual(solfaNumbers);

    await act(async () => (staff[2] as unknown as SVGElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(container.querySelector('.staff-measure[aria-current="location"]')?.getAttribute('data-measure-index')).toBe('2');
    expect(container.querySelector('.measures > .measure[aria-current="location"]')?.getAttribute('data-measure-index')).toBe('2');
    await act(async () => (solfa[4] as HTMLElement).click());
    expect(container.querySelector('.staff-measure[aria-current="location"]')?.getAttribute('data-measure-index')).toBe('4');
  });

  it('shows only the staff in "staff" mode', async () => {
    await loadAlleluia();
    await chooseView('Staff');
    expect(container.querySelector('.staff-section svg')).not.toBeNull();
    expect(container.querySelector('.measures')).toBeNull();
  });

  it('transposition changes the key signature and the key in both views', async () => {
    await loadAlleluia();
    await chooseView('Staff and sol-fa');
    const before = container.querySelector('.staff-key-signature')!.getAttribute('data-count');
    const summaryBefore = container.querySelector('.summary__facts')!.textContent;
    await chooseShift(2);
    const after = container.querySelector('.staff-key-signature')!.getAttribute('data-count');
    expect(after).not.toBe(before);
    expect(container.querySelector('.summary__facts')!.textContent).not.toBe(summaryBefore);
  });

  it('places Share score after the notation section in every view', async () => {
    await loadAlleluia();
    for (const label of ['Sol-fa', 'Staff and sol-fa', 'Staff']) {
      await chooseView(label);
      const share = container.querySelector('section[aria-label="Share"]')!;
      expect(share).not.toBeNull();
      expect(share.textContent).toContain('Share score (.musicxml)');
      const notation = container.querySelector(label === 'Staff' ? '.staff-section' : '.measures')!;
      expect(notation).not.toBeNull();
      expect(notation.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
