// Render the benchmark sheets with verovio to HTML, PDF and 300 dpi PNG per page (input of degrade.mjs).
// usage: node render.mjs [--repo REPO_ROOT] [--out DIR] [--sheets sheets.json] [--only ID] [--withheld DIR] [--unconfirmed-dir DIR]
//   Defaults: repo = this checkout, out = ../work/render, sheets = ./sheets.json.
//   Sheets whose source is missing (withheld or unconfirmed-licence files you do not have) are reported and skipped.
// Provenance: derived from the investigation's omr/render.mjs (local, not committed); paths and browser lookup made configurable.
import fs from 'node:fs'
import path from 'node:path'
import { FLAT_DIR, HERE, parseArgs, launchBrowser, newToolkit, paperMm, verovioOptions, resolveSource } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const out = a.out || path.join(FLAT_DIR, 'work/render')
const sheets = JSON.parse(fs.readFileSync(a.sheets || path.join(HERE, 'sheets.json'), 'utf8'))
fs.mkdirSync(out, { recursive: true })
const mk = await newToolkit()
const browser = await launchBrowser()
for (const s of sheets) {
  if (a.only && s.id !== a.only) continue
  const f = resolveSource(s.file, a)
  if (!fs.existsSync(f)) { console.log(`SKIP ${s.id}: source not available (${s.file})`); continue }
  const tk = mk()
  const [wmm, hmm] = paperMm(s.paper)
  tk.setOptions(verovioOptions(s))
  const ok = f.endsWith('.mxl') ? tk.loadZipDataBuffer(fs.readFileSync(f).buffer.slice(0)) : tk.loadData(fs.readFileSync(f, 'utf8'))
  const n = tk.getPageCount()
  console.log(s.id, 'load', ok, 'pages', n)
  let html = `<html><head><style>@page{size:${wmm}mm ${hmm}mm;margin:0}html,body{margin:0;padding:0;background:#fff}.p{width:${wmm}mm;height:${hmm}mm;page-break-after:always;overflow:hidden}.p svg{width:100%;height:100%;display:block}</style></head><body>`
  for (let i = 1; i <= n; i++) html += '<div class="p">' + tk.renderToSVG(i) + '</div>'
  html += '</body></html>'
  fs.writeFileSync(path.join(out, `${s.id}.html`), html)
  const px = Math.round((wmm / 25.4) * 300), py = Math.round((hmm / 25.4) * 300)
  const pg = await browser.newPage({ viewport: { width: px, height: py }, deviceScaleFactor: 1 })
  await pg.setContent(html.replace(/<style>/, `<style>.p{width:${px}px!important;height:${py}px!important;}`))
  const els = await pg.$$('.p')
  for (let i = 0; i < els.length && i < 8; i++) await els[i].screenshot({ path: path.join(out, `${s.id}-p${i + 1}.png`) })
  await pg.close()
  const pp = await browser.newPage()
  await pp.setContent(html)
  await pp.pdf({ path: path.join(out, `${s.id}.pdf`), preferCSSPageSize: true, printBackground: true })
  await pp.close()
  fs.writeFileSync(path.join(out, `${s.id}.pages`), String(n))
}
await browser.close()
