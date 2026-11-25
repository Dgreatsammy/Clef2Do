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
