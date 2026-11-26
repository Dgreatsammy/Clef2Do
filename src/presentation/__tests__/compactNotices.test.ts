// @vitest-environment happy-dom
// Sol-fa notices (D-054): one paragraph per kind, only when there is something to say.
import { afterEach, describe, expect, it } from 'vitest';
import { MINOR_COMPACT_NOTICE, unsupportedPitchNotice } from '../compactNotation.ts';
import { fixtureView, mountScoreView } from './compactFixtures.ts';

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});
const mount = (view: ReturnType<typeof fixtureView>): HTMLElement => {
  const m = mountScoreView(view);
  unmount = m.unmount;
  return m.container;
};
const paragraphs = (c: HTMLElement, cls: string): string[] => [...c.querySelectorAll(`p.${cls}`)].map((p) => p.textContent ?? '');

describe('unsupported-pitch notice', () => {
  const view = fixtureView([[['Db4:2', 'C4:2', 'Gb4:2', 'E4:2']]]);

  it('is one paragraph with the count and the exact approved text', () => {
    const c = mount(view);
    expect(paragraphs(c, 'compact-notice--pitch')).toEqual([unsupportedPitchNotice(2)]);
    expect(unsupportedPitchNotice(2)).toContain('Not yet supported — under consideration');
  });

  it('is absent when no note needs it', () => {
    expect(mount(fixtureView([[['C#4:2', 'C4:2', 'E4:2', 'F4:2']]])).querySelector('.compact-notice--pitch')).toBeNull();
  });

  it('each unsupported token has the status as its title and one status per note', () => {
    const c = mount(view);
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

  it('shows the Do-based minor note and hides the letter-name notices', () => {
    const c = mount(minor);
    expect(paragraphs(c, 'compact-notice--minor')).toEqual([MINOR_COMPACT_NOTICE]);
    expect(c.querySelector('.notice--minor')).toBeNull();
    expect(c.textContent).not.toContain('Sol-fa for minor keys is not available yet');
  });

  it('the minor note appears only when the score has minor measures', () => {
    const major = fixtureView([[['C#4:2', 'D4:2', 'E4:2', 'F4:2']]]);
    const c = mount(major);
    expect(c.querySelector('.compact-notice--minor')).toBeNull();
    // The chromatic letter-name notice is not shown in the sol-fa layout.
    expect(c.querySelector('.notice--chromatic')).toBeNull();
  });

  it('the shared notice list is not changed by showing the sol-fa layout', () => {
    const before = JSON.stringify(minor.notices);
    mount(minor);
    expect(JSON.stringify(minor.notices)).toBe(before);
    expect(minor.notices.map((n) => n.kind)).toEqual(['minor']);
  });
});
