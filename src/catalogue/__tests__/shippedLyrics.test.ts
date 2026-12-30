// @vitest-environment happy-dom
// A hymn whose text rights are unknown shows no words, but opening its score shows the lyrics inside the score file.
// This reads every shipped library score (.mxl included) and checks that no such hymn has a score with lyric text.
import { describe, expect, it } from 'vitest';
import { decodeXmlBytes, decompressMxl } from '../../import/decompressMxl.ts';
import { hasLyricText, lyricErrors } from '../files.ts';
import type { HymnCatalogue } from '../types.ts';

interface NodeFs {
  readFileSync: {
    (path: string, encoding: string): string;
    (path: string): Uint8Array;
  };
}
const fsSpec = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsSpec)) as NodeFs;
const root = `${(import.meta as ImportMeta & { dirname: string }).dirname}/../../..`;
const json = JSON.parse(fs.readFileSync(`${root}/data/catalogue/catalogue.json`, 'utf8')) as HymnCatalogue;

describe('shipped scores and unassessed words', () => {
  it('no hymn with unknown or restricted text rights has a playable score file that holds lyric text', async () => {
    const entries = (JSON.parse(fs.readFileSync(`${root}/public/library/catalogue.json`, 'utf8')) as { entries: { id: string; file: string }[] }).entries;
    const withLyrics = new Set<string>();
    for (const e of entries) {
      const bytes = fs.readFileSync(`${root}/public/library/${e.file}`);
      const xml = e.file.endsWith('.mxl')
        ? await decompressMxl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
        : decodeXmlBytes(bytes, e.file, true).text;
      if (hasLyricText(xml)) withLyrics.add(e.id);
    }
    // The scores that carry lyrics are exactly those of hymns whose text rights allow a first line.
    expect([...withLyrics].sort()).toEqual(['at-calvary', 'for-a-thousand-tongues', 'lift-every-voice-and-sing', 'where-you-lead']);
    expect(lyricErrors(json, withLyrics)).toEqual([]);
  });
});
