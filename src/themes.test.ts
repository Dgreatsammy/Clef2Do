// Contrast of every theme, light and dark (D-064). The tokens are read from the real CSS files, so the test fails if a
// colour is edited to something unreadable. WCAG 2.x relative luminance and contrast ratio.
import { describe, expect, it } from 'vitest';
import { THEME_IDS } from './state/themePreference.ts';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const dir = (import.meta as ImportMeta & { dirname: string }).dirname;
const indexCss = fs.readFileSync(`${dir}/index.css`, 'utf8');
const themesCss = fs.readFileSync(`${dir}/themes.css`, 'utf8');
const printCss = fs.readFileSync(`${dir}/print/printStyles.css`, 'utf8');

type Tokens = Record<string, string>;

function declarations(block: string): Tokens {
  const tokens: Tokens = {};
  for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) tokens[m[1]!] = m[2]!.toLowerCase();
  return tokens;
}

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

const DARK = '@media (prefers-color-scheme: dark) {';

function tokensFor(theme: string, dark: boolean): Tokens {
  const base = indexCss.slice(0, indexCss.indexOf(DARK));
  const baseDark = indexCss.slice(indexCss.indexOf(DARK), indexCss.indexOf('*,'));
  let tokens = declarations(ruleBody(dark ? baseDark : base, ':root'));
  if (dark) tokens = { ...declarations(ruleBody(base, ':root')), ...tokens };
  if (theme === 'default') return tokens;
  const selector = `:root[data-theme='${theme}']`;
  const themeLight = themesCss.slice(0, themesCss.indexOf(DARK));
  const themeDark = themesCss.slice(themesCss.indexOf(DARK));
  tokens = { ...tokens, ...declarations(ruleBody(themeLight, selector)) };
  if (dark) tokens = { ...tokens, ...declarations(ruleBody(themeDark, selector)) };
  return tokens;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground token, background token, minimum ratio, what it is used for]
const PAIRS: [string, string, number, string][] = [
  ['text', 'bg', 4.5, 'body text'],
  ['text', 'surface', 4.5, 'text on panels'],
  ['text-muted', 'bg', 4.5, 'secondary text'],
  ['text-muted', 'surface', 4.5, 'secondary text on panels'],
  ['text', 'accent-soft', 4.5, 'text on selected controls'],
  ['text-muted', 'accent-soft', 4.5, 'secondary text on selected controls'],
  ['accent-strong', 'bg', 4.5, 'headings and links'],
  ['accent-strong', 'surface', 4.5, 'headings on panels'],
  ['accent-strong', 'accent-soft', 4.5, 'text on soft accent'],
  ['bg', 'accent-strong', 4.5, 'text on filled buttons'],
  ['accent', 'bg', 3, 'control outlines and icons'],
  ['accent', 'surface', 3, 'control outlines and icons on panels'],
  ['focus', 'bg', 3, 'focus ring'],
  ['focus', 'surface', 3, 'focus ring on panels'],
  ['barline', 'surface', 4.5, 'barlines and notation text'],
  ['s', 'surface', 4.5, 'soprano line'],
  ['a', 'surface', 4.5, 'alto line'],
  ['t', 'surface', 4.5, 'tenor line'],
  ['b', 'surface', 4.5, 'bass line'],
  ['s', 'bg', 4.5, 'soprano line on page'],
  ['a', 'bg', 4.5, 'alto line on page'],
  ['t', 'bg', 4.5, 'tenor line on page'],
  ['b', 'bg', 4.5, 'bass line on page'],
];

describe('theme list', () => {
  it('has the standard theme plus the four seasonal themes, and CSS for each', () => {
    expect([...THEME_IDS]).toEqual(['default', 'christmas', 'halloween', 'easter', 'holiday']);
    for (const id of THEME_IDS) {
      if (id === 'default') continue;
      expect(themesCss).toContain(`:root[data-theme='${id}'] {`);
      expect(themesCss).toContain(`.theme-deco[data-theme-deco='${id}']`);
    }
  });
  it('never changes the notation voice colours', () => {
    expect(themesCss).not.toMatch(/--(s|a|t|b):/);
  });
  it('has no animation and no remote asset', () => {
    expect(themesCss).not.toMatch(/animation|@keyframes|transition/);
    expect(themesCss).not.toMatch(/url\(\s*["']?(https?:|\/\/)/);
  });
  it('is reset to black on white for print, including themed roots', () => {
    expect(printCss).toMatch(/:root,\s*:root\[data-theme\]\s*\{/);
    expect(printCss).toMatch(/\.theme-deco/);
  });
});

describe.each(THEME_IDS.map((id) => [id]))('contrast: %s', (theme) => {
  for (const dark of [false, true]) {
    describe(dark ? 'dark' : 'light', () => {
      const tokens = tokensFor(theme, dark);
      it.each(PAIRS)('%s on %s is at least %f (%s)', (fg, bg, min) => {
        const f = tokens[fg];
        const b = tokens[bg];
        expect(f, `--${fg}`).toBeDefined();
        expect(b, `--${bg}`).toBeDefined();
        const ratio = contrast(f!, b!);
        expect(ratio).toBeGreaterThanOrEqual(min);
      });
    });
  }
});

describe('contrast helper', () => {
  it('matches known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
});
