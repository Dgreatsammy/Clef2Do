// Entry of the stand-alone listening page (docs/audio/listen/index.html). Bundled by build-listen.mjs.
// The Choir Samples recordings come from choir-samples-data.js (the same file as public/audio/choir-samples/
// choir-samples.bin, base64), loaded by a script tag before this one, so the page also works from file://.
import { render, analyse, SATB, sampleSource } from './render-lib.js';
import passage from '../data/passage.json';

sampleSource.load = async () => {
  const text = window.ChoirSamplesData;
  if (typeof text !== 'string') throw new Error('choir-samples-data.js is missing');
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
};

window.ListenTest = { render, analyse, SATB, passage };
