// Contract tests on App.css for the library card grid (D-093): 1, 2, 3 then 4 columns, cards that stay in their box.
import { describe, expect, it } from 'vitest';

// The repo has no Node type definitions, so node:fs is loaded dynamically (as screenCss.test.ts does).
interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const css = fs.readFileSync(`${srcDir}/App.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function columnsAt(minWidth: string): string | null {
  const m = new RegExp(`@media \\(min-width: ${minWidth}\\) \\{\\s*\\.library__results \\{\\s*grid-template-columns: ([^;]+);`).exec(css);
  return m === null ? null : (m[1] ?? null);
}

describe('library grid CSS', () => {
  it('is a one column grid by default whose items can shrink', () => {
    expect(css).toMatch(/\.library__results \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  });

  it('lets an opened details grow only its own card', () => {
    expect(css).toMatch(/\.library__results \{[^}]*align-items: start;/);
  });

  it('moves to 2, 3 and 4 columns as the screen widens', () => {
    expect(columnsAt('37\\.5rem')).toBe('repeat(2, minmax(0, 1fr))');
    expect(columnsAt('56\\.25rem')).toBe('repeat(3, minmax(0, 1fr))');
    expect(columnsAt('75rem')).toBe('repeat(4, minmax(0, 1fr))');
  });

  it('makes each card a shrinkable flex column with the Load button pushed down', () => {
    expect(css).toMatch(/\.library__card \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*min-width: 0;/);
    expect(css).toMatch(/\.library__load \{[^}]*margin-top: auto;/);
  });
});
