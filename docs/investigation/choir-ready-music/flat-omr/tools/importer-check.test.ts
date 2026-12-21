// Import every Flat output through the REAL Clef2Do pipeline (read-only use of src/). This is a benchmark tool, not an app test:
// the repo's own vitest config only collects src/**/*.test.ts, so `pnpm test` never runs this file. Run it from the repo root with
//   FLAT_OUT=docs/investigation/choir-ready-music/flat-omr/work/flat-out pnpm exec vitest run \
//     -c docs/investigation/choir-ready-music/flat-omr/tools/importer-check.vitest.config.ts
// FLAT_OUT defaults to flat-omr/work/flat-out. Without outputs the test is skipped. Writes importer.json next to the outputs.
// @vitest-environment happy-dom
import { it } from 'vitest'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const OUT = resolve(process.env.FLAT_OUT ?? 'docs/investigation/choir-ready-music/flat-omr/work/flat-out')
const REPO = resolve(process.env.REPO ?? '.')

it.skipIf(!existsSync(OUT))('imports each Flat output through runImportPipeline', async () => {
  const { runImportPipeline } = await import(/* @vite-ignore */ join(REPO, 'src/import/pipeline.ts'))
  const rows: unknown[] = []
  for (const id of readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    for (const f of ['flat.mxl', 'flat.musicxml']) {
      const p = join(OUT, id, f)
      if (!existsSync(p)) continue
      const r = await runImportPipeline(new File([readFileSync(p)], f))
      rows.push(
        r.ok
          ? { id, file: f, ok: true, parts: r.value.parts.map((x: any) => ({ name: x.name, voice: x.voice, measures: x.measures.length })), skipped: r.value.skippedNotes ?? null, omittedParts: r.value.omittedParts ?? null }
          : { id, file: f, ok: false, code: r.error.code, message: r.error.message },
      )
      break
    }
  }
  writeFileSync(join(OUT, 'importer.json'), JSON.stringify(rows, null, 1))
})
