// Shared by the tests that run scripts/catalogue-import.mjs. The script is TypeScript-importing ESM: it needs Node's type
// stripping, which is on by default only from Node 22.18 (and 23.6). package.json allows Node ^22.12, where it needs
// --experimental-strip-types. This detects what the running Node needs, so the tests pass the flag when required and are
// skipped with a clear message when the Node cannot strip types at all.
interface NodeCp {
  spawnSync: (cmd: string, args: string[], o: { encoding: 'utf8' }) => { status: number | null; stdout: string };
}
const cp = (await import(/* @vite-ignore */ 'node:child_process')) as NodeCp;

function detect(): { flags: string[]; supported: boolean; note: string } {
  const probe = cp.spawnSync(process.execPath, ['-p', 'String(process.features.typescript)'], { encoding: 'utf8' });
  const feature = probe.stdout.trim();
  if (probe.status === 0 && (feature === 'strip' || feature === 'transform' || feature === 'true')) return { flags: [], supported: true, note: `Node ${process.version}: type stripping is on by default` };
  const flagged = cp.spawnSync(process.execPath, ['--experimental-strip-types', '-p', '1'], { encoding: 'utf8' });
  if (flagged.status === 0) return { flags: ['--experimental-strip-types'], supported: true, note: `Node ${process.version}: type stripping needs --experimental-strip-types (passed by the tests)` };
  return { flags: [], supported: false, note: `Node ${process.version} cannot strip TypeScript types; the script tests are skipped. Use Node 22.18 or later.` };
}

export const nodeScript = detect();
if (!nodeScript.supported) console.warn(nodeScript.note);
