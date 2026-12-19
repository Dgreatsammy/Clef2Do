// Render page images and crops for the "rendered from known source" items with verovio.
// Not part of the app build. Needs verovio 6.4.1 and playwright, which are NOT repo dependencies:
//   VEROVIO_DIR=/path/to/node_modules/verovio  PLAYWRIGHT_DIR=/path/to/playwright  CHROMIUM=/path/to/chrome \
//   node render.mjs <source-dir> <dataset-dir> <crop-src-dir>   (crop-src-dir is written by build_dataset.py)
// Reads <dataset-dir>/items.synthetic.json, writes images/pages and images/crops, and adds
// page/crop paths and pixel sizes back into the same JSON file.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const [srcDir, dsDir, cropSrcDir] = process.argv.slice(2)
const V = process.env.VEROVIO_DIR
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'x.js'))
const { chromium } = require('playwright')
const { default: createVerovioModule } = await import(pathToFileURL(path.join(V, 'dist/verovio-module.mjs')))
const { VerovioToolkit } = await import(pathToFileURL(path.join(V, 'dist/verovio.mjs')))

// paper and scale follow the earlier OMR benchmark's sheets.json (.compat4/omr/sheets.json)
const LAYOUT = {
  wenceslas: ['A4', 85], amazing: ['A4', 85], levs: ['A4', 70], evening: ['A4', 85], hark: ['A4', 85],
  synth: ['A4', 85], silent: ['A5', 85], whereyou: ['A5', 85], calvary: ['A5', 85],
}
const PAGE_DPI = 150
const CROP_DPI = 160
const CROP_SCALE = 100

const items = JSON.parse(fs.readFileSync(path.join(dsDir, 'items.synthetic.json'), 'utf8'))
const VM = await createVerovioModule()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
fs.mkdirSync(path.join(dsDir, 'images/pages'), { recursive: true })
fs.mkdirSync(path.join(dsDir, 'images/crops'), { recursive: true })

function pngSize(file) {
  const b = fs.readFileSync(file)
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

function baseOptions(extra) {
  return { footer: 'none', breaks: 'auto', svgViewBox: true, lyricSize: 4.5, lyricWordSpace: 3, mnumInterval: 0, header: 'none',
    pageMarginLeft: 100, pageMarginRight: 100, pageMarginTop: 120, pageMarginBottom: 100, ...extra }
}

function load(file, tk, dir = srcDir) {
  const full = path.join(dir, file)
  if (!tk.loadData(fs.readFileSync(full, 'utf8'))) throw new Error('verovio could not load ' + file)
}

function measureList(tk) {
  // [{id, n}] in score order, from the MEI export
  const mei = tk.getMEI({})
  const out = []
  for (const m of mei.matchAll(/<measure\b[^>]*>/g)) {
    const id = /xml:id="([^"]+)"/.exec(m[0])?.[1]
    const n = /\bn="([^"]*)"/.exec(m[0])?.[1]
    out.push({ id, n })
  }
  return out
}

async function shoot(html, selector, file, width, height) {
  const pg = await browser.newPage({ viewport: { width: Math.ceil(width) + 4, height: Math.ceil(height) + 4 }, deviceScaleFactor: 1 })
  await pg.setContent(html)
  await pg.evaluate(() => document.querySelectorAll('.mNum').forEach((e) => e.remove()))
  const el = await pg.$(selector)
  await el.screenshot({ path: file })
  await pg.close()
}

const pageCache = new Map() // source_key -> {tk, measures, pages:Set}
for (const it of items) {
  const [paper, scale] = LAYOUT[it.source_key]
  const [wmm, hmm] = paper === 'A5' ? [148, 210] : [210, 297]
  // ---- page
  let pc = pageCache.get(it.source_key)
  if (!pc) {
    const tk = new VerovioToolkit(VM)
    tk.setOptions(baseOptions({ scale, pageWidth: Math.round((wmm * 10 * 100) / scale), pageHeight: Math.round((hmm * 10 * 100) / scale), adjustPageHeight: true }))
    load(it.source_file, tk)
    pc = { tk, measures: measureList(tk), done: new Set() }
    pageCache.set(it.source_key, pc)
  }
  const first = pc.measures.find((m) => m.n === String(it.measures[0]))
  const last = pc.measures.find((m) => m.n === String(it.measures[1]))
  if (!first || !last) throw new Error('measure not found ' + it.id)
  const p1 = pc.tk.getPageWithElement(first.id)
  const p2 = pc.tk.getPageWithElement(last.id)
  it.page_of_first_measure = p1
  it.crop_spans_pages = p1 !== p2
  const pageFile = `images/pages/${it.source_key}-p${p1}.png`
  if (!pc.done.has(p1)) {
    const svg = pc.tk.renderToSVG(p1)
    const vb0 = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
    const w = (wmm / 25.4) * PAGE_DPI, h = ((+vb0[2] * scale) / 100 / 10 / 25.4) * PAGE_DPI
    const html = `<html><body style="margin:0;background:#fff"><div id="p" style="width:${w}px;height:${h}px;background:#fff">${svg.replace('<svg ', `<svg style="width:${w}px;height:${h}px;display:block" `)}</div></body></html>`
    await shoot(html, '#p', path.join(dsDir, pageFile), w, h)
    pc.done.add(p1)
  }
  it.page = pageFile
  it.page_px = pngSize(path.join(dsDir, pageFile))
  // ---- crop (fresh toolkit, measureRange selection by 1-based index in score order)
  const tk = new VerovioToolkit(VM)
  tk.setOptions(baseOptions({ scale: CROP_SCALE, pageWidth: 3000, pageHeight: 3000, adjustPageHeight: true, adjustPageWidth: true, breaks: 'none', pageMarginLeft: 60, pageMarginRight: 60, pageMarginTop: 60, pageMarginBottom: 60 }))
  load(it.id + '.musicxml', tk, cropSrcDir)
  const ms = measureList(tk)
  const i1 = ms.findIndex((m) => m.n === String(it.measures[0])) + 1
  const i2 = ms.findIndex((m) => m.n === String(it.measures[1])) + 1
  tk.select({ measureRange: `${i1}-${i2}` })
  tk.redoLayout()
  const svg = tk.renderToSVG(1)
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  const w = ((+vb[1] * CROP_SCALE) / 100 / 10 / 25.4) * CROP_DPI
  const h = ((+vb[2] * CROP_SCALE) / 100 / 10 / 25.4) * CROP_DPI
  const html = `<html><body style="margin:0;background:#fff"><div id="p" style="width:${w}px;height:${h}px;background:#fff">${svg.replace(/<svg /, `<svg style="width:${w}px;height:${h}px;display:block" `)}</div></body></html>`
  const cropFile = `images/crops/${it.id}.png`
  await shoot(html, '#p', path.join(dsDir, cropFile), w, h)
  it.crop = cropFile
  it.crop_px = pngSize(path.join(dsDir, cropFile))
  console.log(it.id, it.source_key, 'm', it.measures.join('-'), 'page', pageFile, it.page_px.join('x'), 'crop', it.crop_px.join('x'), it.crop_spans_pages ? 'SPANS PAGES' : '')
}
await browser.close()
fs.writeFileSync(path.join(dsDir, 'items.synthetic.json'), JSON.stringify(items, null, 1))
