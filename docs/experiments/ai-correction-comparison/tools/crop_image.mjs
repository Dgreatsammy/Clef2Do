// Crop (and optionally rescale) a region of a raster image using headless Chromium.
// Used for the real public-domain scans, which are cropped but never otherwise edited.
//   PLAYWRIGHT_DIR=... CHROMIUM=... node crop_image.mjs <in> <out.png> <x> <y> <w> <h> [scale=1]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const [inp, out, x, y, w, h, scale = '1'] = process.argv.slice(2)
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'x.js'))
const { chromium } = require('playwright')
const b64 = fs.readFileSync(inp).toString('base64')
const mime = inp.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
const s = Number(scale)
const W = Math.round(Number(w) * s), H = Math.round(Number(h) * s)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] })
const pg = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
await pg.setContent(
  `<html><body style="margin:0;background:#fff;overflow:hidden"><div style="width:${W}px;height:${H}px;overflow:hidden;position:relative"><img id="i" src="data:${mime};base64,${b64}" style="position:absolute;left:${-x * s}px;top:${-y * s}px;image-rendering:auto"></div></body></html>`,
)
await pg.evaluate(async () => {
  const i = document.getElementById('i')
  await i.decode()
})
await pg.evaluate((s) => {
  const i = document.getElementById('i')
  i.style.width = i.naturalWidth * s + 'px'
}, s)
await pg.screenshot(out.toLowerCase().endsWith('.jpg') ? { path: out, type: 'jpeg', quality: 88 } : { path: out })
await browser.close()
console.log('wrote', out, W + 'x' + H)
