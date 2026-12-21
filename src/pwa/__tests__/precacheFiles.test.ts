import { describe, expect, it } from 'vitest';
import { precacheFiles } from '../../../build/serviceWorkerPlugin.ts';

describe('precacheFiles', () => {
  it('drops library score files and keeps the catalogue and everything else', () => {
    const files = ['index.html', 'library/catalogue.json', 'library/abendbild-12e2b96f.mxl', 'library/amazing-grace-0a1b2c3d.musicxml', 'assets/a.js', 'samples/x.mxl'];
    expect(precacheFiles(files)).toEqual(['index.html', 'library/catalogue.json', 'assets/a.js', 'samples/x.mxl']);
  });

  it('keeps the Choir Samples recordings out of the install: they are fetched when that instrument is chosen', () => {
    const files = ['index.html', 'audio/choir-samples/choir-samples.bin', 'assets/choirSamples-abc.js'];
    expect(precacheFiles(files)).toEqual(['index.html', 'assets/choirSamples-abc.js']);
  });

  it('keeps the Recorded Choir (Baseline) bank out of the install as well', () => {
    const files = ['index.html', 'audio/recorded-choir/recorded-choir-baseline.bin', 'assets/recordedChoirVoice-abc.js'];
    expect(precacheFiles(files)).toEqual(['index.html', 'assets/recordedChoirVoice-abc.js']);
  });
});
