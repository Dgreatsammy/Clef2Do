#!/usr/bin/env node
// Experiment runner for the OpenAI vs Anthropic correction comparison.
// Dependency-free (Node >= 22, global fetch). Not part of the app build and not imported by src/.
//
// DEFAULT IS A DRY RUN: it builds the exact requests, prints them (images shown as size + sha256 unless
// --show-base64), prints estimated tokens and cost, and sends NOTHING.
//
// A live run needs all of:
//   --live
//   --confirm-send-images            (you accept that the listed public-domain / project-owned images go to the provider)
//   OPENAI_API_KEY and/or ANTHROPIC_API_KEY in the environment (only for the providers selected)
//   CLEF2DO_APPROVED_BUDGET_USD      (a number >= the worst-case estimate printed by the dry run for the selected run)
// API keys are read from the environment only. They are never printed, logged, or written to results.
//
// Usage:
//   node runner.mjs [--provider openai|anthropic|both] [--tier A|B] [--phase initial|repeats|all]
//                   [--items CD-001,CD-002] [--seed 20261219] [--show-base64] [--live ...]
//   node runner.mjs --selftest
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const args = parseArgs(process.argv.slice(2))
const PRICING = JSON.parse(fs.readFileSync(path.join(HERE, 'pricing.json'), 'utf8'))
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema/output-schema.v1.json'), 'utf8'))
const SYSTEM = fs.readFileSync(path.join(ROOT, 'prompt/v1-system.txt'), 'utf8')
const INTRO = fs.readFileSync(path.join(ROOT, 'prompt/v1-user-intro.txt'), 'utf8').trim()
const PROMPT_VERSION = 'v1'
const ANTHROPIC_VERSION = process.env.ANTHROPIC_VERSION_HEADER || '2026-10-21' // as shown in Anthropic's current docs

function parseArgs(argv) {
  const o = { provider: 'both', tier: 'A', phase: 'all', seed: '20261219' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) throw new Error('unexpected argument ' + a)
    const k = a.slice(2)
    if (['live', 'confirm-send-images', 'show-base64', 'show-all', 'selftest'].includes(k)) o[k] = true
    else o[k] = argv[++i]
  }
  return o
}

// ---------- image helpers ----------
function mediaType(file) {
  return file.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
}
function loadImage(rel) {
  const buf = fs.readFileSync(path.join(ROOT, 'dataset', rel))
  return { rel, media: mediaType(rel), b64: buf.toString('base64'), bytes: buf.length, sha: crypto.createHash('sha256').update(buf).digest('hex') }
}

/** Visual-token estimate for one image of w x h pixels under a provider's published rule. */
export function imageTokens(cfg, w, h) {
  if (cfg.kind === 'patch28') {
    // Anthropic: ceil(w/28)*ceil(h/28); downscaled to the long-edge and token limits; never more than the cap.
    const scale = Math.min(1, cfg.max_long_edge / Math.max(w, h))
    const ww = Math.floor(w * scale), hh = Math.floor(h * scale)
    return Math.min(Math.ceil(ww / cfg.patch) * Math.ceil(hh / cfg.patch), cfg.max_visual_tokens)
  }
  // OpenAI patch32, detail high: fit in max_dim, then shrink to the patch budget, x multiplier, rounded up.
  const s0 = Math.min(1, cfg.max_dim / Math.max(w, h))
  let ww = Math.floor(w * s0), hh = Math.floor(h * s0)
  let patches = Math.ceil(ww / cfg.patch) * Math.ceil(hh / cfg.patch)
  if (patches > cfg.max_patches) {
    const sf = Math.sqrt((cfg.patch ** 2 * cfg.max_patches) / (ww * hh))
    const adj = sf * Math.min(Math.floor((ww * sf) / cfg.patch) / ((ww * sf) / cfg.patch), Math.floor((hh * sf) / cfg.patch) / ((hh * sf) / cfg.patch))
    ww = Math.floor(ww * adj); hh = Math.floor(hh * adj)
    patches = Math.ceil(ww / cfg.patch) * Math.ceil(hh / cfg.patch)
  }
  return Math.ceil(patches * cfg.multiplier)
}
function imageTokenCap(cfg) {
  return cfg.kind === 'patch28' ? cfg.max_visual_tokens : Math.ceil(cfg.max_patches * cfg.multiplier)
}

// ---------- request building ----------
function buildRequest(provider, tierCfg, item, claimText) {
  const page = loadImage(item.page), crop = loadImage(item.crop)
  const label1 = 'Image 1 (page, context):', label2 = 'Image 2 (crop, the bars the app reading covers):'
  const tail = 'App reading (JSON):\n' + claimText
  const max = PRICING.request_settings.max_output_tokens
  const effort = PRICING.request_settings.reasoning_effort
  let url, headers, body
  if (provider === 'openai') {
    url = 'https://api.openai.com/v1/responses'
    headers = { 'content-type': 'application/json', authorization: 'Bearer ' + (process.env.OPENAI_API_KEY || '<OPENAI_API_KEY>') }
    body = {
      model: tierCfg.model,
      instructions: SYSTEM,
      input: [{ role: 'user', content: [
        { type: 'input_text', text: INTRO + '\n\n' + label1 },
        { type: 'input_image', image_url: `data:${page.media};base64,${page.b64}`, detail: 'high' },
        { type: 'input_text', text: label2 },
        { type: 'input_image', image_url: `data:${crop.media};base64,${crop.b64}`, detail: 'high' },
        { type: 'input_text', text: tail },
      ] }],
      text: { format: { type: 'json_schema', name: 'correction_report', strict: true, schema: SCHEMA } },
      reasoning: { effort },
      max_output_tokens: max,
      store: false,
    }
  } else {
    url = 'https://api.anthropic.com/v1/messages'
    headers = { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY || '<ANTHROPIC_API_KEY>', 'anthropic-version': ANTHROPIC_VERSION }
    body = {
      model: tierCfg.model,
      max_tokens: max,
      system: SYSTEM,
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'text', text: INTRO + '\n\n' + label1 },
        { type: 'image', source: { type: 'base64', media_type: page.media, data: page.b64 } },
        { type: 'text', text: label2 },
        { type: 'image', source: { type: 'base64', media_type: crop.media, data: crop.b64 } },
        { type: 'text', text: tail },
      ] }],
    }
  }
  return { url, headers, body, images: [page, crop] }
}

function redact(body, images) {
  // Replace the base64 payloads with a marker so the dry run is readable. --show-base64 prints them in full.
  let s = JSON.stringify(body, null, 1)
  for (const im of images) s = s.split(im.b64).join(`<base64 omitted: ${im.rel}, ${im.bytes} bytes, sha256 ${im.sha}>`)
  return s
}

// ---------- cost ----------
function estimate(provider, tierCfg, item, req) {
  const cfg = tierCfg.image
  const imgExact = req.images.reduce((n, im, i) => { const [w, h] = i === 0 ? item.page_px : item.crop_px; return n + imageTokens(cfg, w, h) }, 0)
  const imgCap = 2 * imageTokenCap(cfg)
  const textChars = SYSTEM.length + JSON.stringify(SCHEMA).length + INTRO.length + 200 + req.claimLen
  const text = Math.ceil(textChars / PRICING.text_token_estimate.chars_per_token)
  const max = PRICING.request_settings.max_output_tokens
  const inRate = tierCfg.input_per_mtok / 1e6, outRate = tierCfg.output_per_mtok / 1e6
  return {
    image_tokens_exact: imgExact, image_tokens_cap: imgCap, text_tokens_est: text,
    input_tokens_expected: imgExact + text, input_tokens_worst: imgCap + text, output_tokens_worst: max,
    cost_expected_usd: (imgExact + text) * inRate + 2000 * outRate, // expected: 2,000 output+reasoning tokens (an assumption, not a measurement)
    cost_worst_usd: (imgCap + text) * inRate + max * outRate,
  }
}
export function actualCost(provider, tierCfg, usage) {
  if (provider === 'openai') {
    const inp = usage.input_tokens ?? 0, cached = usage.input_tokens_details?.cached_tokens ?? 0, out = usage.output_tokens ?? 0
    return (inp - cached) * tierCfg.input_per_mtok / 1e6 + cached * tierCfg.cached_input_per_mtok / 1e6 + out * tierCfg.output_per_mtok / 1e6
  }
  const inp = usage.input_tokens ?? 0, cr = usage.cache_read_input_tokens ?? 0, cw = usage.cache_creation_input_tokens ?? 0, out = usage.output_tokens ?? 0
  return inp * tierCfg.input_per_mtok / 1e6 + cr * tierCfg.cache_read_per_mtok / 1e6 + cw * tierCfg.cache_write_5m_per_mtok / 1e6 + out * tierCfg.output_per_mtok / 1e6
}

// ---------- response parsing and validation ----------
export function extractJson(provider, resp) {
  if (provider === 'openai') {
    const incomplete = resp.status === 'incomplete'
    let text = ''
    for (const o of resp.output ?? []) if (o.type === 'message') for (const c of o.content ?? []) if (c.type === 'output_text') text += c.text
    const refusal = (resp.output ?? []).some((o) => o.type === 'message' && (o.content ?? []).some((c) => c.type === 'refusal'))
    return { text, incomplete, refusal, stop: resp.incomplete_details?.reason ?? resp.status }
  }
  const text = (resp.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('')
  return { text, incomplete: resp.stop_reason === 'max_tokens', refusal: resp.stop_reason === 'refusal', stop: resp.stop_reason }
}
export function validate(value, schema, p = '$') {
  const errs = []
  if (schema.anyOf) {
    const ok = schema.anyOf.some((s) => validate(value, s, p).length === 0)
    return ok ? [] : [`${p}: matches none of anyOf`]
  }
  const t = schema.type
  const tn = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value
  if (t && !(t === tn || (t === 'number' && tn === 'integer'))) return [`${p}: expected ${t}, got ${tn}`]
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${p}: ${JSON.stringify(value)} not in enum`)
  if (t === 'object') {
    for (const r of schema.required ?? []) if (!(r in value)) errs.push(`${p}.${r}: missing`)
    for (const k of Object.keys(value)) {
      if (!schema.properties[k]) { if (schema.additionalProperties === false) errs.push(`${p}.${k}: unexpected`); continue }
      errs.push(...validate(value[k], schema.properties[k], `${p}.${k}`))
    }
  }
  return errs
}

// ---------- plan ----------
function selectItems() {
  const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'dataset/items.json'), 'utf8'))
  const hard = JSON.parse(fs.readFileSync(path.join(ROOT, 'dataset/hard-subset.json'), 'utf8')).ids
  const only = args.items ? new Set(args.items.split(',')) : null
  const sel = items.filter((i) => !only || only.has(i.id))
  return { sel, hard }
}
function seededShuffle(arr, seed) {
  let s = [...String(seed)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
function buildPlan() {
  const { sel, hard } = selectItems()
  const reqs = []
  if (args.phase === 'initial' || args.phase === 'all') for (const it of seededShuffle(sel, args.seed)) reqs.push({ item: it, phase: 'initial', rep: 0 })
  if (args.phase === 'repeats' || args.phase === 'all') for (let r = 1; r <= 3; r++) for (const it of seededShuffle(sel.filter((i) => hard.includes(i.id)), args.seed + 'r' + r)) reqs.push({ item: it, phase: 'repeat', rep: r })
  const providers = args.provider === 'both' ? ['openai', 'anthropic'] : [args.provider]
  const tier = PRICING.tiers[args.tier]
  if (!tier) throw new Error('unknown tier ' + args.tier)
  const out = []
  for (const r of reqs) for (const prov of providers) {
    const claimText = fs.readFileSync(path.join(ROOT, 'dataset/claims', r.item.id + '.json'), 'utf8')
    const req = buildRequest(prov, tier[prov], r.item, claimText)
    req.claimLen = claimText.length
    out.push({ ...r, provider: prov, req, est: estimate(prov, tier[prov], r.item, req), tierCfg: tier[prov] })
  }
  return out
}

function summarise(plan) {
  const by = {}
  for (const p of plan) {
    const b = (by[p.provider] ??= { requests: 0, expected: 0, worst: 0, in_exp: 0, in_worst: 0, out_worst: 0, model: p.tierCfg.model })
    b.requests++; b.expected += p.est.cost_expected_usd; b.worst += p.est.cost_worst_usd
    b.in_exp += p.est.input_tokens_expected; b.in_worst += p.est.input_tokens_worst; b.out_worst += p.est.output_tokens_worst
  }
  return by
}

// ---------- live ----------
function scrub(s) {
  let t = String(s)
  for (const k of [process.env.OPENAI_API_KEY, process.env.ANTHROPIC_API_KEY]) if (k) t = t.split(k).join('<redacted>')
  return t
}
async function send(p) {
  const t0 = performance.now()
  let last
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(p.req.url, { method: 'POST', headers: p.req.headers, body: JSON.stringify(p.req.body) })
      const text = await res.text()
      const ms = Math.round(performance.now() - t0)
      if ((res.status === 429 || res.status >= 500) && attempt < 2) { // not billed: retry with backoff
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
        last = { status: res.status }
        continue
      }
      return { status: res.status, ms, text, requestId: res.headers.get('x-request-id') || res.headers.get('request-id'), attempts: attempt + 1 }
    } catch (e) {
      last = { error: scrub(e.message) }
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
    }
  }
  return { status: 0, ms: Math.round(performance.now() - t0), text: JSON.stringify(last), attempts: 3 }
}

async function main() {
  if (args.selftest) return selftest()
  const plan = buildPlan()
  const sum = summarise(plan)
  const worstTotal = Object.values(sum).reduce((a, b) => a + b.worst, 0)
  const expTotal = Object.values(sum).reduce((a, b) => a + b.expected, 0)
  const live = !!args.live
  console.log(`# Clef2Do AI correction comparison runner. prompt ${PROMPT_VERSION}, tier ${args.tier}, phase ${args.phase}, ${live ? 'LIVE' : 'DRY RUN (nothing is sent)'}`)
  if (!live) {
    const show = plan.slice(0, args['show-all'] ? plan.length : 1)
    for (const p of show) {
      console.log(`\n## ${p.provider} ${p.item.id} ${p.phase}${p.rep || ''}: POST ${p.req.url}`)
      console.log('headers: ' + Object.keys(p.req.headers).map((h) => (/key|authorization/i.test(h) ? `${h}: <from env, never printed>` : `${h}: ${p.req.headers[h]}`)).join('; '))
      console.log(args['show-base64'] ? JSON.stringify(p.req.body, null, 1) : redact(p.req.body, p.req.images))
    }
    console.log(`\n(${plan.length - show.length} further request payloads are built the same way. Use --show-all to print every payload.)`)
    console.log('\n## Per-request estimates (tokens; USD)')
    for (const p of plan) console.log(`${p.provider.padEnd(9)} ${p.item.id} ${p.phase}${p.rep || ''}  img(exact/cap)=${p.est.image_tokens_exact}/${p.est.image_tokens_cap} text~${p.est.text_tokens_est}  expected $${p.est.cost_expected_usd.toFixed(4)}  worst $${p.est.cost_worst_usd.toFixed(4)}`)
  }
  console.log('\n## Totals')
  for (const [k, b] of Object.entries(sum)) console.log(`${k} (${b.model}): ${b.requests} requests, input tokens expected ${b.in_exp} / worst ${b.in_worst}, output cap ${b.out_worst}; expected $${b.expected.toFixed(2)}, WORST CASE $${b.worst.toFixed(2)}`)
  console.log(`ALL: expected $${expTotal.toFixed(2)} (assumes 2,000 output tokens per request; not a measurement), WORST CASE $${worstTotal.toFixed(2)} (every request hits the output cap and the image-token cap)`)
  if (!live) { console.log('\nDry run only. To run for real see the header of this file. No key was read, nothing was sent.'); return }

  // ----- live gates -----
  const budget = Number(process.env.CLEF2DO_APPROVED_BUDGET_USD)
  const provs = [...new Set(plan.map((p) => p.provider))]
  const need = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' }
  const missing = provs.filter((p) => !process.env[need[p]]).map((p) => need[p])
  if (missing.length) { console.error('Refusing to run: missing env var(s): ' + missing.join(', ')); process.exit(2) }
  if (!args['confirm-send-images']) { console.error('Refusing to run: pass --confirm-send-images to confirm the images listed in DATASET-REGISTER.md may be sent to the selected provider(s).'); process.exit(2) }
  if (!(budget >= worstTotal)) { console.error(`Refusing to run: CLEF2DO_APPROVED_BUDGET_USD (${process.env.CLEF2DO_APPROVED_BUDGET_USD ?? 'unset'}) must be a number >= the worst-case estimate $${worstTotal.toFixed(2)}.`); process.exit(2) }
  const runId = new Date().toISOString().replace(/[:.]/g, '-')
  const dir = path.join(ROOT, 'results', runId)
  fs.mkdirSync(dir, { recursive: true })
  const meta = { run_id: runId, prompt_version: PROMPT_VERSION, prompt_sha256: crypto.createHash('sha256').update(SYSTEM + INTRO + JSON.stringify(SCHEMA)).digest('hex'),
    tier: args.tier, models: Object.fromEntries(Object.entries(sum).map(([k, b]) => [k, b.model])), settings: PRICING.request_settings, anthropic_version: ANTHROPIC_VERSION,
    seed: args.seed, pricing_fetched_utc: PRICING.fetched_utc, approved_budget_usd: budget, worst_case_estimate_usd: worstTotal, started_utc: new Date().toISOString() }
  fs.writeFileSync(path.join(dir, 'run-meta.json'), JSON.stringify(meta, null, 1))
  let spent = 0
  for (const p of plan) {
    if (spent + p.est.cost_worst_usd > budget) { console.error('Stopping: the next request could exceed the approved budget.'); break }
    const sent = new Date().toISOString()
    const r = await send(p)
    let parsed = null, usage = null, cost = null, parse = {}
    try { parsed = JSON.parse(r.text) } catch { parsed = null }
    if (parsed && r.status === 200) {
      usage = parsed.usage ?? null
      if (usage) { cost = actualCost(p.provider, p.tierCfg, usage); spent += cost }
      const ex = extractJson(p.provider, parsed)
      let obj = null, errs = ['no JSON in response']
      try { obj = JSON.parse(ex.text); errs = validate(obj, SCHEMA); if (typeof obj.confidence === 'number' && (obj.confidence < 0 || obj.confidence > 1)) errs.push('confidence out of range') } catch { /* keep errs */ }
      parse = { incomplete: ex.incomplete, refusal: ex.refusal, stop: ex.stop, schema_errors: errs, answer: obj }
    }
    const rec = { id: `${p.provider}:${p.item.id}:${p.phase}${p.rep || ''}`, provider: p.provider, model: p.tierCfg.model, item: p.item.id, phase: p.phase, rep: p.rep,
      sent_utc: sent, latency_ms: r.ms, http_status: r.status, request_id: r.requestId, attempts: r.attempts, usage, actual_cost_usd: cost, estimate: p.est, ...parse,
      raw_response_text: scrub(r.text) }
    fs.writeFileSync(path.join(dir, rec.id.replace(/:/g, '__') + '.json'), JSON.stringify(rec, null, 1))
    fs.appendFileSync(path.join(dir, 'usage.jsonl'), JSON.stringify({ id: rec.id, latency_ms: r.ms, usage, actual_cost_usd: cost, http_status: r.status }) + '\n')
    console.log(`${rec.id} status ${r.status} ${r.ms}ms cost ${cost == null ? 'n/a' : '$' + cost.toFixed(4)} running $${spent.toFixed(4)}`)
  }
  console.log(`Done. Spent (from API usage, at pricing.json rates) $${spent.toFixed(4)}. Results: ${dir}`)
}

function selftest() {
  // Arithmetic and parser checks only. The objects below are hand-written shape fixtures, NOT provider output.
  const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1) } }
  const A = PRICING.tiers.A
  assert(imageTokens(A.anthropic.image, 1000, 1000) === 1296, 'anthropic 1000x1000 = 1296 (doc example)')
  assert(imageTokens(A.anthropic.image, 3840, 2160) === 4784, 'anthropic 4K capped at 4784 (doc example)')
  assert(imageTokens(A.openai.image, 1024, 1024) === 1229, 'openai 1024x1024 high = 1229 (doc example)')
  assert(imageTokens({ ...A.openai.image, max_dim: 65535 }, 2048, 2048) === 3000, 'openai 2048x2048 high = 3000 (doc example, 1600x1600 after budget)')
  assert(Math.abs(actualCost('openai', A.openai, { input_tokens: 1000000, input_tokens_details: { cached_tokens: 500000 }, output_tokens: 100000 }) - (0.5 * 2 + 0.5 * 0.1 + 1.0)) < 1e-9, 'openai cost')
  assert(Math.abs(actualCost('anthropic', A.anthropic, { input_tokens: 1000000, output_tokens: 100000 }) - 3.0) < 1e-9, 'anthropic cost')
  const good = { verdict: 'no_discrepancy', category: 'none', part_voice: null, bar: null, event_index: null, location: null, original_interpretation: null, proposed_interpretation: null, correction: null, visual_evidence: 'x', confidence: 0.5, ambiguity_explanation: null, human_review_required: false }
  assert(validate(good, SCHEMA).length === 0, 'valid shape accepted')
  assert(validate({ ...good, verdict: 'maybe' }, SCHEMA).length > 0, 'bad enum rejected')
  assert(validate({ ...good, extra: 1 }, SCHEMA).length > 0, 'extra key rejected')
  assert(extractJson('openai', { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }] }).text === '{}', 'openai extract')
  assert(extractJson('anthropic', { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: '{}' }] }).text === '{}', 'anthropic extract')
  console.log('selftest ok (arithmetic and parsers only; no network, no provider output)')
}

await main()
