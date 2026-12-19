// Bundles the listening page script (classic script, no module loading, so index.html also works from file://).
//   node docs/audio/tools/build-listen.mjs
import path from 'node:path';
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
