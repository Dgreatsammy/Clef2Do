// Combine the E, G and I renders (from render.mjs) into the 9-page mixed A5/A4 PDF MP9-combined-E-G-I.pdf.
// usage: node combine.mjs [--render-dir DIR] [--out FILE]   Defaults: ../work/render and ../work/render/MP9-combined-E-G-I.pdf
// Provenance: derived from the investigation's combine.mjs (local, not committed); paths made configurable.
import fs from 'node:fs'
import path from 'node:path'
import { FLAT_DIR, parseArgs, launchBrowser } from './lib.mjs'

const a = parseArgs(process.argv.slice(2))
const R = a['render-dir'] || path.join(FLAT_DIR, 'work/render')
const outFile = a.out || path.join(R, 'MP9-combined-E-G-I.pdf')
const parts = [['E-at-calvary', 'a5'], ['G-levs', 'a4'], ['I-thousand-tongues', 'a5']]
let html = '<html><head><style>@page a5{size:148mm 210mm;margin:0}@page a4{size:210mm 297mm;margin:0}html,body{margin:0;background:#fff}.p{page-break-after:always;overflow:hidden}.p svg{width:100%;height:100%;display:block}.a5{page:a5;width:148mm;height:210mm}.a4{page:a4;width:210mm;height:297mm}</style></head><body>'
for (const [id, cls] of parts) {
  const h = fs.readFileSync(path.join(R, id + '.html'), 'utf8')
  html += h.split('<body>')[1].split('</body>')[0].replace(/<div class="p">/g, `<div class="p ${cls}">`)
}
html += '</body></html>'
const b = await launchBrowser()
const p = await b.newPage()
await p.setContent(html)
await p.pdf({ path: outFile, preferCSSPageSize: true, printBackground: true })
await b.close()
console.log('wrote', outFile)
