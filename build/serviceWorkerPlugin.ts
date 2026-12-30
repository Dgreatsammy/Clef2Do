// Vite plugin that writes sw.js after a production build (D-038, offline-share Req 1.1).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { serviceWorkerSource } from './serviceWorkerSource.ts';

const WORKER_FILE = 'sw.js';

function listFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listFiles(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

/**
 * Library score files are fetched when chosen and cached by the worker then, so they are not precached. The ACAPELLA
 * recordings (about 8 MB, audio/recorded-choir/) are the same kind of lazy asset: the page fetches them when that instrument is
 * chosen and keeps them in its own Cache API cache (src/audio/recordedChoir/bank.ts), so they are not part of every user's install.
 * The hymn detail files (catalogue/hymns/) are cached when a hymn is opened. The small index and manifest are precached.
 */
export function precacheFiles(files: readonly string[]): string[] {
  return files.filter(
    (name) => !/^library\/.+\.(mxl|musicxml)$/.test(name) && !/^audio\/recorded-choir\//.test(name) && !/^catalogue\/hymns\/.+\.json$/.test(name),
  );
}

export function serviceWorkerPlugin(): Plugin {
  let outDir = '';
  return {
    name: 'solfa-service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config: ResolvedConfig): void {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle(): void {
      // A failed build may not have produced the output directory; do not mask its error.
      if (!existsSync(outDir)) return;
      const files = listFiles(outDir)
        .map((full) => relative(outDir, full).split(sep).join('/'))
        .filter((name) => name !== WORKER_FILE && !name.endsWith('.map'))
        .sort();
      const hash = createHash('sha256');
      for (const name of files) {
        hash.update(name);
        hash.update('\0');
        hash.update(readFileSync(join(outDir, name)));
        hash.update('\0');
      }
      const version = hash.digest('hex').slice(0, 16);
      writeFileSync(join(outDir, WORKER_FILE), serviceWorkerSource({ version, files: precacheFiles(files) }));
    },
  };
}
