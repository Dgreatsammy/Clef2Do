# Correction Memory

Status: foundation implemented in `src/memory/` (provider-independent, tested, **not wired into any screen**). No real AI provider call exists in the code. Builds on the PR #19 investigation (`CANONICAL-SCORE-ARCHITECTURE.md`, `TECHNOLOGY-DECISIONS.md`).

## What is implemented and what is design-only

| Part | State |
|---|---|
| Exact-result cache, keys, invalidation | Implemented (`exactCache.ts`) |
| Injectable analyser interface, consent gate | Implemented (`analysis.ts`); tests use fakes |
| Review lifecycle (accept / reject / edit) | Implemented (`review.ts`) |
| Verified library, rejections store, export/import | Implemented (`library.ts`) |
| Similar-case retrieval | Implemented (`retrieval.ts`) |
| Typed patches with expected previous values, stale rejection | Implemented (`patches.ts`) over a `ScoreFields` view |
| IndexedDB and in-memory storage | Implemented (`backend.ts`) |
| UI (review screen, inspect/remove list, consent dialog) | **Design-only.** Nothing imports `src/memory/` yet, so import, rendering and playback are unchanged. |
| Canonical score layer and producing `ScoreFields` from a real score | **Design-only** (PR #19). `ScoreFields` is the narrow contract that layer will fill. |
| Real providers, API keys, image crops, perceptual hashing | **Not implemented.** The caller supplies the crop bytes and an optional `visualHash`. |

## Three separate mechanisms

1. **Exact-result cache** (`analysisCache`): "have we already paid for exactly this question?" Holds unverified suggestions. A hit proves nothing about correctness.
2. **Verified correction library** (`corrections`, `rejections`, `patchSets`): human-approved examples, and rejected suggestions kept apart.
3. **Similar-case retrieval**: reads the verified library and returns supporting evidence. It never returns a patch.

The cache and the library use different stores, different record types and different entry points. Nothing moves from the cache to the library except through a human review.

## Storage

Local-first, in a **separate IndexedDB database `clef2do-memory` (version 1)** with four stores: `analysisCache` (key), `corrections` (id), `rejections` (id), `patchSets` (scoreId).

Deviation from PR #19, which proposed adding `scorePatches` to `clef2do-scores` as version 2. A separate database was chosen because the existing `openDb` in `src/state/savedScores.ts` requires version 1 and its two stores, and a version bump there can be blocked by another open tab, which would make saved scores unavailable. A separate database cannot affect them. Moving patches into `clef2do-scores` v2 later is a small additive change if wanted; it needs approval because it touches the saved-scores schema.

Without IndexedDB the in-memory backend is used (nothing persists). Cache failures never fail an analysis; library failures reject so the caller can tell the user.

The original score bytes stay in `clef2do-scores` and are never read or written by this module. Corrections are patches over a copy (`applyApprovedPatches` returns a new object).

## Exact cache key and invalidation

`key = SHA-256(canonicalJson({schema, image fingerprint, notation context, provider, model, modelVersion|null, promptVersion, settings + question}))`.

- Image fingerprint is the SHA-256 of the crop bytes; image bytes are not stored in the cache.
- Canonical JSON sorts keys, so property order does not matter.
- Any change to any input yields a different key, so a changed image, context, prompt version, model, model version, provider, settings or question never reuses an entry.
- On `get` the stored inputs are compared with the request again, and the entry must be current-schema, `verified: false` and unexpired (default 30 days).
- Old entries stay until removed: `purgeExpired(now)`, `invalidate(predicate)` (for example, everything for a retired prompt version) and `clear()`.
- A cache hit is returned as `status: 'cache-hit', verified: false`.

## Lifecycle

AI suggestion → human review → accept / reject / edit → verified library.

- Analysers return `Suggestion` objects. They have no route into the library.
- `reviewSuggestion` is the only producer of an approval, and `addApproved` accepts only objects it produced (checked by identity, so forged or cloned objects fail). Edit stores the human's value; the AI proposal is kept alongside it.
- A reject produces a `RejectedReview`, saved with `recordRejection` into the separate `rejections` store. It has no verification status and cannot be passed to `addApproved`.
- Each library entry records: ID, image fingerprint, crop reference (a local key, never a URL), context, issue category, original / proposed / human-approved interpretation, patch, explanation, visual evidence, verification status and method, optional reviewer name or role, creation date, schema and app version, scope (`score-specific` or `reusable-principle`), the suggesting model and whether it was edited.
- Patches apply only if approved, for the same `scoreId`, the element exists, and the current value equals `from`. Otherwise they are returned as `stale`, `wrong-score`, `unknown-element` or `not-approved` and need fresh review. A correction for one hymn cannot change another.
- Applying a patch to the working score and saving corrected MusicXML must remain explicit user actions in the future UI.

## Retrieval

`findSimilar(entries, {category, context, scoreId, visualHash?})`: category must match; score-specific entries are returned only for their own score; ranking = 0.4 category + 0.3 × fraction of supplied context fields that match + 0.3 × visual similarity (Hamming similarity of hex hashes, when both exist). Results are `{example (without patch), similarity, reasons, usage: 'supporting-evidence-only', autoApply: false}`. The caller must add examples to the prompt as hints and still analyse the new image on its own. Similarity never authorises a change.

## Privacy

- Nothing in `src/memory/` uses `fetch`, XHR, beacons, WebSockets, `localStorage` or `sessionStorage` (a test scans for this). No analytics.
- An analyser that sends data off the device (`sendsDataOffDevice: true`) is called only with a `RequestConsent` matching that request's `requestId`, provider and image fingerprint. Consent is not stored and cannot be reused. A cache hit sends nothing and needs no consent.
- API keys belong inside the injected analyser instance, entered at run time. The module has no field for them and stores none.
- The library is never uploaded. Export/import is a user-driven JSON file (`clef2do-correction-memory`); import accepts only entries that say `human-approved` and skips the rest.
- The user can list, remove one, or clear the cache, corrections and rejections (API exists; UI is design-only).
- Practice needs none of this: the app does not import the module.

## Future training note

No model is trained or fine-tuned in this phase. Evidence that would justify training:

1. A sufficiently large verified dataset.
2. Diverse hymn books and engraving styles.
3. Reliable labels and measured reviewer agreement (use `verificationMethod` `human-with-second-reviewer`).
4. A repeatable benchmark.
5. Demonstrated improvement over retrieval plus prompting on that benchmark.
6. A viable training and hosting cost.
7. Licensing and data-rights clearance for every source image.

Provider training APIs may change or disappear, so the library is plain exportable JSON that does not depend on a provider; the `suggestedBy` field records which model made each original suggestion.

## Tests

`src/memory/__tests__/memory.test.ts` covers cache hits and every invalidation input, consent, offline use with no provider, unverified/forged/rejected entries, edit, export/import validation, retrieval without auto-apply, stale and cross-score patches, original bytes unchanged, IndexedDB persistence, survival of existing `clef2do-scores` data, and isolation of the module from the app.
