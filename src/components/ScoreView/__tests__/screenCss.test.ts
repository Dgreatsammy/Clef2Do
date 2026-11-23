// Contract tests on App.css for D-076: the larger lyric and the shared column grid are screen only, and the
// subgrid rules are guarded by @supports, so print and browsers without subgrid keep the earlier layout.
import { describe, expect, it } from 'vitest';

// The repo has no Node type definitions, so node:fs is loaded dynamically (as compactCss.test.ts does).
interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const appCss = stripComments(fs.readFileSync(`${srcDir}/App.css`, 'utf8'));
const printCss = stripComments(fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8'));

/** The bodies of every at-rule whose prelude equals `prelude`, found by brace matching. */
function atRuleBodies(css: string, prelude: string): string[] {
  const bodies: string[] = [];
  let from = 0;
  for (;;) {
    const at = css.indexOf(`${prelude} {`, from);
    if (at === -1) return bodies;
    const open = at + prelude.length + 1;
    let depth = 0;
    let end = open;
    for (; end < css.length; end += 1) {
      if (css[end] === '{') depth += 1;
      else if (css[end] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    bodies.push(css.slice(open + 1, end));
    from = end;
  }
}

/** `css` without the bodies of the given at-rule blocks. */
function without(css: string, bodies: string[]): string {
  return bodies.reduce((rest, body) => rest.replace(body, ''), css);
}

describe('standard style CSS scoping (D-076)', () => {
  const screen = atRuleBodies(appCss, '@media screen');
  const outsideScreen = without(appCss, screen);

  it('the 13 px lyric is inside @media screen; the base lyric stays 12 px', () => {
    expect(screen.some((b) => /\.note__lyric\s*\{[^}]*font-size:\s*0\.8125rem/.test(b))).toBe(true);
    expect(outsideScreen).not.toMatch(/\n\.note__lyric\s*\{[^}]*0\.8125rem/);
    expect(/\n\.note__lyric\s*\{[^}]*font-size:\s*0\.75rem/.test(outsideScreen)).toBe(true);
    expect(/\n\.note__lyric\s*\{[^}]*min-height:\s*0\.9rem/.test(outsideScreen)).toBe(true);
  });

  it('the shared column grid is inside @media screen and nowhere else', () => {
    expect(screen.some((b) => b.includes('.measure__scroll') && b.includes('display: grid'))).toBe(true);
    expect(outsideScreen).not.toMatch(/\.score:not\(\.score--compact\) \.measure__scroll/);
    expect(outsideScreen).not.toMatch(/subgrid/);
  });

  it('the subgrid rules sit inside @supports (grid-template-columns: subgrid) within @media screen', () => {
    const supports = screen.flatMap((b) => atRuleBodies(b, '@supports (grid-template-columns: subgrid)'));
    expect(supports.length).toBeGreaterThan(0);
    const inSupports = supports.join('\n');
    expect(inSupports.match(/grid-template-columns:\s*subgrid/g)?.length).toBe(2);
    const rest = without(screen.join('\n'), supports).replaceAll('@supports (grid-template-columns: subgrid) {', '');
    expect(rest).not.toMatch(/subgrid/);
  });

  it('print styles do not set a lyric size for the standard style', () => {
    // The only plain .note__lyric rule in print sets a colour; no print rule gives it a size except the compact one.
    const plain = [...printCss.matchAll(/(?:^|[},])\s*([^{}]*\.note__lyric)\s*\{([^}]*)\}/g)];
    for (const [, selector, body] of plain) {
      if (!(selector ?? '').includes('.score--compact')) expect(body).not.toMatch(/font-size|min-height/);
    }
  });
});
