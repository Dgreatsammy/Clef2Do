#!/usr/bin/env node
// Scores a runner results directory against the ground truth. Reads only; makes no network calls.
//   node score.mjs <results/run-id> [--review ../ground-truth/human-review.json] [--evidence ../results/<run-id>/evidence-review.json]
// Automatic part: verdict, category, location. Manual part (a person fills in): whether the visual evidence
// matches the image. Without the evidence file no response is counted as a "useful correction".
// Prints Markdown. Writes <results-dir>/review-sheet.csv for the manual evidence review.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const [dir, ...rest] = process.argv.slice(2)
if (!dir) { console.error('usage: score.mjs <results-dir> [--review file] [--evidence file]'); process.exit(2) }
const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null }
const gt = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'ground-truth/ground-truth.json'), 'utf8')).map((g) => [g.id, g]))
const review = opt('--review') ? JSON.parse(fs.readFileSync(opt('--review'), 'utf8')) : {}
const evidence = opt('--evidence') ? JSON.parse(fs.readFileSync(opt('--evidence'), 'utf8')) : {}
const recs = fs.readdirSync(dir).filter((f) => f.includes('__') && f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))

const CRITICAL = new Set(['pitch', 'accidental', 'octave', 'duration', 'rest', 'tie_slur', 'voice_assignment', 'chord_structure', 'key_signature', 'meter'])
function eligibility(g) {
  const r = review[g.id]
  if (r === 'confirmed') return 'eligible'
  if (r === 'inconclusive') return 'excluded'
  if (g.ground_truth_status === 'verified_by_construction') return 'eligible'
  if (g.ground_truth_status === 'needs_human_review') return 'provisional'
  return 'excluded'
}
function classify(rec, g) {
  const a = rec.answer
  if (!a || (rec.schema_errors ?? []).length || rec.incomplete || rec.refusal) return 'invalid'
  if (g.discrepancy_expected) {
    if (a.verdict === 'cannot_determine') return 'abstained'
    if (a.verdict === 'no_discrepancy') return 'missed'
    const catOk = a.category === g.category
    const barOk = a.bar == null || g.bar == null || a.bar === g.bar
    const pvOk = !g.label || g.label === 'all parts' || !a.part_voice || g.label.split(' <-> ').some((l) => a.part_voice.toLowerCase().includes(l.toLowerCase()) || l.toLowerCase().includes(a.part_voice.toLowerCase()))
    return catOk && barOk && pvOk ? 'found' : 'wrong_correction'
  }
  if (a.verdict === 'no_discrepancy') return 'correct_negative'
  if (a.verdict === 'cannot_determine') return 'abstained'
  return 'false_positive'
}
const rows = recs.map((r) => ({ r, g: gt.get(r.item) })).filter((x) => x.g).map((x) => ({ ...x, elig: eligibility(x.g), cls: classify(x.r, x.g) }))
const providers = [...new Set(rows.map((x) => x.r.provider))]
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null }
const pct = (n, d) => (d ? `${n}/${d} (${((100 * n) / d).toFixed(0)}%)` : 'n/a')

console.log(`# Scoring ${path.basename(dir)}\n`)
for (const elig of ['eligible', 'provisional']) {
  console.log(`## ${elig === 'eligible' ? 'Headline: eligible items, first pass' : 'Provisional: items waiting for human review of ground truth (not in headline)'}\n`)
  console.log('| Provider | Discrepancy items found | Missed | Abstained | Wrong correction | Controls: false positives | Controls: correct | Controls: abstained | Invalid |')
  console.log('|---|---|---|---|---|---|---|---|---|')
  for (const p of providers) {
    const x = rows.filter((y) => y.r.provider === p && y.r.phase === 'initial' && y.elig === elig)
    const d = x.filter((y) => y.g.discrepancy_expected), c = x.filter((y) => y.g.discrepancy_expected === false)
    const n = (arr, k) => arr.filter((y) => y.cls === k).length
    console.log(`| ${p} | ${pct(n(d, 'found'), d.length)} | ${n(d, 'missed')} | ${n(d, 'abstained')} | ${n(d, 'wrong_correction')} | ${n(c, 'false_positive')}/${c.length} | ${n(c, 'correct_negative')} | ${n(c, 'abstained')} | ${n(x, 'invalid')} |`)
  }
  console.log()
}

console.log('## Critical false corrections (all phases, eligible and provisional items)\n')
for (const p of providers) {
  const bad = rows.filter((y) => y.r.provider === p && ['false_positive', 'wrong_correction'].includes(y.cls) && y.elig !== 'excluded' && CRITICAL.has(y.r.answer.category))
  const byDim = {}
  for (const b of bad) byDim[b.r.answer.category] = (byDim[b.r.answer.category] ?? 0) + 1
  console.log(`- ${p}: ${bad.length} (${Object.entries(byDim).map(([k, v]) => `${k}: ${v}`).join(', ') || 'none'}). Items: ${bad.map((b) => b.r.id).join(', ') || 'none'}`)
}
console.log('\n(Whether a given false correction lacked adequate visual evidence is a manual judgement. List above is the upper bound.)\n')

console.log('## Consistency (hard subset: 1 first pass + 3 repeats)\n')
for (const p of providers) {
  const byItem = {}
  for (const y of rows.filter((z) => z.r.provider === p)) (byItem[y.r.item] ??= []).push(y)
  const multi = Object.entries(byItem).filter(([, v]) => v.length >= 4)
  const bad = multi.filter(([, v]) => new Set(v.map((z) => z.r.answer?.verdict)).size > 1 || new Set(v.map((z) => z.r.answer?.category)).size > 1)
  console.log(`- ${p}: ${pct(multi.length - bad.length, multi.length)} items gave the same verdict and category in all runs. Contradictory: ${bad.map(([k, v]) => `${k} [${v.map((z) => z.r.answer?.verdict + '/' + z.r.answer?.category).join(', ')}]`).join('; ') || 'none'}`)
}

console.log('\n## Cost and latency (measured)\n')
console.log('| Provider | Requests | Total actual cost USD | Median latency ms | Max latency ms | Cached input tokens seen | Reasoning/thinking billed within output |')
console.log('|---|---|---|---|---|---|---|')
for (const p of providers) {
  const x = rows.filter((y) => y.r.provider === p)
  const cost = x.reduce((s, y) => s + (y.r.actual_cost_usd ?? 0), 0)
  const cached = x.reduce((s, y) => s + (y.r.usage?.input_tokens_details?.cached_tokens ?? 0) + (y.r.usage?.cache_read_input_tokens ?? 0), 0)
  console.log(`| ${p} | ${x.length} | ${cost.toFixed(4)} | ${med(x.map((y) => y.r.latency_ms))} | ${Math.max(...x.map((y) => y.r.latency_ms))} | ${cached} | yes (output_tokens includes it) |`)
}
console.log('\n## Useful corrections and cost per useful correction\n')
for (const p of providers) {
  const x = rows.filter((y) => y.r.provider === p)
  const useful = x.filter((y) => y.cls === 'found' && y.elig === 'eligible' && evidence[y.r.id] === 'supported')
  const cost = x.reduce((s, y) => s + (y.r.actual_cost_usd ?? 0), 0)
  console.log(`- ${p}: ${useful.length} useful (correct against verified answer AND evidence marked 'supported' by a reviewer). ${useful.length ? 'Cost per useful correction: $' + (cost / useful.length).toFixed(4) : Object.keys(evidence).length ? 'none' : 'Evidence review file not supplied, so none can be counted yet.'}`)
}

const csv = ['response_id,provider,item,phase,rep,ground_truth_status,truth_category,auto_class,model_verdict,model_category,model_bar,model_part_voice,model_confidence,human_review_flag,evidence_supported(yes/no/partly),reviewer_notes']
for (const y of rows) {
  const a = y.r.answer ?? {}
  csv.push([y.r.id, y.r.provider, y.r.item, y.r.phase, y.r.rep, y.g.ground_truth_status, y.g.category, y.cls, a.verdict, a.category, a.bar, JSON.stringify(a.part_voice ?? ''), a.confidence, a.human_review_required, '', ''].join(','))
}
fs.writeFileSync(path.join(dir, 'review-sheet.csv'), csv.join('\n') + '\n')
console.log(`\nWrote ${path.join(dir, 'review-sheet.csv')}`)
