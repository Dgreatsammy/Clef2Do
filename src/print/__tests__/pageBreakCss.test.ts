// Contract tests on the print stylesheet for page breaks and box borders (D-086). Real pagination is checked
// in a browser (see the task report); these guard the rules that keep systems whole.
import { describe, expect, it } from 'vitest';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;
const printCss = fs.readFileSync(`${srcDir}/print/printStyles.css`, 'utf8');
const staffTsx = fs.readFileSync(`${srcDir}/components/StaffView/StaffView.tsx`, 'utf8');

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(printCss);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? '';
}

describe('print page breaks and borders', () => {
  it('keeps a measure, a staff system and its svg whole', () => {
    expect(rule('.measure')).toContain('break-inside: avoid');
    expect(rule('.staff-system,\n  .staff-svg')).toContain('break-inside: avoid');
  });
  it('draws a staff system as its own svg, so a page break cannot cut through one', () => {
    expect(staffTsx).toContain('className="staff-svg"');
    expect(staffTsx).toMatch(/layout\.systems\.map\(\(system, i\) => \{[\s\S]*<svg/);
  });
  it('closes the box of a printed measure on all four sides', () => {
    const scroll = rule('.measure__scroll');
    expect(scroll).toContain('border: 2px solid #000');
    expect(scroll).toContain('border-width: 1px 2px');
  });
});

describe('print hides the site chrome (D-106)', () => {
  const hidden = rule('.app__header,\n  .app__footer,\n  .import,\n  .guide,\n  .playback,\n  .transport,\n  .tools,\n  .no-print,\n  .skip-link,\n  .page__title,\n  .theme-deco');
  it('lists the header, footer, skip link, page heading and screen-only blocks as not printed', () => {
    expect(hidden).toContain('display: none');
  });
  it('marks every added piece of site chrome no-print in its component', () => {
    const read = (p: string): string => fs.readFileSync(`${srcDir}/${p}`, 'utf8');
    expect(read('components/SiteNav.tsx')).toContain('no-print');
    expect(read('components/OnboardingCard.tsx')).toContain('no-print');
    expect(read('components/ImportStats.tsx')).toContain('no-print');
    expect(read('components/SuggestFeature.tsx')).toContain('no-print');
    expect(read('components/ThemeControl.tsx')).toContain('no-print');
    expect(read('components/OfflineStatus.tsx')).toContain('no-print');
    expect(read('components/BackToTop.tsx')).toContain('no-print');
    expect(read('components/PlaybackControls/FloatingToolbar.tsx')).toContain('no-print');
    const app = read('App.tsx');
    for (const cls of ['current-score', 'link-notice', 'melody-entry']) {
      expect(app, cls).toMatch(new RegExp(`className="[^"]*${cls}[^"]*no-print`));
    }
    // The Load / Cancel question is one shared component now.
    expect(read('components/ScoreImport/ReplaceConfirm.tsx')).toMatch(/className="[^"]*link-confirm[^"]*no-print/);
  });
  it('names the skip link and the page heading in the hidden list', () => {
    expect(printCss).toMatch(/\.skip-link,\s*\.page__title,/);
  });
});
