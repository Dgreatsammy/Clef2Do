// Contract test on App.css (pilot hardening P1-2): the Loop checkbox and the "Import statistics" summary
// keep an interactive area of at least 44 px. The numbers measured in a browser are in the pull request.
import { describe, expect, it } from 'vitest';

interface NodeFs {
  readFileSync: (path: string, encoding: string) => string;
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const srcDir = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../..`;
const appCss = fs.readFileSync(`${srcDir}/App.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const playbackSource = fs.readFileSync(`${srcDir}/components/PlaybackControls/PlaybackControls.tsx`, 'utf8');

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(appCss);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? '';
}

describe('Loop checkbox tap target', () => {
  it('the whole label is the target: the input sits inside the label with the text', () => {
    expect(playbackSource).toMatch(/<label className="pb-choice">\s*<input\s+type="checkbox"[\s\S]*?\/>\s*Loop\s*<\/label>/);
  });

  it('the label is a flex row at least 44 px tall, with padding around the text', () => {
    const body = rule('.pb-choice');
    expect(body).toMatch(/display:\s*inline-flex/);
    expect(body).toMatch(/align-items:\s*center/);
    expect(body).toMatch(/min-height:\s*44px/);
    expect(body).toMatch(/padding:/);
  });

  it('the visible checkbox stays 22 px and is not hidden, so its semantics and focus ring are native', () => {
    const body = rule('.pb-choice input');
    expect(body).toMatch(/width:\s*1\.375rem/);
    expect(body).toMatch(/height:\s*1\.375rem/);
    expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0|appearance:\s*none/);
  });

  it('the playback focus-visible ring still covers checkboxes', () => {
    expect(appCss).toMatch(/\.playback input:focus-visible/);
  });
});

describe('Import statistics summary tap target', () => {
  const body = (): string => rule('.import-stats summary');

  it('is at least 44 px tall with padding, counted inside the box', () => {
    expect(body()).toMatch(/min-height:\s*44px/);
    expect(body()).toMatch(/padding:\s*0\.75rem\s+0/);
    expect(body()).toMatch(/box-sizing:\s*border-box/);
  });

  it('keeps the pointer cursor and centred text, and does not remove the native disclosure behaviour', () => {
    expect(body()).toMatch(/cursor:\s*pointer/);
    expect(body()).toMatch(/text-align:\s*center/);
    expect(body()).not.toMatch(/display:\s*none|pointer-events:\s*none|outline:\s*none/);
  });
});
