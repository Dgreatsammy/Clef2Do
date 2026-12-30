import { describe, expect, it } from 'vitest';
import { precacheFiles } from '../../../build/serviceWorkerPlugin.ts';

describe('precacheFiles', () => {
  it('drops library score files and keeps the catalogue and everything else', () => {
    const files = ['index.html', 'library/catalogue.json', 'library/abendbild-12e2b96f.mxl', 'library/amazing-grace-0a1b2c3d.musicxml', 'assets/a.js', 'samples/x.mxl'];
    expect(precacheFiles(files)).toEqual(['index.html', 'library/catalogue.json', 'assets/a.js', 'samples/x.mxl']);
  });

  it('keeps the ACAPELLA recordings out of the install: they are fetched when that instrument is chosen', () => {
    const files = ['index.html', 'audio/recorded-choir/recorded-choir-baseline.bin', 'assets/voice-abc.js', 'assets/worker-abc.js'];
    expect(precacheFiles(files)).toEqual(['index.html', 'assets/voice-abc.js', 'assets/worker-abc.js']);
  });

  it('keeps the small catalogue index and manifest in the install and drops the hymn detail files', () => {
    const files = ['index.html', 'catalogue/index.json', 'catalogue/manifest.json', 'catalogue/hymns/amazing-grace.0123456789abcdef.json'];
    expect(precacheFiles(files)).toEqual(['index.html', 'catalogue/index.json', 'catalogue/manifest.json']);
  });
});
