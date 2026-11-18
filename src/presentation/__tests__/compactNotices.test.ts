// @vitest-environment happy-dom
// Compact-only notices (D-054): one paragraph per kind, only when there is something to say. The standard style's
// notices and markup are untouched.
import { afterEach, describe, expect, it } from 'vitest';
import { MINOR_COMPACT_NOTICE, unsupportedPitchNotice } from '../compactNotation.ts';
import { fixtureView, mountScoreView } from './compactFixtures.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});
const mount = (view: ReturnType<typeof fixtureView>, style: 'standard' | 'compact'): HTMLElement => {
  const m = mountScoreView(view, style);
  unmount = m.unmount;
  return m.container;
};
const paragraphs = (c: HTMLElement, cls: string): string[] => [...c.querySelectorAll(`p.${cls}`)].map((p) => p.textContent ?? '');

describe('unsupported-pitch notice', () => {
  const view = fixtureView([[['Db4:2', 'C4:2', 'Gb4:2', 'E4:2']]]);

  it('is one paragraph with the count and the exact approved text, in compact only', () => {
    const c = mount(view, 'compact');
    expect(paragraphs(c, 'compact-notice--pitch')).toEqual([unsupportedPitchNotice(2)]);
    expect(unsupportedPitchNotice(2)).toContain('Not yet supported — under consideration');
  });

  it('is absent in the standard style and when no note needs it', () => {
    expect(mount(view, 'standard').querySelector('.compact-notice')).toBeNull();
    unmount?.();
    expect(mount(fixtureView([[['C#4:2', 'C4:2', 'E4:2', 'F4:2']]]), 'compact').querySelector('.compact-notice--pitch')).toBeNull();
  });

  it('each unsupported token has the status as its title and one status per note', () => {
    const c = mount(view, 'compact');
    const flagged = [...c.querySelectorAll('.note--pitch-unsupported')];
    expect(flagged.length).toBe(2);
    expect(flagged.map((n) => n.getAttribute('title'))).toEqual(['Not yet supported — under consideration', 'Not yet supported — under consideration']);
    expect(flagged.map((n) => n.querySelector('.note__text')?.textContent)).toEqual(['D♭:', 'G♭:']);
    expect(flagged[0]?.querySelector('.sr-only')?.textContent).toBe('D flat, Not yet supported — under consideration, 1 crotchet');
    // Valid notes are not flagged.
    expect(c.querySelectorAll('.note').length).toBe(4);
  });
});

describe('minor and chromatic notices', () => {
  const minor = fixtureView([[['A4:2', 'B4:2', 'C5:2', 'C#5:2']]], { mode: 'minor' });

  it('compact shows the Do-based minor note and hides the standard letter-name notices', () => {
    const c = mount(minor, 'compact');
    expect(paragraphs(c, 'compact-notice--minor')).toEqual([MINOR_COMPACT_NOTICE]);
    expect(c.querySelector('.notice--minor')).toBeNull();
    expect(c.textContent).not.toContain('Sol-fa for minor keys is not available yet');
  });

  it('standard keeps the existing minor notice and has no compact paragraph', () => {
    const c = mount(minor, 'standard');
    expect(c.querySelector('.notice--minor')?.textContent).toBe('Sol-fa for minor keys is not available yet. Letter names are shown for measure 1.');
    expect(c.querySelector('.compact-notice')).toBeNull();
  });

  it('the minor note appears only when the score has minor measures', () => {
    const major = fixtureView([[['C#4:2', 'D4:2', 'E4:2', 'F4:2']]]);
    const c = mount(major, 'compact');
    expect(c.querySelector('.compact-notice--minor')).toBeNull();
    // The standard chromatic letter-name notice is for the standard style only.
    expect(c.querySelector('.notice--chromatic')).toBeNull();
    unmount?.();
    expect(mount(major, 'standard').querySelector('.notice--chromatic')).not.toBeNull();
  });

  it('the shared notice list is not changed by showing the compact style', () => {
    const before = JSON.stringify(minor.notices);
    mount(minor, 'compact');
    expect(JSON.stringify(minor.notices)).toBe(before);
    expect(minor.notices.map((n) => n.kind)).toEqual(['minor']);
  });
});
