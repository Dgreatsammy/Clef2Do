// Bundles the listening page script (classic script, no module loading, so index.html also works from file://).
//   node docs/audio/tools/build-listen.mjs
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { repoRoot } from './pw.mjs';

const { build } = await import(createRequire(path.join(repoRoot, 'package.json')).resolve('vite'));
await build({
  root: repoRoot,
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: 'docs/audio/listen',
    emptyOutDir: false,
    minify: true,
    lib: { entry: 'docs/audio/tools/listen-entry.js', formats: ['iife'], name: 'ListenTestBundle', fileName: () => 'listen.js' },
  },
});

// The Choir Samples recordings, as a classic script (works from file://, where fetch is blocked).
const bin = readFileSync(path.join(repoRoot, 'public/audio/choir-samples/choir-samples.bin'));
writeFileSync(
  path.join(repoRoot, 'docs/audio/listen/choir-samples-data.js'),
  `// VocalSet (Wilkins et al., ISMIR 2018), CC BY 4.0, https://doi.org/10.5281/zenodo.1193957. Cut, looped, ADPCM-coded; see docs/audio/CHOIR-VOICE-SAMPLES-REPORT.md.\nwindow.ChoirSamplesData = '${bin.toString('base64')}';\n`,
);
