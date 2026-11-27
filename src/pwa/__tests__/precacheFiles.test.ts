import { describe, expect, it } from 'vitest';
import { precacheFiles } from '../../../build/serviceWorkerPlugin.ts';

describe('precacheFiles', () => {
  it('drops library score files and keeps the catalogue and everything else', () => {
    const files = ['index.html', 'library/catalogue.json', 'library/abendbild-12e2b96f.mxl', 'library/amazing-grace-0a1b2c3d.musicxml', 'assets/a.js', 'samples/x.mxl'];
    expect(precacheFiles(files)).toEqual(['index.html', 'library/catalogue.json', 'assets/a.js', 'samples/x.mxl']);
  });
});
