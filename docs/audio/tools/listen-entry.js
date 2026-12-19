// Entry of the stand-alone listening page (docs/audio/listen/index.html). Bundled by build-listen.mjs.
import { render, analyse, SATB } from './render-lib.js';
import passage from '../data/passage.json';

window.ListenTest = { render, analyse, SATB, passage };
