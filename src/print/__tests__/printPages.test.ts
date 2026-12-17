// Print and the site pages (D-106). happy-dom cannot lay out a page for print, so these are contract tests on the
// stylesheet and on how App.tsx marks its pages. The rendered result (A4 PDF from every page, with and without a
// score) is checked in headless Chromium; see docs/TESTING.md.
import { describe, expect, it } from 'vitest';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;
const printCss = fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8');
const siteCss = fs.readFileSync(`${srcDir}/site.css`, 'utf8');
const appTsx = fs.readFileSync(`${srcDir}/App.tsx`, 'utf8');
const printOnly = (printCss.match(/@media print \{[\s\S]*?\n\}/g) ?? []).join('\n');

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? '';
}

describe('every page wrapper is marked, so print can tell the pages apart', () => {
  const wrappers = [...appTsx.matchAll(/<div className="page[^"]*"([^>]*)>/g)].map((m) => m[1] ?? '');
  it('finds the five page wrappers in App.tsx', () => {
    expect(wrappers).toHaveLength(5);
  });
  it('gives each wrapper a data-page attribute, and the Practise page its own', () => {
    for (const attrs of wrappers) expect(attrs).toMatch(/data-page="[a-z]+"/);
    expect(wrappers.filter((a) => a.includes('data-page="practise"'))).toHaveLength(1);
    expect(wrappers.map((a) => /data-page="([a-z]+)"/.exec(a)?.[1]).sort()).toEqual(['find', 'help', 'home', 'hymns', 'practise']);
  });
});

describe('print shows the Practise page only (D-106)', () => {
  it('hides every page that is not the Practise page, with !important so no screen rule can win', () => {
    expect(ruleBody(printOnly, ".page:not([data-page='practise'])")).toMatch(/display:\s*none\s*!important/);
  });
  it('shows the Practise page in print even while it is hidden for another route', () => {
    expect(ruleBody(printOnly, ".page[data-page='practise'][hidden]")).toMatch(/display:\s*block\s*!important/);
  });
  it('keeps the Practise page hidden on screen when another page is open (the hidden attribute is still set by App)', () => {
    expect(appTsx).toContain('data-page="practise" hidden={!onPractise}');
  });
  it('makes the page wrapper a plain block in print (on screen it is a flex column)', () => {
    expect(ruleBody(siteCss, '.page')).toContain('display: flex');
    expect(ruleBody(printOnly, '.page')).toMatch(/display:\s*block/);
  });
  it('ties the wrapper block rule to print only: the screen rule is not changed', () => {
    expect(siteCss).not.toMatch(/\.page:not\(\[data-page/);
  });
  it('still hides the heading of the Practise page and the other chrome in print', () => {
    expect(printOnly).toMatch(/\.page__title,/);
    expect(printOnly).toMatch(/\.app__header,/);
  });
  it('leaves no other flex or grid wrapper that this branch added between the page and the score unprinted-as-block', () => {
    // .app and .app__main are already forced to block; the new wrappers are .page only.
    expect(ruleBody(printOnly, '.app__main')).toContain('display: block');
    const wrapperClasses = [...appTsx.matchAll(/<div className="(page[^"]*)"/g)].map((m) => m[1]);
    for (const cls of wrapperClasses) expect(['page', 'page page--home']).toContain(cls);
  });
});
