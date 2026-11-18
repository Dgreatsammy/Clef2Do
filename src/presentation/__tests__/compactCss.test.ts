// Contract tests on the stylesheets for the compact style (D-053). Real layout is checked in a browser
// (see the task report); these guard the rules that keep it responsive, readable and printable.
import { describe, expect, it } from 'vitest';

// The repo has no Node type definitions, so node:fs is loaded dynamically (as realScores.test.ts does).
// Vitest returns an empty string for `?raw` CSS imports, so the files are read directly.
interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;
const appCss = fs.readFileSync(`${srcDir}/App.css`, 'utf8');
const printCss = fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8');

const MARK = 'Compact (Tonic Sol-fa) notation, D-053';
const compactPart = appCss.slice(appCss.indexOf(MARK));
const compactPrint = printCss.slice(printCss.indexOf(MARK));

/** Declarations of the first rule in `css` whose whole selector (list) ends with `selector`. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? '';
}

const size = (declarations: string, unit: string): number => {
  const m = new RegExp(`font-size:\\s*([\\d.]+)${unit}`).exec(declarations);
  if (m === null) throw new Error(`no font-size in ${unit}`);
  return Number(m[1]);
};

describe('compact style: responsive CSS contract', () => {
  it('has phone, tablet and desktop rules', () => {
    expect(compactPart).toContain('@media (max-width: 39.99rem)');
    expect(compactPart).toContain('@media (min-width: 40rem) and (max-width: 63.99rem)');
    expect(compactPart).toContain('@media (min-width: 64rem)');
  });

  it('keeps symbols at 1rem or more and lyrics at 0.75rem or more, at every size', () => {
    expect(size(rule(compactPart, '.score--compact .note__text'), 'rem')).toBeGreaterThanOrEqual(1);
    expect(size(rule(compactPart, '.score--compact .note__lyric'), 'rem')).toBeGreaterThanOrEqual(0.75);
    const desktop = compactPart.slice(compactPart.indexOf('@media (min-width: 64rem)'));
    expect(size(rule(desktop, '.score--compact .note__text'), 'rem')).toBeGreaterThanOrEqual(1);
    expect(size(rule(desktop, '.score--compact .note__lyric'), 'rem')).toBeGreaterThanOrEqual(0.75);
  });

  it('never clips compact cells', () => {
    expect(compactPart).not.toMatch(/overflow:\s*hidden/);
    expect(compactPart).not.toMatch(/text-overflow/);
  });

  it('measures still wrap onto new lines, and a wide measure scrolls only inside itself', () => {
    expect(rule(appCss, '.measures')).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(appCss, '.measure__scroll')).toMatch(/overflow-x:\s*auto/);
    expect(rule(appCss, '.measure')).toMatch(/max-width:\s*100%/);
  });

  it('keeps the 44px row height and the playback ring', () => {
    expect(rule(appCss, '.beat')).toMatch(/min-height:\s*44px/);
    expect(rule(appCss, '.beat--active')).toMatch(/box-shadow:\s*inset 0 0 0 3px/);
  });

  it('durations are lighter than letters, never hidden, and keep the letter size', () => {
    const dur = rule(compactPart, '.note__dur');
    expect(dur).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0|font-size/);
    expect(dur).toMatch(/color:\s*var\(--text-muted\)/);
    expect(dur).toMatch(/font-weight:\s*400/);
    expect(rule(compactPart, '.score--compact .note__text')).toMatch(/font-weight:\s*700/);
  });

  it('a duration the rules do not define is styled differently but never hidden', () => {
    const unsupported = rule(compactPart, '.note--unsupported .note__dur');
    expect(unsupported).toMatch(/italic/);
    expect(unsupported).toMatch(/underline dotted/);
    expect(unsupported).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0/);
    expect(rule(compactPart, '.score--compact .note--rest .note__text')).toMatch(/color:\s*var\(--text-muted\)/);
  });

  it('has no rules left for separators, leading dots or held dashes', () => {
    expect(appCss).not.toMatch(/beat__sep|note__dot|beat__held/);
    expect(printCss).not.toMatch(/beat__sep|note__dot|beat__held/);
  });

  it('a held cell has no bar in compact style', () => {
    expect(rule(compactPart, '.score--compact .beat--held::before')).toMatch(/content:\s*none/);
  });
});

describe('compact style: print CSS contract', () => {
  it('prints durations, bracketed durations and rests in black, nothing hidden or clipped', () => {
    expect(printCss.indexOf(MARK)).toBeGreaterThan(0);
    expect(compactPrint).toContain('@media print');
    expect(rule(compactPrint, '.note__dur,\n  .score--compact .note--rest .note__text')).toMatch(/color:\s*#000/);
    expect(compactPrint).not.toMatch(/overflow:\s*hidden|text-overflow|display:\s*none/);
  });

  it('prints legible sizes and lets columns shrink to the page', () => {
    expect(size(rule(compactPrint, '.score--compact .note__text'), 'pt')).toBeGreaterThanOrEqual(10);
    expect(size(rule(compactPrint, '.score--compact .note__lyric'), 'pt')).toBeGreaterThanOrEqual(8);
    expect(rule(compactPrint, '.score--compact .row__cells')).toMatch(/--col-scale:\s*0/);
  });
});

describe('compact style: tie arcs and unsupported pitches (D-054)', () => {
  it('draws arcs with borders only, in the text colour, never as text or an image', () => {
    const arc = rule(compactPart, '.score--compact .note__tie');
    expect(arc).toMatch(/border-bottom:\s*2px solid currentColor/);
    expect(arc).toMatch(/display:\s*inline-block/);
    expect(arc).not.toMatch(/content:|background|url\(|display:\s*none|visibility:\s*hidden|opacity:\s*0/);
    expect(rule(compactPart, '.score--compact .note__tie--start')).toMatch(/border-left:\s*2px solid currentColor[\s\S]*border-bottom-left-radius/);
    expect(rule(compactPart, '.score--compact .note__tie--stop')).toMatch(/border-right:\s*2px solid currentColor[\s\S]*border-bottom-right-radius/);
  });

  it('arcs exist only under .score--compact, so the standard style cannot draw them', () => {
    for (const css of [appCss, printCss]) {
      const lines = css.split('\n').filter((line) => /\.note__tie(?!d)/.test(line) && line.includes('{'));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line, line).toContain('.score--compact');
    }
  });

  it('prints arcs black and keeps them', () => {
    const arc = rule(compactPrint, '.score--compact .note__tie');
    expect(arc).toMatch(/color:\s*#000/);
    expect(arc).toMatch(/border-color:\s*#000/);
    expect(arc).toMatch(/print-color-adjust:\s*exact/);
    expect(compactPrint).not.toMatch(/\.note__tie[^{]*\{[^}]*display:\s*none/);
  });

  it('marks an unsupported pitch with a dashed underline, never hidden, and prints it', () => {
    const unsupported = rule(compactPart, '.score--compact .note--pitch-unsupported .note__text');
    expect(unsupported).toMatch(/underline dashed/);
    expect(unsupported).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0/);
    expect(rule(compactPrint, '.score--compact .note--pitch-unsupported .note__text')).toMatch(/text-decoration-color:\s*#000/);
  });

  it('a valid chromatic syllable is not styled as a letter name', () => {
    // Only .note--letter is italic and muted; BeatCell gives it to microtones, never to approved syllables.
    expect(rule(appCss, '.note--letter .note__text')).toMatch(/italic/);
    expect(compactPart).not.toMatch(/note--chromatic/);
  });
});

describe('compact markings (D-055): CSS contract', () => {
  const MARKS = 'Compact style markings (D-055)';
  // From the comment that opens each section, so the comment is cut out whole.
  const appMarks = appCss.slice(appCss.lastIndexOf('/*', appCss.indexOf(MARKS)));
  const printMarks = printCss.slice(printCss.lastIndexOf('/*', printCss.indexOf(MARKS)));
  const selectorsOf = (css: string): string[] =>
    [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim()).filter((s) => !s.startsWith('@') && s !== '');

  it('every marking rule is under .score--compact, so the standard style cannot draw any of it', () => {
    expect(appMarks.length).toBeGreaterThan(0);
    for (const selector of selectorsOf(appMarks)) {
      for (const part of selector.split(',')) expect(part.trim().startsWith('.score--compact'), part).toBe(true);
    }
    for (const css of [appCss.slice(0, appCss.lastIndexOf('/*', appCss.indexOf(MARKS))), printCss.slice(0, printCss.lastIndexOf('/*', printCss.indexOf(MARKS)))]) {
      expect(css).not.toMatch(/\.fermata|\.measure__marks|\.measure__volta|\.mark\b|data-bar-/);
    }
  });

  it('draws each bar kind distinctly with its own width', () => {
    for (const kind of ['double', 'final', 'repeat-start', 'repeat-end']) {
      expect(appMarks).toContain(`[data-bar-right='${kind}']`);
      expect(appMarks).toContain(`[data-bar-left='${kind}']`);
    }
    expect(rule(appMarks, ".score--compact .measure[data-bar-right='final'] .measure__scroll")).toMatch(/linear-gradient/);
    expect(appMarks).toMatch(/radial-gradient\(circle 2\.5px/);
    // Drawn in the measure box's own border, so the bars never run through the label row above it.
    expect(appMarks).toMatch(/background-origin:\s*border-box/);
    expect(appMarks).not.toMatch(/::before|::after/);
  });

  it('labels are readable, wrap, and are never clipped or hidden', () => {
    expect(size(rule(appMarks, '.score--compact .measure__marks'), 'rem')).toBeGreaterThanOrEqual(0.75);
    expect(size(rule(appMarks, '.score--compact .mark__dest'), 'rem')).toBeGreaterThanOrEqual(0.75);
    expect(size(rule(appMarks, '.score--compact .measure__volta'), 'rem')).toBeGreaterThanOrEqual(0.75);
    expect(rule(appMarks, '.score--compact .measure__marks')).toContain('flex-wrap: wrap');
    expect(appMarks).not.toMatch(/overflow:\s*hidden|text-overflow|display:\s*none|visibility:\s*hidden/);
    expect(rule(appMarks, '.score--compact .mark__glyph')).toMatch(/width:\s*1rem/);
  });

  it('reserves the fermata strip in every beat of a measure with a fermata', () => {
    expect(rule(appMarks, '.score--compact .measure--fermata-above .beat--compact')).toMatch(/padding-top:\s*1\.125rem/);
    expect(rule(appMarks, '.score--compact .measure--fermata-below .beat--compact')).toMatch(/padding-bottom:\s*1\.125rem/);
  });

  it('prints every marking in black and hides none', () => {
    expect(printMarks).toContain('@media print');
    expect(printMarks).toMatch(/--barline:\s*#000/);
    expect(printMarks).toMatch(/\.score--compact \.fermata[\s\S]*?color:\s*#000/);
    expect(printMarks).toMatch(/\.score--compact \.measure__scroll[\s\S]*?print-color-adjust:\s*exact/);
    expect(printMarks).toMatch(/\.score--compact \.mark__dest[\s\S]*?color:\s*#000/);
    expect(printMarks).toMatch(/print-color-adjust:\s*exact/);
    expect(printMarks).not.toMatch(/display:\s*none|visibility:\s*hidden|overflow:\s*hidden/);
  });
});
