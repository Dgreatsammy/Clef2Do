// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  MEMORY_DB_NAME,
  analyseWithMemory,
  applyApprovedPatches,
  buildCacheKey,
  canonicalJson,
  createCorrectionLibrary,
  createExactCache,
  createIdbBackend,
  createMemoryBackend,
  fingerprintBytes,
  findSimilar,
  reviewSuggestion,
  type Analyser,
  type AnalysisRequest,
  type ApprovedReview,
  type CacheKeyInputs,
  type CorrectionEntry,
  type MemoryBackend,
  type ScoreFields,
  type StoredPatch,
  type Suggestion,
} from '../index.ts'
import { DB_NAME, BYTES_STORE, META_STORE, listScores, loadScore, saveScore } from '../../state/savedScores.ts'
import { FakeIndexedDb } from '../../state/__tests__/fakeIndexedDb.ts'
import { ATTRS, measureXml, noteXml, singlePart } from '../../import/__tests__/musicXmlBuilders.ts'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

function suggestion(over: Partial<Suggestion> = {}): Suggestion {
  return {
    id: 's1',
    scoreId: 'hymnA',
    category: 'accidental',
    context: { clef: 'treble', keySignature: 'G', timeSignature: '4/4' },
    imageFingerprint: 'f'.repeat(64),
    visualHash: 'ffff0000ffff0000',
    originalReading: 'F natural',
    proposedReading: 'F sharp',
    patch: { id: 'p1', scoreId: 'hymnA', elementId: 'P1/3/1/1/2', field: 'accidental', from: 'natural', to: 'sharp' },
    explanation: 'Key signature has one sharp',
    evidence: 'Sharp sign visible left of the note head',
    author: { kind: 'ai', provider: 'fake', model: 'm1' },
    createdAt: 1,
    ...over,
  }
}

const scoreFields = (): ScoreFields => ({ 'P1/3/1/1/2': { accidental: 'natural', pitch: 'F4' }, 'P1/4/1/1/1': { accidental: 'natural' } })

function approve(s = suggestion()): ApprovedReview {
  const r = reviewSuggestion(s, { kind: 'accept' }, { method: 'human-visual-check', now: 10 })
  if (r.status !== 'approved') throw new Error('expected approval')
  return r
}

function fakeAnalyser(over: Partial<Analyser> = {}): Analyser & { calls: AnalysisRequest[] } {
  const calls: AnalysisRequest[] = []
  return {
    calls,
    identity: { provider: 'fake', model: 'm1', modelVersion: '2025-01', promptVersion: 'p1' },
    sendsDataOffDevice: false,
    analyse: (req) => {
      calls.push(req)
      return Promise.resolve([suggestion({ scoreId: req.scoreId, imageFingerprint: req.imageFingerprint })])
    },
    ...over,
  }
}

async function request(image = 'crop-1', over: Partial<AnalysisRequest> = {}): Promise<AnalysisRequest> {
  const bytes = enc(image)
  return { requestId: 'r1', scoreId: 'hymnA', imageFingerprint: await fingerprintBytes(bytes), image: bytes, context: { clef: 'treble' }, question: 'accidental?', settings: { temperature: 0 }, ...over }
}

describe('exact-result cache', () => {
  let backend: MemoryBackend
  beforeEach(() => {
    backend = createMemoryBackend()
  })

  it('identical inputs produce a cache hit and only one provider call', async () => {
    const cache = createExactCache(backend)
    const analyser = fakeAnalyser()
    const first = await analyseWithMemory({ request: await request(), analyser, cache })
    const second = await analyseWithMemory({ request: await request(), analyser, cache })
    expect(first.status).toBe('analysed')
    expect(second.status).toBe('cache-hit')
    expect(analyser.calls).toHaveLength(1)
  })

  it('a cache hit is still unverified', async () => {
    const cache = createExactCache(backend)
    const analyser = fakeAnalyser()
    await analyseWithMemory({ request: await request(), analyser, cache })
    const hit = await analyseWithMemory({ request: await request(), analyser, cache })
    expect(hit.status === 'cache-hit' && hit.verified).toBe(false)
  })

  it('a changed image does not hit', async () => {
    const cache = createExactCache(backend)
    const analyser = fakeAnalyser()
    await analyseWithMemory({ request: await request('crop-1'), analyser, cache })
    const other = await analyseWithMemory({ request: await request('crop-2'), analyser, cache })
    expect(other.status).toBe('analysed')
    expect(analyser.calls).toHaveLength(2)
  })

  const variants: Array<[string, (a: Analyser) => Analyser, Partial<AnalysisRequest>]> = [
    ['prompt version', (a) => ({ ...a, identity: { ...a.identity, promptVersion: 'p2' } }), {}],
    ['model', (a) => ({ ...a, identity: { ...a.identity, model: 'm2' } }), {}],
    ['model version', (a) => ({ ...a, identity: { ...a.identity, modelVersion: '2025-06' } }), {}],
    ['provider', (a) => ({ ...a, identity: { ...a.identity, provider: 'other' } }), {}],
    ['settings', (a) => a, { settings: { temperature: 1 } }],
    ['context', (a) => a, { context: { clef: 'bass' } }],
    ['question', (a) => a, { question: 'rest?' }],
  ]
  it.each(variants)('a changed %s invalidates the entry', async (_name, change, over) => {
    const cache = createExactCache(backend)
    const analyser = fakeAnalyser()
    await analyseWithMemory({ request: await request(), analyser, cache })
    const changed = change(analyser)
    const out = await analyseWithMemory({ request: await request('crop-1', over), analyser: changed, cache })
    expect(out.status).toBe('analysed')
  })

  it('key is independent of property order', async () => {
    const a: CacheKeyInputs = { imageFingerprint: 'x', context: { clef: 'treble', keySignature: 'G' }, provider: 'p', model: 'm', modelVersion: null, promptVersion: '1', settings: { a: 1, b: 2 } }
    const b: CacheKeyInputs = { ...a, context: { keySignature: 'G', clef: 'treble' }, settings: { b: 2, a: 1 } }
    expect(await buildCacheKey(a)).toBe(await buildCacheKey(b))
    expect(canonicalJson({ b: 1, a: undefined })).toBe('{"b":1}')
  })

  it('expired entries are not reused and can be purged', async () => {
    const cache = createExactCache(backend)
    const analyser = fakeAnalyser()
    await analyseWithMemory({ request: await request(), analyser, cache, now: 1000 })
    const later = await analyseWithMemory({ request: await request(), analyser, cache, now: 1000 + 31 * 24 * 3600 * 1000 })
    expect(later.status).toBe('analysed')
    expect(await cache.purgeExpired(Date.now() + 10 * 365 * 24 * 3600 * 1000)).toBe(1)
    expect(await cache.list()).toHaveLength(0)
  })

  it('superseded prompt versions can be removed explicitly', async () => {
    const cache = createExactCache(backend)
    await analyseWithMemory({ request: await request(), analyser: fakeAnalyser(), cache })
    const removed = await cache.invalidate((e) => e.inputs.promptVersion !== 'p9')
    expect(removed).toBe(1)
  })

  it('does not store image bytes or keys, and a broken cache does not lose the result', async () => {
    const cache = createExactCache(backend)
    await analyseWithMemory({ request: await request(), analyser: fakeAnalyser(), cache })
    const text = JSON.stringify(await cache.list())
    expect(text).not.toContain('crop-1')
    expect(text.toLowerCase()).not.toContain('apikey')
    const broken: MemoryBackend = { ...backend, get: () => Promise.reject(new Error('x')), put: () => Promise.reject(new Error('x')) }
    const out = await analyseWithMemory({ request: await request(), analyser: fakeAnalyser(), cache: createExactCache(broken) })
    expect(out.status).toBe('analysed')
  })
})

describe('consent and offline use', () => {
  it('sends nothing off-device without matching per-request consent', async () => {
    const analyser = fakeAnalyser({ sendsDataOffDevice: true })
    const req = await request()
    const cache = createExactCache(createMemoryBackend())
    expect((await analyseWithMemory({ request: req, analyser, cache })).status).toBe('consent-required')
    const wrong = [
      { requestId: 'other', provider: 'fake', imageFingerprint: req.imageFingerprint },
      { requestId: 'r1', provider: 'other', imageFingerprint: req.imageFingerprint },
      { requestId: 'r1', provider: 'fake', imageFingerprint: 'deadbeef' },
    ]
    for (const consent of wrong) expect((await analyseWithMemory({ request: req, analyser, cache, consent })).status).toBe('consent-required')
    expect(analyser.calls).toHaveLength(0)
    const ok = await analyseWithMemory({ request: req, analyser, cache, consent: { requestId: 'r1', provider: 'fake', imageFingerprint: req.imageFingerprint } })
    expect(ok.status).toBe('analysed')
    expect(analyser.calls).toHaveLength(1)
  })

  it('a cache hit needs no consent because nothing is sent', async () => {
    const analyser = fakeAnalyser({ sendsDataOffDevice: true })
    const req = await request()
    const cache = createExactCache(createMemoryBackend())
    await analyseWithMemory({ request: req, analyser, cache, consent: { requestId: 'r1', provider: 'fake', imageFingerprint: req.imageFingerprint } })
    expect((await analyseWithMemory({ request: req, analyser, cache })).status).toBe('cache-hit')
    expect(analyser.calls).toHaveLength(1)
  })

  it('works with no provider at all: library, review, retrieval and patches', async () => {
    expect((await analyseWithMemory({ request: await request(), analyser: null, cache: null })).status).toBe('no-analyser')
    const lib = createCorrectionLibrary(createMemoryBackend(), 'test')
    await lib.addApproved(approve(), 'reusable-principle')
    expect(findSimilar(await lib.list(), { category: 'accidental', context: {}, scoreId: 'x' })).toHaveLength(1)
  })

  it('analyser errors are reported, not thrown', async () => {
    const analyser = fakeAnalyser({ analyse: () => Promise.reject(new Error('offline')) })
    expect(await analyseWithMemory({ request: await request(), analyser, cache: null })).toEqual({ status: 'error', message: 'offline' })
  })
})

describe('verified library and lifecycle', () => {
  it('approved review enters the library with all required fields', async () => {
    const lib = createCorrectionLibrary(createMemoryBackend(), '1.2.3')
    const entry = await lib.addApproved(
      reviewSuggestion(suggestion({ cropRef: 'crop:1' }), { kind: 'accept' }, { method: 'human-against-printed-score', reviewer: { role: 'choir director' }, now: 5 }) as ApprovedReview,
      'score-specific',
      7,
    )
    expect(entry).toMatchObject({
      verificationStatus: 'human-approved',
      verificationMethod: 'human-against-printed-score',
      reviewer: { role: 'choir director' },
      scope: 'score-specific',
      appVersion: '1.2.3',
      originalInterpretation: 'F natural',
      proposedInterpretation: 'F sharp',
      humanApprovedInterpretation: 'F sharp',
      cropRef: 'crop:1',
      visualEvidence: 'Sharp sign visible left of the note head',
      createdAt: 7,
    })
    expect(entry.id).toMatch(/^cor-/)
  })

  it('an unverified suggestion cannot enter the library', async () => {
    const lib = createCorrectionLibrary(createMemoryBackend(), 't')
    const s = suggestion()
    // Forged and cloned approvals are refused: only reviewSuggestion output counts.
    const forged = { status: 'approved', suggestion: s, approvedPatch: s.patch, approvedReading: 'x', edited: false, method: 'human-visual-check', reviewedAt: 1 } as ApprovedReview
    await expect(lib.addApproved(forged, 'score-specific')).rejects.toThrow()
    await expect(lib.addApproved(structuredClone(approve()), 'score-specific')).rejects.toThrow()
    await expect(lib.addApproved(s as unknown as ApprovedReview, 'score-specific')).rejects.toThrow()
    expect(await lib.list()).toHaveLength(0)
  })

  it('a rejected suggestion cannot be treated as approved and is stored apart', async () => {
    const lib = createCorrectionLibrary(createMemoryBackend(), 't')
    const rejected = reviewSuggestion(suggestion(), { kind: 'reject', reason: 'natural sign is visible' }, { method: 'human-visual-check' })
    expect(rejected.status).toBe('rejected')
    await expect(lib.addApproved(rejected as unknown as ApprovedReview, 'score-specific')).rejects.toThrow()
    if (rejected.status === 'rejected') await lib.recordRejection(rejected)
    expect(await lib.list()).toHaveLength(0)
    const rej = await lib.listRejections()
    expect(rej).toHaveLength(1)
    expect('verificationStatus' in rej[0]).toBe(false)
    expect(findSimilar(await lib.list(), { category: 'accidental', context: {}, scoreId: 'hymnA' })).toHaveLength(0)
    expect((await lib.getPatchSet('hymnA')).patches).toHaveLength(0)
  })

  it('edit stores the human value, not the AI proposal', async () => {
    const lib = createCorrectionLibrary(createMemoryBackend(), 't')
    const r = reviewSuggestion(suggestion(), { kind: 'edit', approvedValue: 'flat', approvedReading: 'F flat' }, { method: 'human-visual-check' })
    if (r.status !== 'approved') throw new Error()
    const e = await lib.addApproved(r, 'score-specific')
    expect(e.humanApprovedInterpretation).toBe('F flat')
    expect(e.patch.to).toBe('flat')
    expect(e.proposedInterpretation).toBe('F sharp')
    expect(e.edited).toBe(true)
    expect(() => reviewSuggestion(suggestion(), { kind: 'edit', approvedValue: 'x', approvedReading: ' ' }, { method: 'human-visual-check' })).toThrow()
  })

  it('lists, removes, clears and exports/imports locally; import rejects unverified records', async () => {
    const a = createCorrectionLibrary(createMemoryBackend(), 't')
    await a.addApproved(approve(), 'reusable-principle')
    const data = await a.exportAll()
    const b = createCorrectionLibrary(createMemoryBackend(), 't')
    const forgedEntry = { ...data.corrections[0], id: 'cor-bad', verificationStatus: 'proposed' }
    const res = await b.importAll(JSON.parse(JSON.stringify({ ...data, corrections: [...data.corrections, forgedEntry] })))
    expect(res).toEqual({ imported: 1, skipped: 1 })
    expect(await b.list()).toHaveLength(1)
    expect((await b.importAll({ nonsense: true })).skipped).toBe(1)
    await b.remove(data.corrections[0].id)
    expect(await b.list()).toHaveLength(0)
    expect((await b.getPatchSet('hymnA')).patches).toHaveLength(0)
    await a.clear()
    expect(await a.list()).toHaveLength(0)
  })
})

describe('similar-case retrieval', () => {
  const entry = async (over: Partial<Suggestion>, scope: 'score-specific' | 'reusable-principle'): Promise<CorrectionEntry> => {
    const lib = createCorrectionLibrary(createMemoryBackend(), 't')
    return lib.addApproved(approve(suggestion(over)), scope)
  }

  it('returns examples as evidence only, with no patch and no auto-apply', async () => {
    const e = await entry({}, 'reusable-principle')
    const [hit] = findSimilar([e], { category: 'accidental', context: { clef: 'treble', keySignature: 'G' }, scoreId: 'hymnB', visualHash: 'ffff0000ffff0000' })
    expect(hit.autoApply).toBe(false)
    expect(hit.usage).toBe('supporting-evidence-only')
    expect('patch' in hit.example).toBe(false)
    expect(hit.similarity).toBeGreaterThan(0.9)
  })

  it('does not modify another hymn or the working score', async () => {
    const e = await entry({}, 'reusable-principle')
    const hymnB: ScoreFields = scoreFields()
    const before = JSON.stringify(hymnB)
    findSimilar([e], { category: 'accidental', context: {}, scoreId: 'hymnB' })
    expect(JSON.stringify(hymnB)).toBe(before)
    const r = applyApprovedPatches(hymnB, 'hymnB', [{ patch: e.patch, status: 'approved', approvedAt: 1, correctionId: e.id }])
    expect(r.applied).toHaveLength(0)
    expect(r.rejected[0].reason).toBe('wrong-score')
  })

  it('filters by category and keeps score-specific examples to their own score', async () => {
    const reusable = await entry({}, 'reusable-principle')
    const specific = await entry({ id: 's2' }, 'score-specific')
    expect(findSimilar([reusable], { category: 'rest', context: {}, scoreId: 'hymnA' })).toHaveLength(0)
    expect(findSimilar([specific], { category: 'accidental', context: {}, scoreId: 'hymnB' })).toHaveLength(0)
    expect(findSimilar([specific], { category: 'accidental', context: {}, scoreId: 'hymnA' })).toHaveLength(1)
  })

  it('ranks closer context and visual matches first', async () => {
    const close = await entry({ id: 'a' }, 'reusable-principle')
    const far = await entry({ id: 'b', context: { clef: 'bass' }, visualHash: '00000000ffff0000' }, 'reusable-principle')
    const res = findSimilar([far, close], { category: 'accidental', context: { clef: 'treble' }, scoreId: 'z', visualHash: 'ffff0000ffff0000' })
    expect(res[0].example.id).toBe(close.id)
  })
})

describe('stale patches and immutable originals', () => {
  const stored = (p: Suggestion['patch'], status: 'approved' = 'approved'): StoredPatch => ({ patch: p, status, approvedAt: 1, correctionId: 'c' })

  it('applies a matching approved patch to a copy and leaves the original untouched', () => {
    const original = scoreFields()
    const snapshot = JSON.stringify(original)
    const r = applyApprovedPatches(original, 'hymnA', [stored(suggestion().patch)])
    expect(r.applied).toHaveLength(1)
    expect(r.working['P1/3/1/1/2'].accidental).toBe('sharp')
    expect(JSON.stringify(original)).toBe(snapshot)
  })

  it('rejects a stale patch and requires fresh review', () => {
    const changed: ScoreFields = { ...scoreFields(), 'P1/3/1/1/2': { accidental: 'flat', pitch: 'F4' } }
    const r = applyApprovedPatches(changed, 'hymnA', [stored(suggestion().patch)])
    expect(r.applied).toHaveLength(0)
    expect(r.rejected[0]).toMatchObject({ reason: 'stale', actual: 'flat' })
    expect(r.working['P1/3/1/1/2'].accidental).toBe('flat')
  })

  it('rejects unknown elements, unapproved patches, and applies later patches independently', () => {
    const p2 = { ...suggestion().patch, id: 'p2', elementId: 'P1/4/1/1/1', to: 'flat' }
    const missing = { ...suggestion().patch, id: 'p3', elementId: 'nope' }
    const unapproved = { ...stored(suggestion().patch), status: 'proposed' } as unknown as StoredPatch
    const r = applyApprovedPatches(scoreFields(), 'hymnA', [unapproved, stored(missing), stored(p2)])
    expect(r.rejected.map((x) => x.reason)).toEqual(['not-approved', 'unknown-element'])
    expect(r.working['P1/4/1/1/1'].accidental).toBe('flat')
  })

  it('original file bytes are unchanged by the whole lifecycle', async () => {
    const bytes = enc(singlePart(measureXml('1', ATTRS + noteXml())))
    const before = await fingerprintBytes(bytes)
    const lib = createCorrectionLibrary(createMemoryBackend(), 't')
    await analyseWithMemory({ request: await request(), analyser: fakeAnalyser(), cache: createExactCache(createMemoryBackend()) })
    await lib.addApproved(approve(), 'score-specific')
    applyApprovedPatches(scoreFields(), 'hymnA', (await lib.getPatchSet('hymnA')).patches)
    expect(await fingerprintBytes(bytes)).toBe(before)
  })
})

describe('IndexedDB backend and existing data', () => {
  it('persists in its own database and leaves saved scores and their database version untouched', async () => {
    const idb = new FakeIndexedDb()
    const factory = idb.asFactory()
    const xml = singlePart(measureXml('1', ATTRS + noteXml()))
    const file = new File([xml], 'a.musicxml', { type: 'application/xml' })
    expect((await saveScore(file, factory)).status).toBe('saved')
    const before = await listScores(factory)
    if (before.status !== 'ok') throw new Error('list')
    const rawBefore = JSON.stringify([...idb.records(DB_NAME, META_STORE)])
    const bytesBefore = idb.records(DB_NAME, BYTES_STORE).size

    const lib = createCorrectionLibrary(createIdbBackend(factory), 't')
    const cache = createExactCache(createIdbBackend(factory))
    await lib.addApproved(approve(), 'score-specific')
    await analyseWithMemory({ request: await request(), analyser: fakeAnalyser(), cache })

    expect(idb.upgrades.map((u) => u.join('>'))).toEqual(['0>1', '0>1'])
    expect(idb.records(MEMORY_DB_NAME, 'corrections').size).toBe(1)
    expect(idb.records(MEMORY_DB_NAME, 'analysisCache').size).toBe(1)
    expect(JSON.stringify([...idb.records(DB_NAME, META_STORE)])).toBe(rawBefore)
    expect(idb.records(DB_NAME, BYTES_STORE).size).toBe(bytesBefore)
    const after = await listScores(factory)
    expect(after).toEqual(before)
    const loaded = await loadScore(before.entries[0].id, factory)
    expect(loaded.status).toBe('ok')
    // The library survives reopening.
    expect(await createCorrectionLibrary(createIdbBackend(factory), 't').list()).toHaveLength(1)
  })

  it('a pre-existing version 1 scores database keeps its data when Correction Memory is first used', async () => {
    const idb = new FakeIndexedDb()
    idb.seedVersion(DB_NAME, 1, {
      [META_STORE]: { keyPath: 'id', records: { abc: { id: 'abc', name: 'old.xml', extension: 'xml', type: '', size: 3, addedAt: 1, lastOpenedAt: 1, sha256: 'abc' } } },
      [BYTES_STORE]: { keyPath: null, records: { abc: new ArrayBuffer(3) } },
    })
    await createCorrectionLibrary(createIdbBackend(idb.asFactory()), 't').addApproved(approve(), 'score-specific')
    expect(idb.records(DB_NAME, META_STORE).has('abc')).toBe(true)
    expect(idb.records(DB_NAME, BYTES_STORE).has('abc')).toBe(true)
    expect(idb.upgrades.some((u) => u[0] === 1)).toBe(false)
  })
})

describe('isolation from the app', () => {
  it('no source file outside src/memory imports Correction Memory, and it has no network or key storage code', () => {
    const root = resolve(__dirname, '../..')
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n)
        return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') || p.endsWith('.tsx') ? [p] : []
      })
    const files = walk(root)
    for (const f of files.filter((f) => !f.includes(`${join('src', 'memory')}`) && !f.startsWith(join(root, 'memory')))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/from ['"][./]*\/memory\//)
    }
    for (const f of files.filter((f) => f.startsWith(join(root, 'memory')) && !f.includes('__tests__'))) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage/)
    }
  })
})
