# Implementation Plan: score-model-import

## Overview

This plan implements the five-stage client-side MusicXML import pipeline and the typed Score domain model for Solfa Studio. The pipeline converts `.mxl`, `.musicxml`, and `.xml` files (or bundled sample scores) into a framework-independent `Score` object ready for downstream sol-fa conversion, beat-grid display, and audio playback.

Tasks are ordered to respect hard dependencies: environment setup and type definitions come first; each module depends only on modules established in earlier tasks; tests are written after the modules they cover; and the end-to-end acceptance test runs last once all modules and sample scores are present.

Two modules are explicitly blocked on unresolved decisions and are **not included** in this plan:
- `src/music/solfa/minorKey.ts` (blocked on U-003)
- `src/music/solfa/chromatic.ts` (blocked on U-002)

Scope rules that apply to every task:
- Only `src/import/` modules may use browser-native APIs (`DOMParser`, `DecompressionStream`, `File`). `src/music/` is free of React and DOM.
- `tsconfig.app.json` sets `verbatimModuleSyntax` (use `import type` for types), `erasableSyntaxOnly` (no TypeScript `enum`, no constructor parameter properties), `noUnusedParameters`, and `allowImportingTsExtensions`. `"strict": true` is added by task 1.1.
- `durationTicks` (the MusicXML `<duration>` integer, > 0) is the authoritative timing of every event; `durationType` and `dotCount` are written-notation attributes only (Req 7.14, 8.13).
- Every parsed part holds exactly one musical voice; a MusicXML `<part>` with two to four voices on one staff is separated into one part per voice (D-042, D-044). Chords, a fifth voice, `<backup>` and `<forward>` in a one-voice part, overlapping events in a voice and hidden notes on a shared staff are rejected, never flattened or merged (Req 6.10, 8.12, 14.6).

---

## Tasks

- [ ] 1. Environment setup and decision resolutions
  - [x] 1.1 Install the confirmed test tooling (D-031, formerly U-016), enable strict mode, update decisions.md
    - Decision D-031 (Accepted) fixes the tooling: Vitest `5.1.0` and `happy-dom` `21.0.4`, both pinned exactly (no `^` or `~`). Evidence recorded 2026-11-12 from npm registry metadata: `vitest@5.1.0` has `peerDependencies.vite = "^6.4.0 || ^7.0.0 || ^8.0.0"` and `engines.node = "^22.12.0 || ^24.0.0 || >=26.0.0"`; `happy-dom@21.0.4` has `engines.node >= 20.0.0`; `happy-dom` is an optional peer of Vitest. Completed on 2026-11-12 (installation record on D-031). The steps below are kept as the record of what was done, in order
    - (a) PRECONDITION CHECK, before any install: read the installed Vite version from `node_modules/vite/package.json` and run `node --version`; re-fetch the registry metadata for `vitest@5.1.0` (for example `pnpm view vitest@5.1.0 peerDependencies engines --json`, or the registry URL) and confirm `peerDependencies.vite` includes the installed Vite 8.x and `engines.node` includes the installed Node; also confirm `happy-dom@21.0.4` `engines.node` includes the installed Node
    - (b) STOP CONDITION: if any check in (a) fails, or either exact version cannot be installed, stop and report the blocker to the user. Do not substitute another version without the user's approval
    - (c) Install with `pnpm add -D --save-exact vitest@5.1.0 happy-dom@21.0.4`
    - (d) Verify `package.json` holds exactly `"vitest": "5.1.0"` and `"happy-dom": "21.0.4"` with no `^` or `~`, and that pnpm reported no unmet peer-dependency warning for `vite`
    - (e) Configure Vitest with `defineConfig` from `vitest/config`: default `environment: 'node'`, include `src/**/*.test.ts`. Tests of modules that use `DOMParser` or other browser APIs (`validateXml`, the `container.xml` step of `decompressMxl`, and pipeline tests that reach those stages) select a DOM environment per file with a `// @vitest-environment happy-dom` header comment. Tests import Vitest APIs explicitly (`import { describe, it, expect } from 'vitest'`); no globals are configured and `tsconfig.app.json` keeps `types: ["vite/client"]`. Add the scripts `"test": "vitest --run"` and `"test:watch": "vitest"` to `package.json`
    - (f) Inspect `tsconfig.app.json` (`"strict": true` was absent before this task) and add `"strict": true`; the build must pass. Update D-003 in `.kiro/steering/decisions.md` from Proposed to Accepted, recording the date and the `tsconfig.app.json` evidence
    - (g) Add an "Installation record" to D-031 in `.kiro/steering/decisions.md`: installed versions of `vitest` and `happy-dom`, installed Vite and Node versions, and the peer-warning outcome from (d)
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x] 1.2 Resolve U-013 (recorded as D-032): document MusicXML parsing strategy in decisions.md
    - Evaluate Option A (third-party library) and Option B (custom targeted parser) against the bundle-size constraint (D-013), the single-voice rejection rules (Req 6.10, 6.12), and implementation effort
    - Write an Accepted entry for U-013 in `.kiro/steering/decisions.md` including: chosen approach, rationale, any dependency with pinned version and licence (if library), confirmation that any library is imported only inside `parseMusicXml.ts`, and a statement on bundle-size impact
    - If a library is chosen: install it as a devDependency at the pinned version
    - If a custom parser is chosen: enumerate the handled MusicXML elements (Req 5.3), including the elements that are rejected (`<chord/>`, extra `<voice>` values, `<backup>`, `<forward>`)
    - This task was a gate for 7.1 and was not resolved by any other task. **Completed 2026-11-13:** decision D-032 (Accepted; formerly U-013) records Option B, a custom targeted TypeScript parser on the native `DOMParser` with direct-child iteration, no third-party parser dependency (so nothing is installed), the handled and rejected element lists, the lazy-loading statement and the bundle-size statement. Completing this task does NOT unblock task 7.1, which remains blocked by the unresolved specification issues in U-019 (see task 7.1 and Notes)
    - _Requirements: 5.1, 5.2, 5.3_

  - [x] 1.3 Resolve PBT library decision: install fast-check and update decisions.md
    - Install `fast-check` with an exact pin: `pnpm add -D --save-exact fast-check@<exact-version>`, version chosen and verified at install time
    - Verify `package.json` contains no `^` or `~` for fast-check, and record the exact version in `decisions.md`
    - Verify it integrates with Vitest
    - Configure a reproducible failure seed in the test setup so failing generated inputs can be replayed
    - Add an Accepted entry to `.kiro/steering/decisions.md` recording the library name, version, rationale, and seed configuration
    - _Requirements: 18.7_

- [ ] 2. Core type definitions
  - [x] 2.1 Create `src/import/errors.ts` — ImportError class and all error codes
    - Define and export `ImportErrorCode` as the union: `FILE_UNSUPPORTED_EXTENSION`, `FILE_EMPTY`, `FILE_TOO_LARGE`, `MXL_INVALID_ZIP`, `MXL_MISSING_CONTAINER`, `MXL_NO_ROOTFILE`, `MXL_ROOTFILE_NOT_FOUND`, `XML_MALFORMED`, `XML_NOT_MUSICXML`, `XML_TIMEWISE_UNSUPPORTED`, `DURATION_UNKNOWN_TYPE`, `DURATION_INVALID_DOT_COUNT`, `TIME_SIG_INVALID`, `SAMPLE_NOT_FOUND`, `SCORE_BUILD_ERROR`, `MEASURE_DURATION_MISMATCH`, `PARSER_NOT_IMPLEMENTED`, `PARSER_LOAD_FAILED`, `UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE`, `UNSUPPORTED_NOTE_DURATION` (D-030: grace notes and notes or rests lacking a positive-integer `<duration>`), `UNSUPPORTED_NOTATION` (D-033: nontraditional keys, unpitched notes, multiple staves, mid-measure time or divisions changes, invalid lyric numbers), `INTERNAL_ERROR` (23 codes in total)
    - Define and export `class ImportError extends Error` with an explicit field declaration `readonly code: ImportErrorCode;` assigned in the constructor body (no parameter properties, because of `erasableSyntaxOnly`); the constructor `(code, message)` sets `this.name = 'ImportError'`
    - Define and export `class InvalidTimeSignatureError extends ImportError` whose code is always `TIME_SIG_INVALID`
    - These are the only named error classes. Do not create `MeasureDurationMismatchError` or `ScoreBuildError`; those conditions are `ImportError` instances with code `MEASURE_DURATION_MISMATCH` and `SCORE_BUILD_ERROR`
    - Verify: every error message is a human-readable English sentence of at most 200 characters
    - _Requirements: 14.1, 14.4, 14.7_
    - (14.4 lists 22 codes; D-033 adds `UNSUPPORTED_NOTATION` as the 23rd)

  - [x] 2.2 Create `src/import/types.ts` — RawScore and all raw MusicXML types
    - Define and export: `RawLyric`, `RawPitch`, `RawNote` (kind: 'note'), `RawRest` (kind: 'rest'), `RawEvent = RawNote | RawRest`, `RawKey`, `RawTime`, `RawMeasure`, `RawPart`, `RawScore`
    - All fields are plain JSON-serialisable values: no class instances, no `undefined` fields, no circular references (Req 6.9)
    - `RawNote` includes: `pitch`, `duration`, `durationType: string | null`, `dotCount`, `tieStart`, `tieStop`, `isChord: boolean`, `voice: string`, `lyrics: RawLyric[]`
    - `RawNote.voice` and `RawRest.voice` are strings normalised to `"1"` when `<voice>` is absent
    - `duration` is the MusicXML `<duration>` integer; it is the authoritative timing and is carried unchanged to `durationTicks` in the domain model
    - `RawTime.beats` and `RawTime.beatType` are `number | null` (null when the child element is missing or non-numeric; never `undefined`)
    - `RawMeasure` includes: `number`, `implicit: boolean` (true when `<measure implicit="yes">`), `divisions: number | null`, `keys: RawKey[]`, `times: RawTime[]`, `events: RawEvent[]`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 6.11_

  - [x] 2.3 Create `src/music/types.ts` — Score domain model types
    - Define and export `SatbVoice` as a string-literal union `'Soprano' | 'Alto' | 'Tenor' | 'Bass'` plus a same-named `as const` object (`export const SatbVoice = { Soprano: 'Soprano', Alto: 'Alto', Tenor: 'Tenor', Bass: 'Bass' } as const;`) so `SatbVoice.Soprano` works. Do not use a TypeScript `enum` (`erasableSyntaxOnly`)
    - Define and export: `Pitch`, `KeySignature`, `TimeSignature`, `LyricSyllable`, `NoteEvent` (kind: 'note'), `RestEvent` (kind: 'rest'), `BeatCell`, `Measure`, `MeasureWarning`, `Part`, `Score`
    - No imports from React, DOM, or any browser API (Req 7.2)
    - `NoteEvent.durationType` and `RestEvent.durationType` are the union `'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd'`; `dotCount` is `0 | 1 | 2`; `tieStart`/`tieStop` are `boolean`; `lyrics` is `LyricSyllable[]` (Req 7.5, 7.6)
    - Comment on both event types: `durationTicks` is the MusicXML `<duration>` integer and the authoritative timing for every event (including rests and tuplets); `durationType`/`dotCount` are written-notation attributes only and never drive timing (Req 7.14)
    - `BeatCell` includes: `beatIndex`, `events: (NoteEvent | RestEvent)[]`, `isContinuation`, `originBeatIndex: number | null`, `isTieContinuation`, `isRest` (Req 7.13). Comment: an event is stored once, in the cell where it starts; `events` is empty only for continuation cells and for unoccupied trailing cells of an implicit measure
    - `Measure` includes: `number`, `activeKey: KeySignature`, `timeSignature: TimeSignature` (Req 7.4), `divisionsPerQuarter: number` (positive integer; the divisions value in force for that part at that measure, never shared between parts), `isImplicit: boolean`, `beatCells: BeatCell[]`
    - `Score` contains `title: string | null` and `parts: Part[]` only. There is NO score-wide `divisions` field (Req 7.12)
    - `Part.voice` is `SatbVoice | null` (Req 7.3)
    - All types are plain interfaces or type aliases (Req 7.11)
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14_

  - [x] 2.4 Create `src/utils/mathUtils.ts` — integer helpers used by rhythm logic
    - Export a pure function `gcd(a: number, b: number): number` using the Euclidean algorithm (non-negative integers)
    - Export `lcm(a: number, b: number): number`
    - Export `clamp(value: number, min: number, max: number): number`
    - No DOM, no React, no side effects
    - _Requirements: 9.3, 9.4, 9.10, 10.10_

- [ ] 3. Import pipeline — stages 1–3
  - [x] 3.1 Create `src/import/readFile.ts` — Stage 1: file reading and validation
    - Export `SupportedExtension = 'mxl' | 'musicxml' | 'xml'`
    - Export `FileContent` discriminated union: `{ kind: 'binary'; data: ArrayBuffer; extension: 'mxl' }` | `{ kind: 'text'; data: string; extension: 'musicxml' | 'xml' }`
    - Export `MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024`
    - Export `async function readFile(file: File): Promise<FileContent>`
    - Validate in order: (1) lowercase extension not in the supported set → throw `ImportError('FILE_UNSUPPORTED_EXTENSION', ...)`; (2) `file.size === 0` → `FILE_EMPTY`; (3) `file.size > MAX_FILE_SIZE_BYTES` → `FILE_TOO_LARGE`
    - `.mxl`: `file.arrayBuffer()`; `.musicxml` / `.xml`: `file.text()`
    - No file content is sent to a remote server
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7_

  - [x] 3.2 Create `src/import/decompressMxl.ts` — Stage 2: MXL decompression
    - Export `async function decompressMxl(data: ArrayBuffer): Promise<string>`
    - Parse the ZIP central directory from the ArrayBuffer directly (no third-party ZIP library); use `DecompressionStream('deflate-raw')` for method 8 entries and read method 0 entries directly
    - Parse `META-INF/container.xml` using `DOMParser`; use the first `<rootfile full-path="...">` in document order (Req 3.7)
    - Throw `ImportError` with `MXL_INVALID_ZIP`, `MXL_MISSING_CONTAINER`, `MXL_NO_ROOTFILE`, `MXL_ROOTFILE_NOT_FOUND` (Req 3.3–3.6)
    - Re-encode extracted content to UTF-8 if the XML declaration names a different encoding (Req 3.8)
    - ZIP safety (Req 3.10–3.14); every failure below uses `MXL_INVALID_ZIP` with a distinct user-readable message and no new codes:
      - Reject total uncompressed output above 50 MB, measured on the bytes actually produced while decompressing (abort the stream once exceeded), not only on header-declared sizes
      - Support compression methods 0 (stored) and 8 (deflate) only; any other method fails with a message naming unsupported compression
      - ZIP64 is unsupported and out of scope: detect 0xFFFFFFFF sentinel sizes/offsets or ZIP64 end-of-central-directory records and fail with a message saying ZIP64 is not supported
      - Bounds-check the end-of-central-directory signature and record, entry count, central-directory offset and size, every local-header offset, and every name/extra-field length against the buffer length
      - Reject encrypted entries (general-purpose flag bit 0) and corrupt or truncated deflate data
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [x] 3.3 Create `src/import/validateXml.ts` — Stage 3: MusicXML document validation
    - Export `function validateXml(xml: string): string` (synchronous)
    - If `xml.trim() === ''` → throw `ImportError('XML_MALFORMED', 'The document is empty.')`
    - Parse with `DOMParser.parseFromString(xml, 'text/xml')`; a `parsererror` element → `XML_MALFORMED`
    - Read `document.documentElement.localName`; `'score-timewise'` → `XML_TIMEWISE_UNSUPPORTED`; anything other than `'score-partwise'` → `XML_NOT_MUSICXML`
    - Return `xml` unchanged on success
    - Must complete within 2000 ms for documents up to 10 MB (Req 4.5); no network, filesystem, or external resource access (Req 4.6)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

- [ ] 4. MusicXML parser stub and pipeline coordinator
  - [x] 4.1 Create `src/import/parseMusicXml.ts` — Stage 4 stub (retained until task 7.1; strategy decided in D-032)
    - Export named function `parseMusicXml(_xml: string): RawScore` (underscore prefix because `noUnusedParameters` is on); use `import type { RawScore }`
    - Body throws `new ImportError('PARSER_NOT_IMPLEMENTED', 'The MusicXML parser has not been implemented yet.')`
    - No XML traversal, no additional exports, no parsing logic (Req 5.4)
    - Lazy-loading boundary: reachable only through the single dynamic `import('./parseMusicXml.ts')` in `pipeline.ts`. No other module (tests of other modules, index files, barrel files) may statically import it by value. Type-only imports of `RawScore` from `src/import/types.ts` are allowed
    - _Requirements: 5.4, 15.1, 15.6_

  - [x] 4.2 Create `src/import/pipeline.ts` — Pipeline coordinator
    - Export `type PipelineResult<T> = { ok: true; value: T } | { ok: false; error: ImportError }`
    - Export `async function runImportPipeline(file: File): Promise<PipelineResult<Score>>` running all five stages in sequence; wrap each stage so a thrown `ImportError` becomes `{ ok: false, error }` and any other exception becomes `{ ok: false, error: new ImportError('INTERNAL_ERROR', ...) }`
    - Load the parser with `await import('./parseMusicXml.ts')` (`.ts` extension, because `allowImportingTsExtensions` is on and resolution is `bundler`). This is the ONLY place the parser is imported; a failed import is converted to `ImportError('PARSER_LOAD_FAILED', 'Could not load the parser module. Try reloading the page.')`
    - Export `async function loadSampleScore(name: string): Promise<PipelineResult<Score>>`: first validate `name` against the static catalogue from `./samples/catalogue.ts`; unknown → `{ ok: false, error: ImportError('SAMPLE_NOT_FOUND', ...) }` without touching the current score. Only for a known name load the sample XML with `await import('./samples/index.ts')` (dynamic only; a failure becomes an `ImportError`), then run stages 3–5 on the string
    - The pipeline NEVER throws to the caller; it always returns a `PipelineResult` with the success payload in `value` (Req 14.2, 14.3)
    - Depends on 3.1, 3.2, 3.3, 4.1, 5.2, 6.6
    - _Requirements: 14.2, 14.3, 15.1, 15.2, 15.4, 15.6, 15.7, 2.1, 2.2, 2.4, 2.9_

- [ ] 5. Sample score assets
  - [x] 5.1 Source and add two bundled SATB sample scores to `src/import/samples/`
    - Create `src/import/samples/` with two MusicXML files (`alleluia.musicxml`, `abide-with-me.musicxml`)
    - **Deviation (2026-11-13):** `abide-with-me` was replaced by `evening-song`. No public-domain encoding could be obtained offline, and transcribing a real hymn from memory risks wrong notes and misattribution, so both samples are original compositions with original lyrics, hand-encoded as D-027 allows. See `src/import/samples/SOURCES.md` and the D-027 provenance summary
    - Each sample is a simple SATB arrangement: four separate parts, one voice per part, no `<chord/>`, no `<backup>`/`<forward>`, no implicit or pickup measures, at least 8 measures, at least one key and one time signature, lyrics present, and a `<type>` element on every note (Req 2.3, 2.8, 19.6)
    - Use only public-domain, permissively licensed, or hand-encoded original encodings (for example CPDL public-domain scores, or hand-written MusicXML)
    - Create `src/import/samples/SOURCES.md` recording, per sample: title, composer or author, arranger or encoder, source URL if any, licence or public-domain basis for that specific encoding, and retrieval date
    - Later documentation step (when this task is executed, not now): add a provenance summary to `.kiro/steering/decisions.md`
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.8, 19.1, 19.2, 19.5, 19.6_

  - [x] 5.2 Create `src/import/samples/catalogue.ts` and `src/import/samples/index.ts`
    - `catalogue.ts`: tiny static module with no XML content. Export `interface SampleCatalogueEntry { name: string; displayName: string }` and `const SAMPLE_CATALOGUE: readonly SampleCatalogueEntry[]` with `alleluia` / `Alleluia (sample)` and `evening-song` / `Evening Song (sample)` (replaces `abide-with-me`; see 5.1). The UI uses this list before any score is loaded (Req 2.7)
    - `index.ts`: import each sample with Vite's `?raw` suffix and export `const SAMPLE_CONTENT: Readonly<Record<string, string>>` keyed by sample name. This module is loaded ONLY through the dynamic `import()` in `loadSampleScore`; nothing else imports it statically, so sample XML stays out of the initial bundle (Req 2.9, 15.7)
    - Add a `*.musicxml?raw` module declaration only if `vite/client` types do not already cover it
    - No network request is made; content is embedded at build time (Req 2.1, 2.2)
    - _Requirements: 2.1, 2.2, 2.3, 2.7, 2.9, 15.7_

- [ ] 6. Domain logic modules
  - [x] 6.1 Create `src/music/satb/identifyParts.ts` — SATB part identification
    - Export `interface PartNameInput { partName: string; partAbbreviation: string }`
    - Export `function identifyParts(parts: PartNameInput[]): (SatbVoice | null)[]`
    - Case-insensitive table: Soprano/S/Sop → Soprano, Alto/A/Alt → Alto, Tenor/T/Ten → Tenor, Bass/B/Bas → Bass
    - `partName` has priority over `partAbbreviation`; both matching different voices → `partName` wins (Req 12.7)
    - Positional fallback `[Soprano, Alto, Tenor, Bass]` applies ONLY when the list length is exactly 4 AND every part returns `null` (Req 12.4)
    - Mixed matched/unmatched → no fallback for unmatched parts (Req 12.6)
    - Pure function; no DOM; no React
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_

  - [x] 6.2 Create `src/music/rhythm/duration.ts` — Duration interpreter and inference
    - Export `type DurationType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd'` and `interface BeatFraction { numerator: number; denominator: number }`
    - Export `function interpretDuration(type: DurationType, dotCount: 0 | 1 | 2): BeatFraction` — a table lookup. Base fractions: whole 4/1, half 2/1, quarter 1/1, eighth 1/2, 16th 1/4, 32nd 1/8 (Req 9.2); `dotCount` 1 multiplies by 3/2, 2 by 7/4; results reduced with `gcd` (Req 9.3, 9.4)
    - Unrecognised type → `ImportError('DURATION_UNKNOWN_TYPE', ...)` (Req 9.6); `dotCount` outside 0–2 → `ImportError('DURATION_INVALID_DOT_COUNT', ...)` (Req 9.7)
    - Export `function inferDurationType(durationTicks: number, divisionsPerQuarter: number): { durationType: DurationType; dotCount: 0 | 1 | 2 } | null` using exact integer rational arithmetic only: reduce `durationTicks / divisionsPerQuarter` by `gcd` and compare with the 18 reduced fractions of type × dots 0..2 (all 18 are distinct, so a match is unambiguous). No floating point. Returns `null` for non-integer or non-positive input, or when no exact match exists (Req 9.10–9.12)
    - Inference never changes `durationTicks`; `interpretDuration` is not used for timing anywhere
    - Pure functions; no side effects
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12_

  - [x] 6.3 Create `src/music/rhythm/timeSignature.ts` — Time signature parsing and classification
    - Export `function parseTimeSignature(beats: number | null, beatType: number | null): TimeSignature`; called only when a `RawTime` exists. `beats` must be an integer in [1, 32] and `beatType` in `{1, 2, 4, 8, 16, 32}`; null or invalid → `ImportError('TIME_SIG_INVALID', ...)` (Req 11.2, 11.3, 11.5, 11.6)
    - Export `function defaultTimeSignature(): TimeSignature` returning `{ beats: 4, beatType: 4 }`. A wholly absent `<time>` (no `RawTime` seen in the part) uses this default in `buildScore` without calling the parser (Req 11.4); a present `<time>` with a null child is always `TIME_SIG_INVALID`
    - Export `function classifyTimeSignature(ts: TimeSignature): 'simple' | 'compound'`. It evaluates independent predicates (simple: `beatType < 8 || beats % 3 !== 0`; compound: `beatType >= 8 && beats % 3 === 0`) and passes them to an exported pure helper `resolveClassification(isSimple: boolean, isCompound: boolean): 'simple' | 'compound'`
    - `resolveClassification` throws `InvalidTimeSignatureError` when both flags are true and when neither is true (Req 10.1). The two predicates are complementary, so the both/neither branches are reachable only through the helper directly
    - Pure functions; no side effects
    - _Requirements: 10.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

  - [x] 6.4 Create `src/music/rhythm/beatGrid.ts` — Beat grid builder
    - Export `interface BeatGridResult { cells: BeatCell[]; warning: MeasureWarning | null }`
    - Export `function buildBeatGrid(events: (NoteEvent | RestEvent)[], timeSig: TimeSignature, divisionsPerQuarter: number, options?: { isImplicit: boolean }): BeatGridResult`. It is pure and reports; it does not throw for duration mismatch
    - Throw `InvalidTimeSignatureError` for `beats < 1` or `beatType` not a power of two in 1..64, and use `classifyTimeSignature` (Req 10.1, 10.8). Beat count: simple → `beats`; compound → `beats / 3`
    - Beat length in ticks: simple → `divisionsPerQuarter × 4 / beatType`; compound → `divisionsPerQuarter × 4 / beatType × 3`. This can be fractional (for example 6/8 with `divisionsPerQuarter` 1 gives 3/2), so beat boundaries use integer cross-multiplication and no floating point (Req 10.10)
    - Placement uses `durationTicks` only, never `interpretDuration`. An event's start tick is the cumulative `durationTicks` of preceding events; it is stored once, in the cell where it starts (Req 10.2, 10.3)
    - Cells the event covers after its start (fully or partially) are continuation cells: `events: []`, `isContinuation: true`, `originBeatIndex` = start cell, never a duplicated event (Req 10.4). Duration totals come only from events in originating cells
    - Never create cells beyond `beatCount`; an event running past the measure end yields a `duration_mismatch` warning and is not truncated
    - Set `isTieContinuation` on cells containing a `NoteEvent` with `tieStop: true` (Req 10.5); set `isRest` on cells containing only rests (Req 10.6)
    - Warning rule: return a `duration_mismatch` `MeasureWarning` (actual and expected ticks) when the sum S ≠ expected E for a non-implicit measure, or S > E for an implicit measure; an implicit measure with 0 < S ≤ E returns no warning (Req 10.7)
    - An implicit measure still returns `beatCount` cells; cells after the last occupied beat are unoccupied: `events: []`, `isContinuation: false`, `isRest: false`, `isTieContinuation: false` (Req 10.9)
    - Depends on 6.3
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10_

  - [x] 6.5 Create `src/music/lyrics.ts` — Lyric extractor
    - Export `function extractLyrics(note: NoteEvent): LyricSyllable[]`
    - `syllabic` `'begin'` or `'middle'` → append `-` to `text` (always) (Req 13.2); `'end'` or `'single'` → `text` verbatim (Req 13.3)
    - Empty `lyrics` → `[]` (Req 13.4); returns exactly `note.lyrics.length` entries in input order (Req 13.5)
    - Pure function; no DOM; no React (Req 13.6)
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6_

  - [x] 6.6 Create `src/music/buildScore.ts` — Stage 5: musical interpretation (Score Builder)
    - Export `function buildScore(raw: RawScore): Score`. All failures are `ImportError` instances with the specified code; there are no other error classes except `InvalidTimeSignatureError`
    - Guard: `raw` null/undefined or missing `parts` → `ImportError('SCORE_BUILD_ERROR', ...)`, message naming the absent field (Req 8.10)
    - Single voice per part (defence in depth): any `RawNote.isChord === true` → `UNSUPPORTED_CHORD`; more than one distinct `voice` string among a part's events → `UNSUPPORTED_VOICE_STRUCTURE`. Messages (≤ 200 chars) name the part id/name and first offending measure number. No partial `Score` is returned (Req 8.12)
    - Unsupported note durations (D-030, defence in depth): any `RawNote` or `RawRest` whose `duration` is not a positive integer is rejected with `ImportError('UNSUPPORTED_NOTE_DURATION', ...)`. The message (≤ 200 chars) names the part id/name and the first offending measure number. The whole import fails with no partial `Score`; the event is never omitted and never given an invented duration (Req 8.14)
    - Call `identifyParts` once with all parts; set each `Part.voice` or `null` (Req 8.2). Positional fallback was removed by D-043
    - Per-part state: `activeDivisions` (no default), `activeKey` (default `{ fifths: 0, mode: 'major' }`), `activeTime` (default 4/4 via `defaultTimeSignature()`, parser not called when no `RawTime` seen)
    - Divisions: update `activeDivisions` immediately when `measure.divisions !== null`; per part, never shared. If a part reaches its first measure containing events with no divisions declared → `SCORE_BUILD_ERROR` (do not guess). Each `Measure` records its own `divisionsPerQuarter` (Req 8.8)
    - Keys apply from the opening attributes block; a mid-measure key change takes effect from the next measure boundary (Req 8.3). Time: a present `RawTime` goes through `parseTimeSignature`
    - `durationTicks` = raw `<duration>` unchanged, authoritative for every event; never recomputed from `durationType`/`dotCount` (Req 8.13)
    - Duration handling (Req 8.11): a recognised raw `durationType` is used as written; a raw `null` type is inferred with `inferDurationType(durationTicks, divisionsPerQuarter)` (raw `dotCount` ignored in that case); a `null` result throws `DURATION_UNKNOWN_TYPE` naming part id and measure number, for notes AND rests (rests are not defaulted to `'whole'`); an unrecognised non-null type string throws `DURATION_UNKNOWN_TYPE`; raw `dotCount` above 2 throws `DURATION_INVALID_DOT_COUNT`. Inference never changes `durationTicks`. Known limitation: a typeless whole-measure rest whose length is not a single supported duration (for example 5/4) is rejected
    - Preserve tied notes (`tieStop: true`) at their position, never merge (Req 8.5); create a `RestEvent` for every rest (Req 8.6); attach lyrics ordered by ascending verse, `[]` when none (Req 8.7)
    - Measure acceptance (compare by integer cross-multiplication, no floats): E = `beats × divisionsPerQuarter × 4 / beatType`, S = sum of event `durationTicks`. Non-implicit: S must equal E, else `MEASURE_DURATION_MISMATCH`. Implicit (`RawMeasure.implicit`, stored as `Measure.isImplicit`): `0 < S ≤ E` is accepted with no error and no warning; `S > E` or `S = 0` → `MEASURE_DURATION_MISMATCH`. A short final bar not marked implicit is rejected (documented limitation). Call `buildBeatGrid(events, timeSig, divisionsPerQuarter, { isImplicit })` and turn any returned warning into a thrown `MEASURE_DURATION_MISMATCH` naming part id and measure number (Req 8.9)
    - Return `Score` with `title` and `parts` in source order (Req 8.1); no score-level divisions
    - Depends on 6.1, 6.2, 6.3, 6.4, 6.5
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 11.4_

- [ ] 7. Full MusicXML parser implementation (strategy D-032; specification rules D-033)
  - [x] 7.1 Implement `src/import/parseMusicXml.ts` — Stage 4: full structural parser
    - **GATE: satisfied. Task 1.2 is complete (D-032, formerly U-013) and the specification issues formerly recorded as U-019 are resolved by D-033, whose rules this task implements.** Handling of grace notes and notes without `<duration>` is decided (D-030) and is not a gate
    - Replace the stub body with the implementation chosen in D-032, Option B (custom): `DOMParser` with targeted traversal using direct-child iteration only (no `getElementsByTagName` or other broad descendant searches) over `<part-list>`, `<score-part>`, `<part>`, `<measure>`, `<attributes>` (`<divisions>`, `<key>`, `<time>`), `<note>` (`<pitch>`, `<rest>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<voice>`, `<lyric>`). Option A (library) was not chosen (D-032); no third-party parser library is used
    - Every `<part>`, `<measure>`, `<note>`, `<pitch>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<lyric>`, `<key>`, `<time>`, `<divisions>` in the source is represented in `RawScore`; none silently discarded (Req 6.1)
    - Unrecognised child elements are skipped, unrecognised parents are not (Req 6.8), with this carve-out: the parser REJECTS rather than skips (a) a `<chord/>` on a note that D-048 still rejects (no pitched note before it in the measure, a different voice, a different duration, a lyric, or unpitched) → `ImportError('UNSUPPORTED_CHORD', ...)`; (b) a fifth distinct `<voice>` value among a part's notes and rests, any `<backup>` or `<forward>` in a one-voice part, or two to four voices that cannot be separated exactly (D-042, D-044) → `ImportError('UNSUPPORTED_VOICE_STRUCTURE', ...)`. Messages (≤ 200 chars) name the part id/name and first offending measure number; the whole import fails with no partial `Score` (Req 6.10, 6.12, 14.6)
    - Also REJECT (D-030) any `<note>` carrying a `<grace/>` element and any `<note>` (pitched or rest) without a `<duration>` element, with `ImportError('UNSUPPORTED_NOTE_DURATION', ...)`. The message (≤ 200 chars) names the part id/name and the first offending measure number; the whole import fails with no partial `Score`. Such notes are never skipped, never given an invented duration, and never mis-timed. Future grace-note support is out of scope (Req 6.13, 14.6)
    - Record `isChord` on notes and `implicit` on measures (`implicit="yes"` → true) (Req 6.10, 6.11); normalise absent `<voice>` to `"1"`; record `beats`/`beatType` as `null` when the child is missing or non-numeric
    - Rests: `kind: 'rest'`, preserve `duration`, `durationType: null` when `<type>` absent (Req 6.2); ties: both `tieStart` and `tieStop` when both present (Req 6.3); lyrics: `syllabic`, `text`, `verse` (Req 6.4); keys: `fifths`, `mode` (`'unknown'` when absent), `measureNumber` (Req 6.5); times: `beats`, `beatType`, `measureNumber` (Req 6.6); divisions per measure (Req 6.7)
    - `JSON.parse(JSON.stringify(rawScore))` yields a structurally equivalent object (Req 6.9)
    - Emitted as a separate Vite chunk, absent from the entry bundle; reachable only through the dynamic import in `pipeline.ts` (Req 15.1, 15.5, 15.6)
    - Depends on 1.2, 2.2, 4.1; implements D-033
    - _Requirements: 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 14.6, 15.1, 15.5, 15.6_

- [x] 8. Checkpoint — type check, build, and chunk verification
  - Evidence (2026-11-14, real toolchain): `pnpm exec tsc -b` clean; `pnpm run build` emits separate `parseMusicXml-*.js` (7.94 kB), `samples-*.js` (38.42 kB) and `engine-*.js` (5.63 kB) chunks beside the entry chunk; no parser library in `package.json`; both samples loaded in Chromium from the real build.
  - Depends on 4.2 and 7.1
  - Run the type check `pnpm exec tsc -b` and fix all errors
  - Run `pnpm run build`
  - Inspect `dist/assets`: confirm the `parseMusicXml` chunk and the sample-content chunk (from `samples/index.ts`) are separate files and are absent from the entry chunk; confirm no third-party parser library has been added (D-032 adopts none) (Req 15.5, 15.6, 15.7)
  - Verify `loadSampleScore('alleluia')` and `loadSampleScore('evening-song')` return `{ ok: true, ... }` (task 7.1 precedes this checkpoint, so no `PARSER_NOT_IMPLEMENTED` is expected)
  - Ask the user if any questions arise before proceeding to tests.

- [ ] 9. Unit tests
  - [x] 9.1 Write `src/import/__tests__/decompressMxl.test.ts`
    - Use `// @vitest-environment happy-dom` (container.xml step uses `DOMParser`); import Vitest APIs explicitly. Verify `DecompressionStream` availability in the environment; if absent, build inputs with stored (method 0) entries
    - (a) valid archive → UTF-8 string equal to the file at the `full-path`; (b) missing `META-INF/container.xml` → `MXL_MISSING_CONTAINER`; (c) no `<rootfile>` → `MXL_NO_ROOTFILE`; (d) rootfile path absent → `MXL_ROOTFILE_NOT_FOUND`; (e) not a ZIP → `MXL_INVALID_ZIP`
    - (f) output above 50 MB with header-declared sizes understated → `MXL_INVALID_ZIP`; (g) unsupported compression method → `MXL_INVALID_ZIP` naming unsupported compression; (h) ZIP64 sentinel or ZIP64 EOCD record → `MXL_INVALID_ZIP` stating ZIP64 unsupported; (i) out-of-bounds EOCD entry count, central-directory offset/size, local-header offset, or name/extra length → `MXL_INVALID_ZIP`; (j) corrupt/truncated deflate data → `MXL_INVALID_ZIP`; (k) encrypted entry → `MXL_INVALID_ZIP`; (l) first of several `<rootfile>` elements is used
    - Inputs are in-memory `ArrayBuffer`s, no filesystem reads
    - _Requirements: 17.1, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [x] 9.2 Write `src/import/__tests__/validateXml.test.ts`
    - `// @vitest-environment happy-dom`
    - (a) `<score-partwise>` → returned unchanged; (b) other root → `XML_NOT_MUSICXML`; (c) malformed → `XML_MALFORMED`; (d) `<score-timewise>` → `XML_TIMEWISE_UNSUPPORTED`; (e) empty string → `XML_MALFORMED`
    - _Requirements: 17.2_

  - [x] 9.3 Write `src/music/__tests__/identifyParts.test.ts`
    - All 12 name variants (Soprano, S, Sop, Alto, A, Alt, Tenor, T, Ten, Bass, B, Bas), at least 12 assertions
    - Abbreviation fallback; `partName` wins over a conflicting abbreviation; exactly 4 unmatched → all `null` (positional fallback removed by D-043); 3 or 5 unmatched → all `null`; mixed matched/unmatched → no fallback
    - _Requirements: 17.3_

  - [x] 9.4 Write `src/music/__tests__/duration.test.ts`
    - 6 types × 3 `dotCount` values = 18 `interpretDuration` cases with exact reduced fractions; spot-check `quarter`/0 → 1/1, `quarter`/1 → 3/2, `eighth`/2 → 7/8 (and `16th`/2 → 7/16)
    - Unrecognised type → `DURATION_UNKNOWN_TYPE`; invalid `dotCount` → `DURATION_INVALID_DOT_COUNT`
    - `inferDurationType`: all 18 (type, dots) pairs round trip at several `divisionsPerQuarter` values; tuplet or otherwise unmatched ticks → `null`; non-integer, zero, or negative input → `null`; large `divisionsPerQuarter` (for example 960) works; verify integer-only arithmetic (no float rounding, for example ticks 3 at `divisionsPerQuarter` 2 → dotted quarter)
    - _Requirements: 17.4, 17.11_

  - [x] 9.5 Write `src/music/__tests__/lyrics.test.ts`
    - (a) empty `lyrics` → `[]`; (b–e) one lyric at each of `begin`, `middle`, `end`, `single` (hyphen only for `begin`/`middle`); (f) two verses → 2 results in ascending verse order
    - _Requirements: 17.5_

  - [x] 9.6a Write `src/import/__tests__/readFile.test.ts`
    - Accepted extensions `.mxl`, `.musicxml`, `.xml`; case-insensitive extension check (for example `.MXL`)
    - Unsupported extension → `FILE_UNSUPPORTED_EXTENSION`; zero bytes → `FILE_EMPTY`; over 20 MB (mock size, no real allocation) → `FILE_TOO_LARGE`
    - `.mxl` → `kind: 'binary'`; `.musicxml`/`.xml` → `kind: 'text'`; `fetch` is never called
    - Verify `File`/`Blob.arrayBuffer` availability in the environment; otherwise use minimal in-memory File-like objects
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 17.6_

  - [x] 9.6b Write `src/import/__tests__/pipeline.test.ts`
    - `runImportPipeline` and `loadSampleScore` never throw; always return a `PipelineResult` with payload in `value`
    - Unknown sample name → `SAMPLE_NOT_FOUND` (and the sample content module is not loaded)
    - Stage errors propagate as `{ ok: false }` with the right code; a non-`ImportError` exception → `INTERNAL_ERROR`
    - Mock the parser module with `vi.mock`/`vi.doMock` of `./parseMusicXml.ts`: simulate `PARSER_LOAD_FAILED` (import rejects) and `PARSER_NOT_IMPLEMENTED`; do not rely on the real parser
    - `// @vitest-environment happy-dom` where `DOMParser` stages are reached
    - Depends on 4.2
    - _Requirements: 14.2, 14.3, 15.4, 2.4, 17.7_

  - [x] 9.6c Write `src/music/__tests__/buildScore.test.ts`
    - Hand-built `RawScore` fixtures, environment `node`
    - Guard: `null`/`undefined`/missing `parts` → `SCORE_BUILD_ERROR`
    - Rests preserved; tied notes preserved; default C major key; key change effective from the next measure
    - Per-part divisions independence and a mid-score divisions change (each `Measure.divisionsPerQuarter` correct); missing divisions before the first events → `SCORE_BUILD_ERROR`
    - Absent `<time>` → default 4/4 without calling the parser; present `<time>` with null children → `TIME_SIG_INVALID`
    - Measure acceptance: implicit shortfall (0 < S ≤ E) accepted with no error or warning; implicit excess → `MEASURE_DURATION_MISMATCH`; implicit with S = 0 → `MEASURE_DURATION_MISMATCH`; non-implicit mismatch → `MEASURE_DURATION_MISMATCH`
    - Durations: null type inferred from ticks (raw `dotCount` ignored); un-inferable null type → `DURATION_UNKNOWN_TYPE` for a note and for a rest (rest not defaulted to whole); unrecognised non-null type → `DURATION_UNKNOWN_TYPE`; raw `dotCount` > 2 → `DURATION_INVALID_DOT_COUNT`; `durationTicks` unchanged by inference
    - Defence: `isChord: true` → `UNSUPPORTED_CHORD`; two distinct voice strings in one part → `UNSUPPORTED_VOICE_STRUCTURE`; messages name part and measure; no partial Score
    - Unsupported durations (D-030): a `RawNote` and a `RawRest` whose `duration` is 0, negative, non-integer, `NaN`, or missing → `UNSUPPORTED_NOTE_DURATION`; message ≤ 200 chars and names part and first offending measure; no partial Score
    - Lyrics ordered by ascending verse, `[]` when none; voice assignment, with four unmatched parts left unidentified (D-043)
    - _Requirements: 8.1–8.14, 11.4, 17.8, 17.12_

  - [x] 9.6d Write `src/music/__tests__/timeSignature.test.ts`
    - Valid combinations return the `TimeSignature`; `beats` null, 0, negative, or > 32 → `TIME_SIG_INVALID`; `beatType` null, 0, or outside `{1, 2, 4, 8, 16, 32}` → `TIME_SIG_INVALID`; a present `<time>` with one null child → `TIME_SIG_INVALID`
    - `defaultTimeSignature()` returns `{ beats: 4, beatType: 4 }`
    - `classifyTimeSignature`: 2/4, 3/4, 4/4 → simple; 6/8, 9/8, 12/8 → compound; 2/8 → simple
    - `resolveClassification(true, true)` and `resolveClassification(false, false)` → `InvalidTimeSignatureError` (code `TIME_SIG_INVALID`)
    - _Requirements: 10.1, 11.1–11.6, 17.9_

  - [x] 9.6e Write `src/music/__tests__/beatGrid.test.ts`
    - Simple (4/4) and compound (6/8) cell counts and placement
    - Event spanning beats: stored once in the originating cell; continuation cells have `events: []`, `isContinuation: true`, `originBeatIndex` set; no double counting; event starting mid-beat and crossing a boundary
    - Event running past the measure end → warning, no truncation, no cells beyond `beatCount`
    - Implicit measure: trailing unoccupied cells (`events: []`, `isContinuation`/`isRest`/`isTieContinuation` false) and no warning for 0 < S ≤ E; warning for S > E; non-implicit S ≠ E → warning
    - Integer arithmetic: 6/8 with `divisionsPerQuarter` 1 (beat length 3/2 ticks) places events correctly without float error
    - `isRest` and `isTieContinuation` flags; invalid time signature → `InvalidTimeSignatureError`
    - _Requirements: 10.1–10.10, 17.10_

  - [x] 9.7 Write `src/import/__tests__/parseMusicXml.test.ts` (gated on 7.1)
    - `// @vitest-environment happy-dom` if the chosen parser relies on `DOMParser`
    - Rest without `<type>` → `durationType: null`; note with both tie starts and stops → `tieStart` and `tieStop` true; absent `<mode>` → `'unknown'`; absent `<beats>`/`<beat-type>` children → `null`; `implicit="yes"` → `implicit: true`; `<divisions>` recorded per measure; unknown child skipped without discarding siblings; absent `<voice>` → `"1"`
    - Rejection cases: a `<chord/>` that D-048 still rejects → `UNSUPPORTED_CHORD`; a fifth voice in a part → `UNSUPPORTED_VOICE_STRUCTURE`; `<backup>` or `<forward>` in a one-voice part → `UNSUPPORTED_VOICE_STRUCTURE`; the D-042/D-044 shared-staff rejections, implied rests, unresolved time and trailing-`<forward>` measure lengths (covered in `unwrittenTime.test.ts`, `sharedStaff.test.ts`, `sharedStaffHardening.test.ts` and `multiVoice.test.ts`); messages name part and first offending measure; `isChord` recorded as `false` on normal notes
    - Unsupported durations (D-030): a `<note>` with `<grace/>` → `UNSUPPORTED_NOTE_DURATION`; a pitched `<note>` without `<duration>` → `UNSUPPORTED_NOTE_DURATION`; a rest `<note>` without `<duration>` → `UNSUPPORTED_NOTE_DURATION`; messages (≤ 200 chars) name part and first offending measure; no partial `RawScore`
    - _Requirements: 6.1–6.13, 14.6, 17.12, 17.13_

- [x] 10. Property-based tests (requires PBT library from task 1.3 and all domain modules from task 6)
  - [x] 10.1 Write `src/import/__tests__/rawScore.pbt.test.ts` — Property 1: RawScore serialisation round-trip
    - **Property 1: RawScore serialisation round-trip**
    - Generator: valid `RawScore` objects with 1–4 parts, 1–16 measures, mixed notes and rests, including `isChord`, `implicit`, and null time children
    - Assert `JSON.parse(JSON.stringify(rawScore))` is structurally equivalent (same keys at every level, equal leaves, no `undefined`)
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 1: RawScore serialisation round-trip`
    - **Validates: Requirements 6.9, 18.1**
    - _Requirements: 18.1_

  - [x] 10.2 Write `src/music/__tests__/buildScore.pbt.test.ts` — Property 2: Measure duration invariant
    - **Property 2: Measure duration invariant**
    - Generator: `RawScore` with one or more parts whose non-implicit measures have event `duration` sums exactly equal to E for a generated time signature and `divisionsPerQuarter`, including divisions changes between measures and mixed notes/rests (events carry explicit types so no inference is needed)
    - Assert for every `Measure`: the sum of `durationTicks` of events in originating beat cells equals `beats × measure.divisionsPerQuarter × 4 / beatType`; no event lost or duplicated; note and rest counts equal the input counts
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 2: Measure duration invariant`
    - **Validates: Requirements 8.9, 18.2**
    - _Requirements: 18.2_

  - [x] 10.3 Write `src/music/__tests__/duration.pbt.test.ts` — Properties 3 and 7
    - **Property 3: Duration interpreter positivity invariant** — for all 18 (type, dotCount) combinations, numerator and denominator are integers > 0
    - **Property 7: Duration halving invariant** — for each adjacent pair in `['whole', 'half', 'quarter', 'eighth', '16th', '32nd']` with `dotCount = 0`, the longer fraction is exactly twice the shorter
    - Tag comment: `// Feature: score-model-import, Property 3: Duration positivity | Property 7: Duration halving invariant`
    - **Validates: Requirements 9.8, 9.9, 18.3, 18.10**
    - _Requirements: 18.3, 18.10_

  - [x] 10.4 Write `src/music/__tests__/identifyParts.pbt.test.ts` — Property 4: Name-abbreviation equivalence
    - **Property 4: Part identifier name-abbreviation equivalence**
    - Generator: for each of the 12 canonical tokens (Soprano, S, Sop, Alto, A, Alt, Tenor, T, Ten, Bass, B, Bas), at least 50 random case permutations per token
    - Assert `identifyParts([{ partName: token, partAbbreviation: '' }])` and `identifyParts([{ partName: 'unmatched', partAbbreviation: token }])` return the same `SatbVoice`
    - Reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 4: Part identifier name-abbreviation equivalence`
    - **Validates: Requirements 12.1, 12.2, 18.4**
    - _Requirements: 18.4_

  - [x] 10.5 Write `src/music/__tests__/lyrics.pbt.test.ts` — Property 5: Lyric extractor count invariant
    - **Property 5: Lyric extractor count invariant**
    - Generator: `NoteEvent` with `lyrics` of length N in 0–9, random `syllabic` and verse values
    - Assert `extractLyrics(note)` returns exactly N entries in input order
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 5: Lyric extractor count invariant`
    - **Validates: Requirements 13.5, 18.5**
    - _Requirements: 18.5_

  - [x] 10.6 Write `src/music/__tests__/beatGrid.pbt.test.ts` — Property 6: Beat grid cell count invariant
    - **Property 6: Beat grid cell count invariant**
    - Generator: measures whose total `durationTicks` equals E across 2/4, 3/4, 4/4, 6/8, 9/8, 12/8 and varied `divisionsPerQuarter`
    - Assert `buildBeatGrid` returns exactly `beatCount` cells (simple → `beats`, compound → `beats / 3`) and no warning
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 6: Beat grid cell count invariant`
    - **Validates: Requirements 10.1, 18.6**
    - _Requirements: 18.6_

  - [x] 10.7 Write `src/music/__tests__/durationInference.pbt.test.ts` — Property 8: Duration inference round trip
    - **Property 8: Duration inference round trip**
    - Generator: every duration type × dotCount 0..2 and every `divisionsPerQuarter` in a generated range (for example 1–1920) where the ticks for that pair are an integer; also generated tick values matching no pair
    - Assert `inferDurationType(ticks, divisionsPerQuarter)` returns that `{ durationType, dotCount }` pair, and returns `null` for ticks that match none
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 8: Duration inference round trip`
    - **Validates: Requirements 9.10, 9.11, 9.12, 18.8**
    - _Requirements: 18.8_

  - [x] 10.8 Write `src/music/__tests__/measureAcceptance.pbt.test.ts` — Property 9: Measure acceptance rule
    - **Property 9: Measure acceptance rule**
    - Generator: single-part `RawScore` with a generated time signature, `divisionsPerQuarter`, event tick sum S and an `implicit` flag (events carry explicit types)
    - Assert a non-implicit measure is accepted iff S == E, and an implicit measure is accepted iff 0 < S ≤ E; rejections are `ImportError` with code `MEASURE_DURATION_MISMATCH`
    - At least 100 iterations; reproducible seed
    - Tag comment: `// Feature: score-model-import, Property 9: Measure acceptance rule`
    - **Validates: Requirements 8.9, 10.7, 10.9, 18.9**
    - _Requirements: 18.9_

- [ ] 11. Final checkpoint and end-to-end acceptance test
  - Ensure all tests pass by running `pnpm run test`.
  - Ensure the TypeScript build passes by running `pnpm run build`.
  - Ask the user if any questions arise before proceeding.

  - [x] 11.1 Write `src/import/__tests__/sampleScores.test.ts` — Requirement 19 acceptance test
    - `// @vitest-environment happy-dom` (stages 3 and 4 use `DOMParser`)
    - For each sample (`alleluia`, `evening-song`) call `loadSampleScore(name)` and assert:
      - `result.ok === true`, with no `ImportError` and in particular no `UNSUPPORTED_CHORD` or `UNSUPPORTED_VOICE_STRUCTURE` (Req 19.1, 19.6)
      - exactly one part each with voice `SatbVoice.Soprano`, `Alto`, `Tenor`, `Bass` (Req 19.2)
      - every `Measure` has `activeKey.fifths` in [−7, +7] and `activeKey.mode` in `['major', 'minor', 'unknown']`; measures before the first key element have `{ fifths: 0, mode: 'major' }` (Req 19.3)
      - no `Measure` where the sum of `durationTicks` differs from `beats × measure.divisionsPerQuarter × 4 / beatType` (each measure's own value), and every measure has `isImplicit === false` (Req 19.4)
      - at least one `NoteEvent` with non-empty `lyrics` (Req 19.5)
      - no part contains more than one distinct voice and no chord event was present in the source (Req 19.6)
    - Depends on 4.2, 5.1, 5.2, 6.6, and 7.1
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP (none are currently marked).
- Prerequisites, matching the dependency graph: 1.1 before every test task (9.x, 10.x, 11.1); 1.3 before 10.x; 1.2 before 7.1; 2.1 before any module that throws `ImportError`; 2.3 before `src/music/` modules; 2.4 before 6.2; 3.1, 3.2, 3.3, 4.1, 5.2, 6.6 before 4.2; 6.3 before 6.4; 6.1, 6.2, 6.3, 6.4, 6.5 before 6.6; 4.2 and 7.1 before checkpoint 8; checkpoint 8 before all tests (9.x, 10.x, 11.1); 9.6b after 4.2; 9.7 after 7.1; 11.1 after 4.2, 5.1, 5.2, 6.6, 7.1.
- Task 7.1 depends on 1.2, 2.2, 4.1. Its gates are satisfied: task 1.2 (D-032) is complete and the former U-019 issues are resolved by D-033, which also amends tasks 2.1, 2.2, 2.3 and 6.6 (string measure numbers, `eventIndex` on keys and times, the `UNSUPPORTED_NOTATION` code).
- **Verification evidence (2026-11-13).** Tasks 2.1–2.4, 3.1–3.3, 4.1, 6.1–6.6 and their tests (9.1–9.5, 9.6a, 9.6c–9.6e) are marked complete on this evidence: strict `tsc` 5.9.2 over `src/import`, `src/music` and `src/utils` with the project's compiler flags, and the Vitest-syntax tests run on Node 22's `node:test` through a Vitest-compatible shim (jsdom standing in for happy-dom). The sandbox could not reach the npm registry, so `node_modules` is not installed and `pnpm exec tsc -b`, `pnpm run lint`, `pnpm test` (real Vitest 5.1.0 with happy-dom) and `pnpm run build` have **not** been run. They must be run and pass once dependencies can be installed; until then this is outstanding verification debt.
- **Task 7.1 acceptance (D-032).** The parser (7.1) and its tests (9.7) are complete on the same offline evidence (jsdom DOMParser). D-032 acceptance additionally requires the real-browser smoke test. **Partial smoke run, 2026-11-14:** the import modules were compiled to JavaScript with `tsc` and run in HeadlessChrome 151 (Playwright) through the real `pipeline.ts`: both bundled samples imported with four SATB parts; a MuseScore-style `.mxl` (stored `mimetype`, deflated `container.xml` and root file in a subfolder) decompressed with the browser's native `DecompressionStream`; a file with a MusicXML `DOCTYPE` imported; malformed XML, timewise, chord and corrupt-ZIP inputs were rejected with the expected codes; an unknown sample name gave `SAMPLE_NOT_FOUND`. Still outstanding for acceptance: at least one genuine real-world export from notation software (none obtainable offline) and a Firefox or Safari run.
- D-032 requires real-browser smoke testing in addition to the automated tests before the parser is accepted. No task below performs it yet; it is to be scheduled when task 7.1 is authorised.
- Blocked modules NOT included: `minorKey.ts` (U-003), `chromatic.ts` (U-002). Shared S/A or T/B parts were rejected in this feature; they are now separated by `src/import/splitVoices.ts` when they can be rebuilt exactly (D-042), and `splitSharedPart.ts` is not used.
- Reconciled decisions (recorded in `decisions.md` as D-021 to D-033):
  - D-021 implicit measures
  - D-022 single voice per part
  - D-023 duration inference
  - D-024 single time-signature classification
  - D-025 per-measure divisions
  - D-026 test environments
  - D-027 sample scores and lazy registry
  - D-028 const-object enums
  - D-029 dynamic import specifier uses `.ts` and the parser stays in its own chunk
  - D-030 grace notes and notes without `<duration>` unsupported (`UNSUPPORTED_NOTE_DURATION`)
  - D-031 Vitest 5.1.0 exact pin (formerly U-016), with `happy-dom` 21.0.4
  - D-032 parsing strategy (formerly U-013): custom targeted parser on native `DOMParser`, no third-party parser library
  - D-033 parser and `RawScore` rules (formerly U-019): attribute ordering, string measure numbers, traditional keys only, unpitched and multi-staff rejection, lyric joining, error precedence, title source
- Genuinely open items:
  - Typeless rests whose length is not a single supported duration (for example 5/4) are rejected.
  - Short final bars not marked `implicit="yes"` are rejected.
  - ZIP64 archives are unsupported (out of scope).
  - Known v1 limitations recorded after independent review (2026-11-14): closed-score SATB (two staves, or S/A and T/B sharing a part) is rejected, which is the most common hymnal export shape (D-022, U-009; superseded by D-042, which separates two voices on one staff when they can be rebuilt exactly); repeats, volta endings, D.C. and D.S. are not expanded, so measures appear once in written order; transposed parts and cue notes are rejected (D-033 amendment); fermatas, tempo marks, slurs and `<tied>` notations are not represented; a note with `print-object="no"` is still treated as sung; when offline support (D-014) is added, the parser and sample-registry chunks must be precached.
  - D-033 resolves the former U-019 parser and `RawScore` specification issues.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "2.4"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "4.1"] },
    { "id": 3, "tasks": ["5.1", "6.1", "6.2", "6.3"] },
    { "id": 4, "tasks": ["5.2", "6.4", "6.5"] },
    { "id": 5, "tasks": ["6.6"] },
    { "id": 6, "tasks": ["4.2", "7.1"] },
    { "id": 7, "tasks": ["8"] },
    { "id": 8, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5", "9.6a", "9.6b", "9.6c", "9.6d", "9.6e", "9.7"] },
    { "id": 9, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5", "10.6", "10.7", "10.8"] },
    { "id": 10, "tasks": ["11.1"] }
  ]
}
```

## Reconciliation change log

| Contract item | Task IDs / sections edited |
|---|---|
| C1 Divisions (per part per measure, missing → SCORE_BUILD_ERROR) | 2.3, 6.4, 6.6, 9.6c, 10.2, 11.1, Overview, Notes |
| C2 Duration authority | 2.2, 2.3, 6.2, 6.4, 6.6, Overview |
| C3 Inference | 6.2, 6.6, 9.4, 9.6c, 10.7 |
| C4 Implicit measures | 2.2, 2.3, 6.4, 6.6, 9.6c, 9.6e, 9.7, 10.8, 11.1 |
| C5 One voice per part | 2.2, 6.6, 7.1, 9.6c, 9.7, 11.1, Overview, Notes |
| C6 Error model | 2.1, 6.6, 9.6c |
| C7 Time-signature classification | 6.3, 6.4, 9.6d, 9.6e |
| C8 Test environment | 1.1, 9.1, 9.2, 9.6b, 9.7, 11.1, Overview |
| C9 Beat grid | 2.3, 6.4, 9.6e, 10.6 |
| C10 ZIP safety | 3.2, 9.1 |
| C11 Lazy loading | 4.1, 4.2, 7.1, 8, 9.6b |
| C12 Samples | 4.2, 5.1, 5.2, 11.1 |
| C13 SatbVoice const object | 2.3 |
| C14 Property tests | 10.4, 10.7, 10.8 |
| C15 tsconfig facts | 1.1, 2.1, 2.3, 4.1, Overview |
| E1 Grace notes and missing `<duration>` (D-030, `UNSUPPORTED_NOTE_DURATION`; Req 6.13, 8.14, 14.4, 14.6, 17.12, 17.13) | 2.1 (22 codes), 6.6 (defence, cites 8.14), 7.1 (parser rejection, cites 6.13; GATE 2 removed, single gate is 1.2), 9.6c (non-positive-integer duration case), 9.7 (`<grace/>` and missing-`<duration>` cases), Notes (two-gates bullet and open item removed; D-030 added) |
| E2 Vitest 5.1.0 + happy-dom 21.0.4 exact pins (D-031, formerly U-016; Req 16.1–16.6) | 1.1 (retitled; steps a–g: precondition check, stop condition, install, verify pins, config, strict mode, installation record), Notes (Vitest/Vite open item removed; D-031 added; "D-021 to D-031") |
| E3 Parsing strategy resolved (D-032, formerly U-013); U-019 opened | 1.2 (marked complete; title and completion note), 4.1 (title; stub message no longer cites U-013), 7 and 7.1 (header, GATE now cites U-019, Option B wording, dependency line), 8 (library check), Notes (7.1 gate bullet, smoke-test bullet, D-032 in reconciled list, U-019 open item), this log |
| E4 U-019 resolved as D-033 | 2.1 (23rd code `UNSUPPORTED_NOTATION`), 7 and 7.1 (header, GATE satisfied, dependency line), Notes (7.1 gate bullet, D-033 in reconciled list, U-019 open item removed), this log |
