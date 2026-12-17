// @vitest-environment happy-dom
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
  it('loads the print stylesheet after the site stylesheet, so the equal-specificity .page rule wins in print', () => {
    expect(appTsx.indexOf("import './print/printStyles.css'")).toBeGreaterThan(appTsx.indexOf("import './site.css'"));
  });
  it('applies the hide rule to every page except Practise and the show rule to Practise, on real elements', () => {
    const hide = ".page:not([data-page='practise'])";
    const show = ".page[data-page='practise'][hidden]";
    expect(printOnly).toContain(hide);
    expect(printOnly).toContain(show);
    const pages = [...appTsx.matchAll(/data-page="([a-z]+)"/g)].map((m) => m[1] ?? '');
    expect(new Set(pages).size).toBe(5);
    for (const name of new Set(pages)) {
      const el = document.createElement('div');
      el.className = 'page';
      el.setAttribute('data-page', name);
      el.hidden = true; // every page not shown on screen carries `hidden`, Practise included
      expect(el.matches(hide), `${name} hidden in print`).toBe(name !== 'practise');
      expect(el.matches(show), `${name} shown in print`).toBe(name === 'practise');
    }
  });
  it('has no other rule that sets a page wrapper back to flex or grid in print', () => {
    expect(printOnly).not.toMatch(/\.page[^{,]*\{[^}]*display:\s*(flex|grid)/);
  });
});
