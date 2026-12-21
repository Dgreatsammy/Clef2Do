// Import every Flat output through the REAL Clef2Do pipeline (read-only use of src/). Not part of the app test suite:
// copy this file and a vitest config (environment happy-dom, server.fs.strict=false) to a scratch folder OUTSIDE the repo,
// as .compat4/inv/s2/vitest does, then: FLAT_OUT=... REPO=... npx vitest run
import { it } from 'vitest'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
it('imports each Flat output through runImportPipeline', async () => {
  const REPO = process.env.REPO as string, OUT = process.env.FLAT_OUT as string
  const { runImportPipeline } = await import(join(REPO, 'src/import/pipeline.ts'))
  const rows: unknown[] = []
  for (const id of readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    for (const f of ['flat.mxl', 'flat.musicxml']) {
      const p = join(OUT, id, f); if (!existsSync(p)) continue
      const r = await runImportPipeline(new File([readFileSync(p)], f))
      rows.push(r.ok ? { id, file: f, ok: true, parts: r.value.parts.map((x: any) => ({ name: x.name, voice: x.voice, measures: x.measures.length })), skipped: r.value.skippedNotes ?? null, omittedParts: r.value.omittedParts ?? null }
        : { id, file: f, ok: false, code: r.error.code, message: r.error.message })
      break
    }
  }
  writeFileSync(join(OUT, 'importer.json'), JSON.stringify(rows, null, 1))
})
