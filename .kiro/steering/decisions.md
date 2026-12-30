# Solfa Studio — Decision Log

**Project:** Solfa Studio — Kiroween 2026  
**Date created:** 2026-11-11  
**Purpose:** Record significant architectural, musical, and product decisions, their rationale, and their implementation impact. Unresolved choices are logged here so they are visible and cannot be silently skipped.

---

## How to Use This Log

**Rule:** Every significant decision — architectural, musical, product, or dependency — must be recorded here before or immediately after it is acted on.

**What counts as significant:**
- Choosing or ruling out a dependency.
- Defining a musical convention that affects the conversion engine.
- Settling an architectural pattern that spans more than one module.
- Changing a previously accepted decision.
- Deciding not to implement a feature for v1.

**Entry format:**

| Field | Meaning |
|---|---|
| **ID** | Sequential identifier, e.g. `D-001`. Never reuse an ID. |
| **Date** | Date the decision was made or recorded. |
| **Title** | One line summarising the decision or question. |
| **Status** | `Accepted` · `Proposed` · `Unresolved` |
| **Decision** | What was decided, or what options remain open. |
| **Rationale** | Why this choice was made (or why it is still open). |
| **Impact** | What must be done, avoided, or deferred as a result. |
| **Source** | The steering document section or event that records this decision. |

**Statuses:**
- `Accepted` — decided and in force; implement as stated.
- `Proposed` — provisional default; implement but flag for review.
- `Unresolved` — not yet decided; do not implement the affected feature until resolved. Update status here when confirmed.

---

## Accepted Decisions

---

### D-001 — Client-side only; no backend

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Solfa Studio has no backend, database, authentication or server-side processing of any kind. All score files are read and processed entirely in the browser. No score content is transmitted to any external service. |
| **Rationale** | Privacy: choir scores may be unpublished. Simplicity: a backend would add infrastructure cost, latency, and complexity. Offline support: a fully client-side app is simpler to cache. The target users are choir members practising on their own devices. |
| **Impact** | No server-side code may be written. All file I/O goes through browser APIs (FileReader, ArrayBuffer). Score data may be persisted only in browser storage (memory, localStorage, IndexedDB). |
| **Source** | `product.md` §Purpose; `tech.md` §1 |

---

### D-002 — React 19 + TypeScript 6 + Vite 8

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The application is built with React 19, TypeScript ~6.0.3 and Vite ^8.3.6, as scaffolded. These versions are fixed by the existing `package.json`. |
| **Rationale** | The scaffold was created for this project. No reason to deviate from it. These are current, well-supported versions. |
| **Impact** | All new code must be compatible with these versions. Do not downgrade or replace them. |
| **Source** | `tech.md` §Scaffold; `package.json` |

---

### D-003 — TypeScript strict mode

| Field | |
|---|---|
| **Date** | 2026-11-11 (Proposed); 2026-11-12 (Accepted) |
| **Status** | Accepted |
| **Decision** | TypeScript strict mode (`"strict": true`) is enabled in `tsconfig.app.json`. `any` is prohibited; use `unknown` with type guards where the type is genuinely uncertain. |
| **Rationale** | Musical conversion logic involves many typed transformations. Strict mode catches a large class of errors at compile time and makes the domain model trustworthy. |
| **Impact** | All modules must pass strict type checking. The build step (`tsc -b && vite build`) enforces this. `tsconfig.app.json` was inspected during the 2026-11-11 reconciliation and `"strict": true` was absent. |
| **Source** | `tech.md` §7; `tsconfig.app.json` inspected 2026-11-11 (no `strict` option present) |
| **Accepted** | 2026-11-12, task 1.1. Evidence: `tsconfig.app.json` re-inspected and confirmed to lack `strict`; `"strict": true` added to `compilerOptions` (the only change to that file). `tsconfig.node.json` was not changed. `pnpm exec tsc -b` with strict enabled: exit code 0, no errors. `pnpm run build` (`tsc -b && vite build`, Vite 8.3.7): exit code 0, built in 7.70s. The scaffold had no pre-existing strict-mode errors. |

---

### D-004 — Musical logic is pure TypeScript, separate from React

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | All sol-fa conversion, rhythm interpretation, transposition, SATB identification and score parsing live in `src/music/` and `src/import/` as pure TypeScript modules. These modules have no React imports and no DOM dependencies. |
| **Rationale** | Musical rules must be testable independently of rendering. Keeping them pure functions makes them deterministic, composable, and framework-agnostic. |
| **Impact** | React components never call sol-fa logic directly. They receive pre-converted data. `src/music/convert.ts` is the sole entry point for syllable assignment. All functions in `src/music/` are synchronous and side-effect-free. |
| **Source** | `tech.md` §4; `structure.md` §Guiding Principles |
| **Amended** | 2026-11-11 — Only `src/music/` is free of React and DOM. `src/import/` is React-free but may use browser-native APIs (DOMParser, DecompressionStream, File) in isolated stages. See D-026. Status unchanged. |

---

### D-005 — Movable-do sol-fa system

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Solfa Studio uses movable-do (not fixed-do). Do always represents the tonic of the current key. The seven diatonic syllables are: Do Re Mi Fa Sol La Ti. The seventh degree is Ti (not Si). |
| **Rationale** | Movable-do is the standard for English-language choir practice and tonic sol-fa education. It expresses a note's function in the key rather than its absolute pitch, which is more useful for choir members learning their part. |
| **Impact** | The conversion engine must resolve the active key signature before assigning any syllable. Key is read from MusicXML `<key>` elements (`<fifths>` + `<mode>`). Syllable assignment re-runs from scratch after any key change. |
| **Source** | `solfa-rules.md` §1, §2 |

---

### D-006 — Diatonic major-key syllable mapping

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The seven scale degrees in a major key map to: 1→Do, 2→Re, 3→Mi, 4→Fa, 5→Sol, 6→La, 7→Ti. This table is fixed for all 12 major keys under movable-do. |
| **Rationale** | This is the established movable-do major scale. It is not in dispute. |
| **Impact** | `src/music/solfa/majorKey.ts` implements this mapping. Tests must cover all 12 major keys × 7 diatonic notes (84 cases minimum). |
| **Source** | `solfa-rules.md` §2 |

---

### D-007 — MusicXML duration type as primary duration label

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The conversion engine uses the MusicXML `<type>` element (whole / half / quarter / eighth / 16th / 32nd) as the primary note duration label. `<duration>` (divisions-relative integer) is used together with `<divisions>` for beat-grid placement. A single `<dot/>` multiplies duration by 1.5; double dots by 1.75. |
| **Rationale** | `<type>` gives a human-readable, notation-consistent duration label. `<duration>` is a performance-time quantity useful for scheduling but not for display labels. |
| **Impact** | `src/music/rhythm/duration.ts` implements this. `<divisions>` must be read from measure attributes before interpreting any `<duration>` values. |
| **Source** | `solfa-rules.md` §6 |
| **Amended** | 2026-11-11 — `durationTicks` (the MusicXML `<duration>` integer) is the authoritative timing of every note and rest; `durationType` and `dotCount` are written-notation attributes only. When `<type>` is absent it is inferred exactly from the ticks. See D-023. Status unchanged. |

---

### D-008 — Rests are preserved and displayed

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Rests are never silently omitted. MusicXML `<note><rest/></note>` elements are preserved in the beat grid and rendered as a visible cell in the score display. |
| **Rationale** | Silently dropping rests would corrupt the rhythmic structure and mislead singers about where their notes fall. |
| **Impact** | The beat-grid builder must allocate a cell for every rest. The score view must render rest cells distinctly from note cells. |
| **Source** | `solfa-rules.md` §6 |

---

### D-009 — SATB part identification by name (positional fallback removed by D-043)

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Presentation of voices on one staff amended by D-060 (row grouping, no label change); Accepted; positional fallback removed by D-043 item 1 |
| **Decision** | Parts are identified as S/A/T/B by matching `<part-name>` and `<part-abbreviation>` case-insensitively against known identifiers (Soprano/S/Sop, Alto/A/Alt, Tenor/T/Ten, Bass/B/Bas). If names do not match, parts are assigned by position: 1→S, 2→A, 3→T, 4→B. *(Superseded by D-043 item 1: there is no positional fallback; an unmatched part stays unidentified.)* |
| **Rationale** | Most SATB scores from Sibelius, Finale or MuseScore use standard part names. Positional fallback covers scores with non-standard naming. |
| **Impact** | Implemented in `src/music/satb/identifyParts.ts`. Scores with unusual naming should show the user the detected part assignments and allow correction (future enhancement). |
| **Source** | `solfa-rules.md` §8 |

---

### D-010 — Lyric alignment: sol-fa above, lyric below, same beat cell

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Each beat cell displays the sol-fa syllable on the top line and the lyric syllable (if present) on the line below. Notes with no lyric show an empty lyric line. Multi-syllable words use hyphenation derived from MusicXML `<syllabic>` values (begin/middle → append hyphen; end/single → no hyphen). |
| **Rationale** | This is the natural reading layout for singers: they see the syllable to sing and the word it belongs to in one glance. The hyphenation rule directly reflects the MusicXML encoding. |
| **Impact** | `src/components/ScoreView/BeatCell.tsx` renders both lines. `src/music/lyrics.ts` extracts and aligns lyric data from the domain model. |
| **Source** | `solfa-rules.md` §9 |

---

### D-011 — Key changes: re-calculate syllables from point of change

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | When a MusicXML `<key>` element appears mid-score, the active key is updated and all subsequent syllable assignments use the new tonic as Do. Prior syllable assignments are not retroactively changed. |
| **Rationale** | This is the correct behaviour of movable-do. A note that was Do in the old key may become Re or Mi in the new key — that is the intended result of a key change, not an error. |
| **Impact** | The conversion engine must carry an `activeKey` state variable through the score and reset it on each key-change event. The domain model must record the key at every measure boundary. |
| **Source** | `solfa-rules.md` §10 |

---

### D-012 — Web Audio API preferred; no audio library installed yet

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The browser's native Web Audio API is the preferred audio engine. No audio library is installed. The decision to install one is explicitly deferred until it is clear the Web Audio API cannot meet the requirements without unreasonable complexity. |
| **Rationale** | The Web Audio API can handle multi-part SATB playback, tempo control, per-part gain (mute/solo), looping and lookahead scheduling without any external dependency. Installing a library now would add bundle size and RAM usage for an unconfirmed benefit. |
| **Impact** | `src/audio/` uses only browser-native Web Audio APIs. `src/audio/engine.ts` is lazy-loaded via `import()` only after the user starts playback. `setInterval`-based note triggering is prohibited; use the lookahead scheduler pattern. |
| **Source** | `tech.md` §5 |

---

### D-013 — Lazy-load heavy modules; do not import at startup

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The MusicXML parser and the audio engine are loaded via dynamic `import()` only when the user triggers the relevant action (file import or playback start). They are not in the initial bundle. |
| **Rationale** | The development machine has 8 GB RAM. A large initial bundle increases parse time, memory usage, and startup cost on mobile devices. Features not yet needed should not be loaded. |
| **Impact** | `src/import/parseMusicXml.ts` and `src/audio/engine.ts` must be in separate chunk boundaries. Vite handles this automatically with dynamic imports. |
| **Source** | `tech.md` §2; `structure.md` §Guiding Principles |
| **Amended** | 2026-11-11 — The dynamic-import specifier form is fixed by D-029. Bundled sample score XML is also kept out of the initial bundle through a dynamically loaded registry (D-027). Status unchanged. |

---

### D-015 — Print/PDF via window.print(); no PDF library

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Printing and PDF export use `window.print()` with a dedicated `@media print` CSS stylesheet. No PDF generation library is installed. If browser print-to-PDF proves insufficient, the decision must be revisited and documented here with the reason. |
| **Rationale** | `window.print()` produces a PDF on all modern browsers without any JavaScript library. It keeps the bundle lightweight and requires no additional dependency. |
| **Impact** | `src/print/PrintView.tsx` and `src/print/printStyles.css` implement this. PDF libraries (e.g. jsPDF, pdfmake) must not be added without an explicit decision entry here. |
| **Source** | `tech.md` §6; `product.md` §Printing/PDF |

---

### D-017 — Five-stage MusicXML import pipeline

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | File import is split into five discrete, separately testable stages: (1) file reading, (2) decompression (`.mxl` only), (3) XML validation, (4) structural parsing, (5) musical interpretation. Each stage is a separate module in `src/import/`. Musical interpretation (stage 5) lives in `src/music/buildScore.ts`, not in `src/import/`. |
| **Rationale** | Separating stages makes each one independently testable and replaceable. It also isolates the boundary between raw MusicXML structure and the domain model. |
| **Impact** | Errors from each stage carry a typed error class from `src/import/errors.ts` with a user-readable message. No stage may silently swallow an error or discard musical data. |
| **Source** | `tech.md` §3; `structure.md` §import |

---

### D-021 — Implicit (pickup) measures are allowed

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | `<measure implicit="yes">` is recorded as `RawMeasure.implicit` and `Measure.isImplicit`. Expected duration is E = beats × divisionsPerQuarter × 4 / beatType (integer cross-multiplication, no floats). A non-implicit measure must have a duration sum S equal to E, otherwise the import fails with `MEASURE_DURATION_MISMATCH`. An implicit measure is accepted when 0 < S ≤ E, with no error and no warning; S > E or S = 0 is `MEASURE_DURATION_MISMATCH`. `buildBeatGrid` reports a `duration_mismatch` warning rather than throwing, and `buildScore` converts any such warning into the thrown error. An implicit measure still has `beatCount` cells; cells after the last occupied beat are unoccupied. |
| **Rationale** | Pickup bars are common in choral music and a strict equality check would reject valid scores. |
| **Impact** | A short final bar that is NOT marked implicit is rejected (documented limitation). How implicit measures are displayed is not decided. |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C4 |

---

### D-022 — One voice per part; chords and multiple voices rejected

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted; amended by D-042 and by D-044 (two to four voices on one staff are separated, not rejected); chords amended by D-048 and two-staff parts by D-049 |
| **Decision** | *Amended in part by D-044: a part may hold two to four voices on one staff, and only a fifth voice is rejected. Also amended in part by D-048 (a chord tone is read unless it is one of the cases D-048 still rejects with `UNSUPPORTED_CHORD`) and D-049 (a part with two staves is read). The text below is the accepted wording.* Every part of the score model holds exactly one musical voice, with no flattening or merging. Any `<chord/>` on a note is rejected with `UNSUPPORTED_CHORD`. In a MusicXML `<part>` with one voice, any `<backup>` or `<forward>` element is rejected with `UNSUPPORTED_VOICE_STRUCTURE`. A `<part>` with exactly two voices on one staff is separated into two one-voice parts under D-042, or rejected with `UNSUPPORTED_VOICE_STRUCTURE` when that cannot be done exactly; more than two distinct `<voice>` values in a part are rejected with `UNSUPPORTED_VOICE_STRUCTURE`. The whole import fails (no partial Score) and the message (≤200 characters) names the part id/name and the measure where the problem is found. The parser (stage 4) must reject these elements rather than skip them. As defence in depth, `RawNote.isChord` and a string `voice` (normalised to `"1"` when absent) are part of `RawScore`, and `buildScore` rejects a chord or a second voice in any `RawPart`. |
| **Rationale** | Silently merging or dropping simultaneous voices would produce wrong sol-fa and wrong timing. Rejection is safer than guessing. |
| **Impact** | Shared S/A or T/B parts are separated under D-042 (which resolved U-009) when they can be rebuilt exactly, and rejected otherwise. The separation is done in `src/import/splitVoices.ts`; the planned `splitSharedPart.ts` is not used. Notes without `<duration>` (e.g. grace notes) are rejected under D-030. |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C5 |

---

### D-023 — Written duration type inferred from durationTicks; ticks authoritative

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | `durationTicks` (the MusicXML `<duration>` integer, > 0) is the authoritative timing of every note and rest, including rests and tuplets. `durationType` and `dotCount` are written-notation attributes only. All duration sums, beat placement and the measure-duration check use `durationTicks`. `inferDurationType(durationTicks, divisionsPerQuarter)` in `src/music/rhythm/duration.ts` returns `{ durationType, dotCount } \| null` using exact integer rational arithmetic (reduce by gcd and compare with the 18 reduced fractions of type × dots 0..2, which are all distinct). It returns null for non-integer or non-positive input or when there is no exact match. In `buildScore`, a recognised raw `<type>` is used as written; a raw null type is inferred (raw dotCount is ignored then); a null result throws `DURATION_UNKNOWN_TYPE` naming part id and measure number, for notes and rests alike (rests are not defaulted to `whole`); an unrecognised non-null type string throws `DURATION_UNKNOWN_TYPE`; a raw dotCount above 2 throws `DURATION_INVALID_DOT_COUNT`. Inference never changes `durationTicks`. |
| **Rationale** | Ticks are the performed timing; written type can be absent or inconsistent in real files. Exact integer arithmetic avoids floating-point error. |
| **Impact** | Known limitation: a typeless whole-measure rest whose length is not a single supported duration (e.g. 5/4) is rejected. Extends D-007. **Amended by D-069 (2026-11-23):** such a rest is accepted when it is written `<rest measure="yes"/>` and its length equals its measure; without `measure="yes"` it is still rejected. |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C2, C3 |

---

### D-024 — A time signature is exactly one of simple or compound

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | `classifyTimeSignature(ts)` in `src/music/rhythm/timeSignature.ts` evaluates two independent predicates: simple when beatType < 8 OR beats % 3 ≠ 0; compound when beatType ≥ 8 AND beats % 3 = 0. The exported pure helper `resolveClassification(isSimple, isCompound)` throws `InvalidTimeSignatureError` when both are true or neither is true. `buildBeatGrid` also throws `InvalidTimeSignatureError` for beats < 1 or beatType not a power of two in 1..64. Beat count is `beats` for simple time and `beats / 3` for compound time. |
| **Rationale** | A single, testable rule prevents a time signature from being treated as both. |
| **Impact** | `InvalidTimeSignatureError extends ImportError` with code `TIME_SIG_INVALID`. Refines D-020 (which stays Proposed). |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C7 |

---

### D-025 — Divisions are per part, per measure; no score-wide value

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | There is no score-wide divisions value. `Measure.divisionsPerQuarter` (positive integer) is the divisions value in force for that part at that measure, carried forward per part and never shared between parts. If a part reaches its first measure containing events with no divisions declared, the import fails with `ImportError` code `SCORE_BUILD_ERROR`; the value is not guessed. |
| **Rationale** | MusicXML declares divisions per part and may change them mid-part. A shared or guessed value would mis-time notes. |
| **Impact** | Beat-grid and duration code receives `divisionsPerQuarter` explicitly. Clarifies D-007. |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C1 |

---

### D-026 — Test environments and the happy-dom dependency

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | The Vitest default environment is `node`. Tests of modules that use browser APIs (DOMParser etc.) select `happy-dom` per file with a `// @vitest-environment happy-dom` header comment. `happy-dom` is an approved devDependency, installed with an exact pin (`--save-exact`). Tests import vitest APIs explicitly (`tsconfig.app.json` has `types: ["vite/client"]` and no globals). The Vitest version and the exact happy-dom pin are decided in D-031. Only `src/import/` modules may use browser-native APIs (DOMParser, DecompressionStream, File); `src/music/` is free of React and DOM. |
| **Rationale** | A node default keeps tests light for the 8 GB constraint; a DOM environment is paid for only by files that need it. |
| **Impact** | Vitest 5.1.0 and happy-dom 21.0.4 were installed in task 1.1 on 2026-11-12; the installation record is on D-031. The test runner choice is D-031 (formerly U-016). |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C8 |

---

### D-027 — Sample scores: simple, chord-free, single-voice, licence-documented

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | Bundled samples are simple SATB: four separate parts, one voice per part, no chords, no `<backup>`/`<forward>`, no implicit/pickup measures, at least 8 measures, at least one key and one time signature, lyrics present, `<type>` present on notes. Only public-domain, permissively licensed, or hand-encoded original encodings are used. Provenance (title, composer/author, arranger/encoder, source URL if any, licence or public-domain basis for the specific encoding, retrieval date) is documented in `src/import/samples/SOURCES.md`. A tiny static `src/import/samples/catalogue.ts` exposes names and display names for the UI list. XML content lives in `src/import/samples/index.ts` (Vite `?raw` imports), loaded only through a dynamic `import()` inside `loadSampleScore`. |
| **Rationale** | Samples must pass the first-implementation import limits (D-022) and must not bloat the initial bundle (D-013). |
| **Impact** | Sample XML is not in the initial bundle. Sample provenance summary (2026-11-13): two original compositions with original lyrics, hand-encoded for Solfa Studio — `alleluia` ("Alleluia (sample)", G major, 4/4, 8 measures) and `evening-song` ("Evening Song (sample)", F major, 3/4, 8 measures). No source URL; contributed to the project as original work. Full details in `src/import/samples/SOURCES.md`. `evening-song` replaces the planned `abide-with-me`, for which no public-domain encoding could be obtained offline. |
| **Source** | User confirmation during the score-model-import pre-implementation reconciliation; contract C12 |

---

### D-028 — Domain enums are string-literal unions with const objects

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | `SatbVoice` is NOT a TypeScript `enum`. It is the string-literal union `'Soprano' \| 'Alto' \| 'Tenor' \| 'Bass'` with a same-named `as const` object, so `SatbVoice.Soprano` still works. |
| **Rationale** | `tsconfig.app.json` sets `erasableSyntaxOnly: true`, which disallows `enum`. Evidence: `tsconfig.app.json` inspected 2026-11-11. |
| **Impact** | The same form applies to any other domain enumeration. Imports of types use `import type` because `verbatimModuleSyntax` is on. |
| **Source** | `tsconfig.app.json`; contract C13, C15 |

---

### D-029 — Dynamic import specifier uses `.ts`; parser stays in its own chunk

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Accepted |
| **Decision** | `parseMusicXml.ts` is reachable only through the single dynamic `import('./parseMusicXml.ts')` in `pipeline.ts`. The specifier uses the `.ts` extension because `tsconfig.app.json` sets `allowImportingTsExtensions: true` and `moduleResolution: "bundler"` (this replaces the earlier `.js` snippet). Any third-party parser library is imported only inside `parseMusicXml.ts`. The stub's parameter is named `_xml` because `noUnusedParameters` is on. |
| **Rationale** | A static-string dynamic import lets Vite split the parser into its own chunk (D-013). |
| **Impact** | Task 8 verifies in the production build output (`dist/assets`) that neither the parser nor any parser library is in the entry chunk. |
| **Source** | `tsconfig.app.json`; contract C11 |

---

### D-030 — Grace notes and notes without `<duration>`

| Field | |
|---|---|
| **Date** | 2026-11-12 |
| **Status** | Accepted; grace-note part amended by D-046 |
| **Decision** | *Amended in part by D-046: a grace note (`<grace/>`) is no longer rejected; it is left out and counted, and a cue note is read as a rest. A note without `<duration>` is still rejected. The text below is the original wording.* Grace notes, and any note or rest lacking a MusicXML `<duration>`, are unsupported in the first implementation. They are detected and rejected for the whole import (no partial Score) with the typed `ImportError` code `UNSUPPORTED_NOTE_DURATION` (a new code; `ImportErrorCode` then had 22 codes, and D-033 adds a 23rd, `UNSUPPORTED_NOTATION`: FILE_UNSUPPORTED_EXTENSION, FILE_EMPTY, FILE_TOO_LARGE, MXL_INVALID_ZIP, MXL_MISSING_CONTAINER, MXL_NO_ROOTFILE, MXL_ROOTFILE_NOT_FOUND, XML_MALFORMED, XML_NOT_MUSICXML, XML_TIMEWISE_UNSUPPORTED, DURATION_UNKNOWN_TYPE, DURATION_INVALID_DOT_COUNT, TIME_SIG_INVALID, SAMPLE_NOT_FOUND, SCORE_BUILD_ERROR, MEASURE_DURATION_MISMATCH, PARSER_NOT_IMPLEMENTED, PARSER_LOAD_FAILED, UNSUPPORTED_CHORD, UNSUPPORTED_VOICE_STRUCTURE, UNSUPPORTED_NOTE_DURATION, INTERNAL_ERROR). Detection happens in the parser (stage 4), with a `buildScore` defence that rejects a RawNote/RawRest whose `duration` is not a positive integer. The message (≤200 characters) names the part and the first offending measure. Such notes are never silently omitted, never given an invented duration and never mis-timed. |
| **Rationale** | Avoids mis-timing or dropping notes, and keeps the first implementation to one voice and plain durations. |
| **Impact** | Future grace-note support is out of scope for the current implementation. Task 7.1's decision gates, task 1.2 (U-013, satisfied by D-032) and the U-019 specification issues (resolved by D-033), are both satisfied. |
| **Source** | User confirmation; resolves former U-018. Extends D-022. |

---

### D-031 — Test runner: Vitest 5.1.0, exact pin

| Field | |
|---|---|
| **Date** | 2026-11-12 |
| **Status** | Accepted |
| **Decision** | The test runner is Vitest, version `5.1.0`, pinned exactly (no `^` or `~`). `happy-dom` is pinned exactly at `21.0.4`. The earlier "Vitest ^3.0.0" and "Vitest 4.x, unverified" statements are superseded. |
| **Rationale** | Evidence from npm registry metadata for vitest@5.1.0, checked 2026-11-12: `peerDependencies.vite` = "^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0" (installed Vite 8.3.7); `engines.node` = "^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0" (installed Node v24.21.0); optional peer `@types/node` "^22.0.0 \|\| >=24.0.0" (project ^24.19.2); `happy-dom` is an optional peer. happy-dom 21.0.4: `engines.node` >=20.0.0 (metadata checked 2026-11-12). |
| **Impact** | Installed in task 1.1 on 2026-11-12 (see the Installation record below). Before installing, task 1.1 re-verified the registry metadata and the installed Node and Vite versions, and would have stopped and reported a blocker if compatibility could not be established; no substitute version was used. The test-environment approach of D-026 applies (node default, per-file happy-dom). The Installation record below was appended by task 1.1. |
| **Source** | User confirmation; resolves former U-016; registry evidence above. |
| **Installation record** | 2026-11-12, task 1.1. Pre-install re-check: `node --version` = v24.21.0; `node_modules/vite/package.json` version = 8.3.7; pnpm 12.6.0; `pnpm view vitest@5.1.0 peerDependencies engines --json` returned `peerDependencies.vite` = "^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0" (includes 8.3.7), `engines.node` = "^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0" (includes v24.21.0), `@types/node` "^22.0.0 \|\| >=24.0.0", `happy-dom` "*"; `pnpm view happy-dom@21.0.4 engines --json` returned `node` ">=20.0.0" (includes v24.21.0). All checks passed. Installed with `pnpm add -D --save-exact vitest@5.1.0 happy-dom@21.0.4` (+23 packages). Installed versions read from `node_modules/vitest/package.json` = 5.1.0 and `node_modules/happy-dom/package.json` = 21.0.4; `package.json` holds `"vitest": "5.1.0"` and `"happy-dom": "21.0.4"` (no `^`/`~`). Peer-warning outcome: no unmet-peer-dependency warning (for `vite` or any other package); the only pnpm warnings were registry network timeouts/slow requests, retried successfully. `pnpm exec vitest --version` = `vitest/5.1.0 win32-x64 node-v24.21.0`. Config: `vite.config.ts` uses `defineConfig` from `vitest/config` with `test.environment: 'node'` and `test.include: ['src/**/*.test.ts']`, no globals; scripts `test` = `vitest --run`, `test:watch` = `vitest`. Justification for happy-dom (Req 16.5): `DOMParser` is unavailable in the `node` environment; DOM-dependent test files opt in per file (D-026). |

---

### D-032 — MusicXML parsing strategy: custom targeted parser on native DOMParser (Option B)

| Field | |
|---|---|
| **Date** | 2026-11-13 |
| **Status** | Accepted |
| **Decision** | `src/import/parseMusicXml.ts` will be a custom, targeted TypeScript parser built on the browser's native `DOMParser` (Option B). No third-party MusicXML parser library is adopted and none is to be installed. The parser walks the document by targeted traversal using direct-child iteration only (`children` / `childNodes` of a known parent, filtered by `localName`). Broad descendant searches such as `getElementsByTagName`, `getElementsByTagNameNS`, `querySelector` and `querySelectorAll` are not to be used to locate musical content, so that an element nested in an unexpected place is never mistaken for a structural one. The parser is isolated from React and stays in `src/import/`, where browser-native APIs are permitted (D-004 amended, D-026). It remains reachable only through the single dynamic `import('./parseMusicXml.ts')` in `pipeline.ts` (D-013, D-029), so it stays in its own chunk outside the entry bundle. Its contract is unchanged: `parseMusicXml(xml: string): RawScore` as a named export, producing a JSON-serialisable `RawScore`, and rejecting (not skipping) `<chord/>`, more than one distinct `<voice>`, `<backup>`, `<forward>`, `<grace/>` and any note or rest without `<duration>`, using the existing codes `UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE` and `UNSUPPORTED_NOTE_DURATION` (D-022, D-030). Handled elements (Req 5.3): `<score-partwise>`, `<part-list>`, `<score-part>` (`<part-name>`, `<part-abbreviation>`), `<part>`, `<measure>` (including `implicit`), `<attributes>` (`<divisions>`, `<key>` with `<fifths>` and `<mode>`, `<time>` with `<beats>` and `<beat-type>`), `<note>` (`<pitch>`, `<rest>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<voice>`, `<lyric>`, `<chord>`, `<grace>`), and `<backup>` / `<forward>` (detected for rejection only). Other child elements that carry no information the domain model needs are skipped child by child (Req 6.8), never by skipping a parent. Before the parser is accepted, automated tests (Req 17.13, task 9.7) must be supplemented by real-browser smoke testing: the two bundled sample scores and at least one real-world export must be imported in an actual browser engine, not only in happy-dom. Automated tests alone do not suffice for acceptance, because happy-dom may differ from real browsers in namespace, `DOCTYPE` and `parsererror` handling. |
| **Rationale** | The requirements are rejection-driven. D-022 and D-030 require the whole import to fail with a specific code and a message naming the part and the first offending measure, which a library adapter could not provide without walking the full tree itself. No library was verified as suitable: the registry and package pages could not be reached from the review environment, so versions, licences, dependency trees and bundle sizes were not confirmed, and the one candidate whose licence appeared in search results (`musicxml-interfaces`) was listed as AGPL-3.0 and had not been published for about three years. The dependency rule (`tech.md` §2 and §8) requires a written justification for every package, and none could be given. `DOMParser` is already used by stage 3, so it adds no bundle weight, and the design already describes this approach. Costs accepted: more code and tests to write and maintain; a second parse of the document, because stage 3 and stage 4 each parse the string (acceptable for typical score sizes, and stage 3's 10 MB budget bounds the worst case); and edge-case risk against real-world exports, which D-033 (formerly U-019) and the real-browser smoke test address. |
| **Impact** | No dependency is added, so `package.json` and the lockfile are unchanged by this decision. Bundle-size statement (Req 5.1(d)): the decision does not increase the initial bundle, and the parser code lives only in the lazy chunk, which task 8 must verify in `dist/assets`. This entry satisfies the decision-recording part of task 1.2. It does not authorise implementation of task 7.1, any package installation or any change to application source; `parseMusicXml.ts` stays the stub defined in Req 5.4. The specification issues formerly recorded in U-019 are resolved by D-033. |
| **Source** | User approval, 2026-11-13, of the U-013 decision brief; resolves former U-013. Extends D-017, D-022, D-029 and D-030. |

---

### D-033 — Parser and RawScore specification rules (resolves U-019)

| Field | |
|---|---|
| **Date** | 2026-11-13 |
| **Status** | Accepted; items 1 and 7 amended by D-042 (positions from the MusicXML cursor); items 1 and 6 amended by D-043; item 7 amended by D-044 (unwritten time); item 5 amended by D-049 (two staves) |
| **Decision** | *Item 7 is amended in part by D-044: on a shared staff, hidden rests, gaps, absent voices and unequal lengths are no longer rejection categories. The text below is the accepted wording.* Resolves the nine parser and `RawScore` specification gaps formerly recorded as U-019. All rejections fail the whole import with no partial `RawScore` or `Score`, using a message of at most 200 characters that names the part (id or name) and the measure number. One new `ImportError` code is added, `UNSUPPORTED_NOTATION`, so `ImportErrorCode` has 23 codes. (1) **Attribute ordering.** The position of a `<key>` or `<time>` is the MusicXML cursor position where it is written (amended by D-042): ticks from the start of the measure, moved by notes, `<backup>` and `<forward>`, not the number of notes before it in the file. `RawKey` and `RawTime` record `eventIndex`, the number of the part's notes and rests that start before that position, so a `<key>` at tick 0 (including one written after a `<backup>` to the start of the measure) has `eventIndex` 0 and applies from the start of its measure. A `<key>` at a later tick with none of the part's notes or rests at or after it (written after the last event) applies from the next measure (Req 8.3); one with notes or rests after it is rejected with `UNSUPPORTED_NOTATION` unless it restates the key in force (same fifths and mode), which is accepted (D-043 item 2). In a part written in order, `eventIndex` equals the number of notes and rests before the element in the file. A `<time>` at a tick after 0 is rejected with `UNSUPPORTED_NOTATION`, because it would change the meter mid-measure. A `<divisions>` at a tick after 0 is rejected with `UNSUPPORTED_NOTATION`; at tick 0 after notes of the same measure were already read (after a `<backup>`), it is accepted only when it restates the value already in force, because a new value would make the measure mix units, and is otherwise rejected with `UNSUPPORTED_NOTATION`. When a measure holds several values of the same kind at its start, the last one in document order is used. (2) **Measure numbers.** `RawMeasure.number` and `Measure.number` are strings holding the original `number` attribute verbatim, including non-numeric values such as `"X1"`. A missing or empty attribute is recorded as `#` followed by the measure's 1-based position in its part (for example `"#3"`), so messages stay unambiguous; no numeric value is invented. (3) **Key signatures.** Only traditional keys are supported: a `<key>` must contain `<fifths>` with an integer from −7 to +7. A nontraditional key (`<key-step>` / `<key-alter>` without `<fifths>`) or an out-of-range or non-integer `<fifths>` is rejected with `UNSUPPORTED_NOTATION`. `<cancel>` is ignored. A `<mode>` other than `major` or `minor` is recorded verbatim in `RawKey.mode` and becomes `"unknown"` in the domain model. (4) **Unpitched notes.** A `<note>` containing `<unpitched>`, or one with none of `<pitch>`, `<rest>` or `<unpitched>`, is rejected with `UNSUPPORTED_NOTATION`. (5) **Staves.** One staff per part is supported. A `<staves>` value greater than 1, or a `<staff>` value other than 1 on a note, is rejected with `UNSUPPORTED_NOTATION`. *(Amended by D-049, which supersedes this one-staff restriction: a part may declare up to two staves and a note may sit on staff 1 or 2; more than two staves, a staff outside the declared range and a change of `<staves>` are still rejected with `UNSUPPORTED_NOTATION`.)* (6) **Lyrics.** A `<lyric>` is recorded only when it contains at least one non-empty `<text>`. Several `<text>` segments are joined in order with the text of the `<elision>` element between them, or `‿` (U+203F) when that element is empty or absent. `syllabic` is taken from the last `<syllabic>` in the lyric (it governs the trailing hyphen) and defaults to `"single"`. The verse is the `number` attribute when it is a positive integer and 1 when absent (the `name` attribute is not read); two or more lyrics with the same verse on one note are rejected with `UNSUPPORTED_NOTATION` (D-043 item 5); any other `number` value is rejected with `UNSUPPORTED_NOTATION`. A lyric with no `<text>` (only `<extend/>`, `<laughing/>` or `<humming/>`) is not a syllable and is not recorded; melisma display stays unresolved (U-010). (7) **Precedence within a part.** Each part is validated in a single pass in document order, and the first offending element is reported. The checks that need the whole part (D-042) run after that pass, one category at a time across the whole part, in this order: a `<backup>` or `<forward>` in a part that turns out to have one voice (the first measure with one is reported); hidden notes or rests in a part with two voices (the first in document order is reported); then the timing of each voice, measure by measure (a gap, an overlap, a voice missing from a measure, or voices of different lengths). The first category that fails is reported, so a later category is reached only when every earlier one passes for the whole part: for example, a hidden rest in measure 5 is reported before a gap in measure 2. Any error found during the document-order pass, even in a later measure (a third voice is detected there), is reported before all of these. Each voice's measure length against its time signature is checked afterwards, by the score builder. (8) **Precedence across parts.** Parts are processed in `<part-list>` order (the `<score-part>` order), which is also the order of `RawScore.parts`, and the first offending part is reported. A `<part>` with no matching `<score-part>`, or a `<score-part>` with no `<part>`, is rejected with `XML_NOT_MUSICXML`. (9) **Title.** `RawScore.title` is the trimmed text of `<work><work-title>`, else the trimmed text of `<movement-title>`, else `null`; an empty or whitespace-only value counts as absent. A missing title never fails the import, and `<credit-words>` is not used. |
| **Rationale** | Items 1 to 3, 7 and 8 follow the direction the user gave when U-019 was opened. The remaining items take the most conservative choice that keeps timing and sol-fa correct, consistent with D-022 and D-030: reject what cannot be represented faithfully rather than guess. Elided lyrics are joined rather than rejected because they are common in hymn texts. Work title is preferred because it names the piece; movement title is the usual fallback written by notation software for single-movement scores. |
| **Impact** | Unblocks task 7.1. Amends the `RawScore` and `Measure` types in `design.md` §7 and the domain model (measure numbers become strings; `RawKey` and `RawTime` gain `eventIndex`), the error-code set (task 2.1), the parser (task 7.1) and the Score Builder (task 6.6). Where `requirements.md` or `design.md` say 22 codes or describe numeric measure numbers, this entry takes precedence. Recorded by the agent under the 2026-11-13 execution directive that delegates routine specification decisions; the user may override any item. |
| **Source** | Resolves U-019 (opened 2026-11-13). Extends D-022, D-023, D-030 and D-032. |
| **Amended** | 2026-11-14, after independent review. (a) A `<transpose>` with a non-zero or non-numeric `<chromatic>` or `<diatonic>` is rejected with `UNSUPPORTED_NOTATION`, because MusicXML pitches are sounding pitch while `<key>` is written, so a transposed part would give wrong sol-fa; an octave-only transpose is accepted. (b) Cue notes (`<cue/>`) are rejected with `UNSUPPORTED_NOTATION`. (c) `<staves>` below 1 is rejected like `<staves>` above 1. (d) `RawKey.mode` stays verbatim, but the conversion to the domain model trims it and compares case-insensitively, so `Minor` becomes `minor`. (e) Precedence detail: within one `<note>` the checks run in a fixed order (grace, chord, cue, unpitched, duration, staff, voice, pitch) rather than child order; part-list mismatches are reported before any musical error; parser errors in any part are reported before Score Builder errors. (f) A failed load of the sample registry chunk is reported with `PARSER_LOAD_FAILED` and a sample-specific message, since both are failures to load a lazy chunk with the same remedy. |

---

### D-034 — Sol-fa engine output and keys without a mode

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted; the display of a key without a mode amended by D-060 (conversion unchanged) |
| **Decision** | The movable-do engine (`src/music/solfa/`, entry point `convert.ts`) returns a display-neutral result per pitched note: the scale degree 1–7 relative to the active key's tonic and the chromatic alteration in semitones relative to that diatonic degree (0 for a diatonic note). It does not return display strings, so display spelling is applied only by the display layer: Sol for the fifth degree (D-035, formerly U-001), while the lowered chromatic syllables (U-002) stay undecided. A key whose mode is `minor` yields an `unsupported` result with reason `minor-key` until U-003 is resolved. A key whose mode is `unknown` (MusicXML `<mode>` absent or not major/minor) is converted as major, and the result is flagged `modeAssumed: true` so the display can say so. A pitch with a fractional `alter` (microtone) yields `unsupported` with reason `microtonal`. |
| **Rationale** | Many exporters omit `<mode>` for major keys, so refusing them would block most real files, while flagging keeps the assumption visible. Degree-based output lets the confirmed logic (D-005, D-006, D-011) ship and be tested without pre-empting unresolved spelling decisions. |
| **Impact** | Any display of converted sol-fa MUST show a visible notice when `modeAssumed` is true, so a minor piece without `<mode>` is never silently presented as major. The display layer applies the solfa-rules §3 enharmonic rule (Mi♯ and Ti♯ shown as Fa and Do; likewise Fa♭ and Do♭ as Mi and Ti) because the engine reports letter-based degrees. `syllables.ts` holds the diatonic display strings with Sol (D-035); `chromatic.ts` and `minorKey.ts` remain blocked (U-002, U-003). Tests cover all 15 key signatures (fifths −7..+7) × 7 diatonic degrees, chromatic alterations, key changes and the unsupported cases. |
| **Source** | Agent decision under the 2026-11-13 execution directive; extends D-005, D-006, D-011 and D-018. The user may override. |

---

### D-035 — Sol-fa fifth-degree spelling: Sol

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | The fifth scale degree is displayed as **Sol**. "So" is not used anywhere in the interface, printed output or tests. The seven diatonic display syllables are therefore Do, Re, Mi, Fa, Sol, La, Ti (D-005). |
| **Rationale** | Confirmed by the user. Sol is the international spelling and matches D-005 and D-006. |
| **Impact** | Resolves U-001. The diatonic syllable table in `src/music/solfa/syllables.ts` uses Sol; display code and tests must use that table rather than literal strings. Chromatic syllables (U-002), minor keys (U-003) and the other display conventions stay unresolved. |
| **Source** | User decision, 2026-11-14; resolves U-001. |

---

### D-036 — Playback rules for the first implementation

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Amended** | Item 6: choosing a part with "My part" now isolates it, and only practice links use the 0.25 mix (D-098). Status unchanged. |
| **Status** | Accepted; a notice for repeats added by D-043 item 3; item 2 (repeats are not expanded) superseded by D-062, which plays repeats, endings and navigation; item 6 (mute) amended by D-063: Mute is removed and Solo is a multi-select |
| **Decision** | (1) **Tempo** is set in beats per minute of the displayed beat (the beat-grid cell: the `beat-type` note in simple time, the dotted `beat-type × 3` group in compound time), from 30 to 240, default 80. The score's own tempo markings are not read yet. (2) **Timing** comes only from `durationTicks` and each measure's `divisionsPerQuarter` and time signature; repeats are not expanded (written order, as displayed); a notice says so when the score has repeat signs or alternate endings (D-043 item 3). *(Superseded by D-062: playback follows repeat signs, endings, D.C., D.S., Fine and To Coda/Coda; the notice now says what is followed.)* (3) **Ties:** a note with `tieStart` joined to following notes of the same pitch with `tieStop` sounds once, for the summed duration, and is not re-articulated (solfa-rules §6). A note with `tieStop` continues a tie only when the event just before it in the same part (across barlines) is a `tieStart` note of the same pitch; after a rest, unresolved time (D-044), an untied note or a different pitch it is sounded again. The score view shows its "tied" indicator by the same rule, from the shared `src/music/ties.ts` (clarified 2026-11-16, so display and playback cannot disagree). (4) **Pitch** is the sounding MusicXML pitch in 12-tone equal temperament, A4 = 440 Hz. (5) **Sound:** until U-014 is resolved, each part uses a simple oscillator voice with a short attack and release, labelled in code as a placeholder; no samples or soundfonts. Fermatas are not extended (U-007). (6) **Mix:** each part has mute and solo. When any part is soloed, only soloed parts sound; otherwise all unmuted parts sound. "My part" practice plays the chosen part at full level and the other parts at one quarter of full gain. (7) **Looping** repeats a contiguous range of whole measures. (8) **Highlighting:** the display follows the beat cell currently sounding, updated once per beat, not every animation frame. (9) **Loading:** the audio engine is created only when the user first presses Play (D-013) and the AudioContext is resumed from that user gesture. |
| **Rationale** | These follow the project's accepted rules (D-012, D-013, tech.md §5, solfa-rules §6) and fill the remaining routine gaps conservatively without deciding U-014 or U-007. |
| **Impact** | Implemented in `src/audio/` and the playback controls. A later decision on U-014 replaces only the synthesiser module. |
| **Source** | Agent decision under the implementation mandate (`implementation-manifesto.md`); the user may override. |

---

### D-037 — Transposition and printing rules

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | (1) **Transposition** shifts the whole score by −6 to +6 semitones (default 0). It is applied to the `Score` by `src/music/transpose.ts`: every pitch moves by one diatonic interval (letter steps plus semitones) and every key signature moves by the matching number of fifths. Sol-fa syllables are therefore unchanged (movable do, D-005), while the key label (`Do = X`), letter-name fallbacks and playback pitch change. (2) **Target key spelling:** of the two enharmonic choices for the first key of the score, the one with fewer sharps or flats is used; when both have six (F♯/G♭ major, D♯/E♭ minor), sharps are used when transposing up and flats when transposing down. The same interval is applied to every later key; if any key would then need more than seven sharps or flats, the other enharmonic interval is used, and if neither fits, that transposition is not offered. (3) **Printing** uses `window.print()` with a print stylesheet (D-015): the import panel and playback controls are hidden, the title, key (`Do = X`, with the transposition noted), time signature and the parts chosen for printing (all parts or one part) are shown in black and white with measures kept whole across page breaks. |
| **Rationale** | Transposing the written notes keeps every display and playback path consistent and makes "syllables unchanged" a testable property. Fewer accidentals is the usual engraving convention; the six-accidental tie-break is arbitrary but predictable. |
| **Impact** | Playback uses the transposed score (the timeline's own transposition parameter stays at 0). Print output contains no colour-only meaning. |
| **Source** | Agent decision under the implementation mandate; the user may override. |

---

### D-038 — Offline support with a dependency-free service worker (supersedes D-014)

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | Offline support uses a hand-written service worker generated at build time by a small Vite plugin kept in the repository (`build/serviceWorkerPlugin.ts`), not `vite-plugin-pwa`. After `vite build`, the plugin lists every emitted file (including lazily loaded chunks such as the parser, the sample registry and the audio engine, and the files copied from `public/`), derives a cache version from their contents and writes `sw.js`. The worker precaches those files on install, serves them cache-first, answers navigations with the cached app shell, deletes old caches on activation, and passes every other request to the network without caching it. A new version takes over on the next load; the app shows a notice that an update is ready. The worker is registered only in production builds. A web app manifest (`public/manifest.webmanifest`) and an app icon make the app installable. Imported score files are never cached: they are read from the user's device and never fetched. |
| **Rationale** | Meets the offline requirement with about one hundred lines and no new dependency, keeping the build lean for an 8 GB machine; `vite-plugin-pwa` (with Workbox) is far larger than needed. Precaching the lazy chunks fixes the limitation recorded for D-013 and D-027. |
| **Impact** | D-014 (Proposed) is superseded. Offline behaviour is verified against the real production build once dependencies install. |
| **Source** | Agent decision under the implementation mandate; the user may override. |

---

### D-039 — Sharing without a server (resolves U-015)

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | (1) **Share the score file:** a "Share score" action offers the score the user loaded, unchanged (the original file bytes, or the sample's MusicXML as a `.musicxml` file), through the system share sheet (`navigator.share` with files) where the browser supports sharing files, and otherwise as a download. The recipient imports it in their own copy of Solfa Studio. (2) **Practice links:** for bundled samples only, "Copy link" copies a URL whose fragment holds the sample name and view settings (transposition shift and "my part"), for example `#sample=alleluia&shift=2&part=Alto`; opening it loads that sample with those settings. (3) **Never in URLs:** the content of a user's own score is never put in a URL, a query string or any network request. |
| **Rationale** | The privacy architecture (D-001) rules out uploads. Encoding user scores in URLs would put unpublished music into browser history, chat previews and server logs of whatever service carries the link, and long URLs break in many apps. Sharing the file the user already holds is private, works offline and keeps the original quality. |
| **Impact** | Resolves U-015. Links for user scores are out of scope for V1. |
| **Source** | Agent decision under the implementation mandate at the user's request to choose the safest practical V1 behaviour; the user may override. |

---

### D-040 — Property-based testing library: fast-check 4.10.2, exact pin

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | Property-based tests (score-model-import Req 18.7, tasks 10.1–10.8) use `fast-check`, version `4.10.2`, pinned exactly as a dev dependency. Property tests run under Vitest with the project's normal `pnpm test` and report the failing seed and path on failure (fast-check's default). |
| **Rationale** | Native TypeScript types, no Vitest plugin needed, shrinking and reproducible seeds. Registry metadata checked 2026-11-14 with `npm view fast-check@4.10.2 license engines dependencies`: licence MIT, `engines.node` ">=12.17.0" (project Node v22.23.4), one runtime dependency `pure-rand` ^8.0.0. `npm view fast-check version` returned 4.10.2 as the latest release. Dev-only, so no bundle impact. |
| **Impact** | Completes task 1.3 of score-model-import. Installed with `pnpm add -D --save-exact fast-check` (+2 packages: fast-check 4.10.2 and pure-rand); `package.json` holds `"fast-check": "4.10.2"` with no `^`/`~`. |
| **Source** | Release-gate runbook (implementation-manifesto §6 step 1); design.md "PBT library" note. |

---

### D-041 — Guided PDF conversion (Phase 1 of PDF import)

| Field | |
|---|---|
| **Date** | 2026-11-14 |
| **Status** | Accepted |
| **Decision** | Solfa Studio does not read PDF sheet music. Stage 1 (`readFile.ts`) recognises a PDF by its `.pdf` extension (any letter case) or, for a file without a supported extension, by the MIME type `application/pdf`. It rejects the file with a new `ImportError` code, `FILE_PDF_NOT_SUPPORTED`, before any size check and without reading the file's content. The error box shows the PDF message, a next step naming Audiveris, four numbered steps (open the PDF in Audiveris on your computer; check and correct the recognition there; export MusicXML; import the exported `.musicxml`, `.xml` or `.mxl` file), notes that recognition mistakes can remain, that two parts sharing a staff import only when each has a note or rest for every beat and are then shown without SATB names (amended for D-042), and that the PDF is not uploaded or read, plus a link to the official releases page `https://github.com/Audiveris/audiveris/releases`. The file picker's `accept` list includes `.pdf` and `application/pdf` so that pickers which enforce it still let a user reach this guidance. `ImportErrorCode` now has 24 codes (extends the count given in D-033). |
| **Rationale** | Phase 1 of the PDF-import feasibility study, approved by the project owner. In-app recognition would need a server (ruled out by D-001) or a large in-browser model, and recognised hymn scores usually put two parts on one staff, which V1 rejected at the time (D-022, U-009; D-042 now separates them when each voice fills every measure). The Audiveris README warns about look-alike sites, so the guidance links to its official GitHub releases page. |
| **Impact** | Only stage 1, the import state guidance and the error box change. MusicXML and `.mxl` reading, parsing and validation are unchanged, as are D-001, D-022, D-033, D-036 and U-009. A failed PDF selection keeps the score already shown, like every other import failure. No dependency, OMR engine, network request or upload is added. |
| **Source** | Project owner authorisation of Phase 1, 2026-11-14. |

---

### D-042 — Two voices on one staff are separated into two parts (resolves U-009; amends D-022)

| Field | |
|---|---|
| **Date** | 2026-11-15 |
| **Status** | Accepted; the one-sided-lyrics notice removed by D-061 and the shared-staff presentation amended by D-060; one shared whole-measure rest allowed by D-043 item 4; extended to four voices, with implied rests and unresolved time instead of rejection, by D-044; chord and second-staff wording amended by D-048 and D-049 |
| **Decision** | *Superseded in part by D-044: up to four voices; gaps, absent voices, unequal lengths and hidden rests are no longer rejected but become implied rests or unresolved time; labels go beyond `b`. The rules below are the original two-voice form. Where they reject `<chord/>` or a second staff (`<staves>` > 1), D-048 (chords) and D-049 (two staves) now apply.* (1) **Supported case.** A MusicXML `<part>` with one staff and exactly two voices is separated during parsing into two single-voice parts. The parser keeps a cursor per measure: each note advances it by its `<duration>`, `<backup>` moves it back and `<forward>` moves it on; each note, rest, `<key>` and `<time>` records the tick where it is written. `src/import/splitVoices.ts` then rebuilds each voice in time order from those positions, so the order in which the file writes the voices does not matter, and places each `<key>` and `<time>` by its tick (D-033 item 1): an element at tick 0, including one written after a `<backup>` to the start of the measure, applies from the start of that measure in both voices. Divisions may change between measures; each measure's notes and cursor moves use that measure's value. (2) **Strict rules.** The import fails with `UNSUPPORTED_VOICE_STRUCTURE`, naming the part and the measure where the problem is found, when: a part has a third voice; a `<backup>` or `<forward>` has no positive whole-number duration; a `<backup>` moves before the start of the measure; a voice has a gap with no note or rest (for example a hidden rest written as `<forward>`, a voice entering late, or a unison written once for both voices); notes or rests in one voice overlap; one voice has no events in a measure where the other has some (including divisi for only part of the piece), except a single written whole-measure rest under D-043 item 4; or the two voices have different lengths in a measure (pickups included). A hidden note or rest (`print-object="no"`) in a part with two voices fails with `UNSUPPORTED_NOTATION`, because a hidden rest usually stands for notes written in the other voice and its meaning cannot be known. A second staff (`<staves>` > 1, `<staff>` ≠ 1 on a note, or on a `<forward>`) is rejected with `UNSUPPORTED_NOTATION`, and `<chord/>` with `UNSUPPORTED_CHORD`. Each voice's measure length is then validated against the time signature exactly as for any part. Nothing is merged, dropped, moved or invented. (3) **One-voice parts are unchanged.** In a `<part>` with one voice, any `<backup>` or `<forward>` is still rejected with `UNSUPPORTED_VOICE_STRUCTURE` (D-022). Hidden notes and rests in a one-voice part are imported as ordinary notes and rests, as before; this is a known limitation. (4) **Output.** The two parts get ids `<part id>~1` and `<part id>~2`, keep the source part's name, and carry provenance (`RawPart.voiceSplit`, `Part.split`: source id, source position, MusicXML voice value, order). Order is numeric voice order when both voice values are whole numbers, otherwise first appearance; it only keeps the output stable. Pitches, durations, onsets, rests, ties, accidentals, keys, meters, lyrics and measure numbers stay with their own voice; lyrics are never copied from one voice to the other, and a notice says when a shared staff has lyrics on only one voice. (5) **No role guessing.** MusicXML has no per-voice role names, so split parts are never identified as Soprano, Alto, Tenor or Bass: not from the part name, voice numbers, stem directions or pitch range. There is no positional S-A-T-B fallback for any part (D-043 item 1). Split parts are shown with the label of their staff and voice (`1a`, `1b`, `2a`, `2b`) and the full name "<part name> (staff <n>), voice <v>" ("Staff <n>, voice <v>" when the part has no name), with a notice explaining why they have no SATB label. A practice link cannot name a part without an SATB voice, so choosing such a part as "my part" and copying a link leaves it out and says so. Assigning roles is open as U-020. |
| **Rationale** | Owner decision resolving U-009 for conventional closed-score SATB. Separating at parse time keeps every RawPart single-voice, so the D-022 checks in `buildScore` remain valid as defence in depth, and the score model, sol-fa engine, playback and printing are unchanged. A timeline that cannot be rebuilt exactly is rejected rather than repaired, as D-022 intended. |
| **Impact** | Amends D-022 (two voices on one staff are separated rather than rejected; `<backup>` and `<forward>` remain rejected in one-voice parts) and D-033 items 1 and 7 (positions from the cursor; whole-part checks after the document-order pass). The score-model-import requirements, design and tasks are updated to match. D-001, D-013, D-033 (one staff per part, part-list order, mid-measure rules), D-036, U-002, U-010 and U-011 are unchanged. The splitter is part of the lazily loaded parser chunk. The bundled samples give identical results. |
| **Source** | Project owner authorisation to resolve U-009, 2026-11-15. |

---

### D-043 — MusicXML compatibility follow-up: neutral labels, mid-measure keys, repeats notice, shared rests, duplicate lyric verses

| Field | |
|---|---|
| **Date** | 2026-11-15 |
| **Status** | Accepted; item 4 generalised to more than two voices by D-044 |
| **Decision** | (1) **No positional SATB fallback.** A part is Soprano, Alto, Tenor or Bass only when its `<part-name>` or `<part-abbreviation>` matches (D-009); four unmatched parts are no longer assigned S, A, T, B by order. An unidentified part keeps its own name; one with an empty or whitespace-only name is shown as "Part n" with the row label "n", where n is its position in the part-list (the two halves of a shared staff keep `na`/`nb`). Explicit role assignment is deferred to U-020. (2) **Mid-measure key changes.** A `<key>` positioned after tick 0 with any of the part's notes or rests at or after it is rejected with `UNSUPPORTED_NOTATION` ("A key change in the middle of <part>, measure <n> is not supported. Put the key change at the start of a measure."), unless it restates the key in force (same fifths and mode). A `<key>` after the last event of the measure still applies from the next measure. (3) **Repeats notice.** Measures with a `<barline>` containing `<repeat>` or `<ending>` are recorded (`RawScore.repeatMeasures`, `Score.repeatMeasures`), and the score view shows a notice that playback follows the written order and does not expand repeats or endings. Nothing else is detected: D.C., D.S., segno, coda and fine are neither played nor reported. (4) **One written rest for both voices of a shared staff.** In a part with two voices (D-042), a measure where one voice has no events is accepted only when the other voice's only event in that measure is a single rest that starts at tick 0, is not hidden, and is not in a pickup (`implicit`) measure. The rest is applied to both voices; `buildScore` then checks, for each voice, that it fills the measure exactly, so a partial rest is rejected with `MEASURE_DURATION_MISMATCH`. The voice that receives the rest records the measure (`restFromOtherVoice`), and a notice names the staff and measures. Notes are never copied; a single note, several events, a rest after a `<forward>`, hidden rests and pickups stay rejected. (5) **Several lyrics for one verse on a note.** A note with two or more lyrics that resolve to the same verse number (for example a verse and a chorus line with the same `number`, or two lyrics without a `number`) is rejected with `UNSUPPORTED_NOTATION` ("A note in <part>, measure <n> has two lyrics for verse <v>. Nothing was merged; number each lyric line."). Lyrics with different numbers, and a single lyric with only a `name`, are unchanged; multi-line lyric display stays open (U-011). |
| **Rationale** | Findings of the compatibility assessment against the W3C MusicXML specification examples and the W3C test suite (w3c-cg/musicxmlTestSuite): positional labels were wrong for a four-part score in rising pitch order (41a); mid-measure key changes gave wrong sol-fa without a warning (13e); repeats were silently played in written order (45b); a final whole rest written once for two voices was rejected although nothing else can be meant (42a); and lyric lines told apart by `name` were merged into one cell (61g). The MusicXML schema says the lyric number indicates multiple lines, though a name can be used as well. |
| **Impact** | Amends D-009 (fallback removed), D-033 items 1 and 6, D-036 (notice only; playback unchanged) and D-042 item 2 (the shared-rest exception) and item 5 (fallback wording). `Score` and `RawScore` gain `repeatMeasures`; `VoiceSplit` and `RawVoiceSplit` gain `restFromOtherVoice`. Bundled samples are named S/A/T/B, have no mid-measure keys, repeats, shared staves or duplicate lyric verses, and are unaffected. D-001 and the offline architecture are unchanged. |
| **Amendment (D-103, owner instruction)** | Two lyrics with one verse number on a note are no longer rejected. Each is kept as its own line (`line`, and the lyric `name` when present); only the same number with the same non-empty name twice on one note, or lines that cannot be matched between notes, are rejected. See D-103. |
| **Source** | Project owner decisions on the compatibility assessment, 2026-11-15. |

---

## Proposed Defaults (Confirm Before Finalising)

These entries are reasonable working assumptions but have not been verified against real choir sol-fa practice or confirmed as final.

---

### D-014 — PWA offline via vite-plugin-pwa; not installed yet

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Superseded by D-038 (2026-11-14) |
| **Decision** | Offline support will use a service worker with a cache-first strategy for static assets, generated by `vite-plugin-pwa`. The plugin is not installed yet; it is added when the offline feature is implemented. |
| **Rationale** | `vite-plugin-pwa` integrates directly with Vite's build pipeline and generates a service worker without manual configuration. It is the standard choice for Vite-based PWAs. |
| **Impact** | `public/manifest.json` and `src/pwa/registerSW.ts` are created when this feature is started. Imported scores must remain in browser storage and are never cached by the service worker. |
| **Source** | `tech.md` §6; `structure.md` §pwa |

---

### D-016 — State management: React context + useReducer initially

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Proposed |
| **Decision** | Application state (score, playback, preferences) is managed with React context and `useReducer`. No external state library is installed. If complexity grows to a point where this is unworkable, Zustand is the preferred candidate — but this requires a new decision entry. |
| **Rationale** | The application starts with a clean scaffold. React's built-in primitives are sufficient for the initial scope. Adding a library before the state shape is known would be premature. |
| **Impact** | `src/state/` stores use React context. No Zustand, Redux or MobX imports. Revisit when state interactions become difficult to reason about. |
| **Source** | `tech.md` §8; `structure.md` §state |

---

### D-018 — Raised chromatic syllables: Di Ri Fi Si Li

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Proposed. **Superseded for the compact style by D-054 (approved vocabulary: de ri fi se le / moh loh toh).** The standard style no longer exists (D-089). |
| **Decision** | Raised (sharpened) chromatic syllables are: Do♯→Di, Re♯→Ri, Fa♯→Fi, Sol♯→Si, La♯→Li. Mi♯ and Ti♯ are treated as Fa and Do respectively. |
| **Rationale** | These are the most widely documented raised chromatic syllables in English movable-do literature. |
| **Impact** | `src/music/solfa/chromatic.ts` implements this table. **Do not ship chromatic display until the lowered syllable set (U-002) is also confirmed.** |
| **Source** | `solfa-rules.md` §3 |

---

### D-019 — Octave display: neutral by default; dot notation unconfirmed

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Superseded by D-058 (was Proposed) |
| **Decision** | Sol-fa syllables are displayed without octave markers by default. The MusicXML `<octave>` value is used for audio synthesis only. Superscript/subscript dot notation for high/low octaves is not implemented until confirmed. |
| **Rationale** | Most printed choir sol-fa sheets do not mark octaves explicitly for voices that stay within a single octave range. Dot notation adds visual complexity and its convention varies. |
| **Impact** | The audio engine receives octave data for correct pitch synthesis. The display layer does not render octave markers until this decision is confirmed. |
| **Source** | `solfa-rules.md` §5 |
| **Note (2026-11-18)** | **Superseded by D-058.** The owner instructed that octave/register be part of the sol-fa display (`d'`, `d,`). The text above is kept as the history of the earlier default. |

---

### D-020 — Beat subdivision: simple vs compound time grouping

| Field | |
|---|---|
| **Date** | 2026-11-11 |
| **Status** | Proposed |
| **Decision** | In simple time (2/4, 3/4, 4/4), one beat = one quarter note. In compound time (6/8, 9/8, 12/8), one beat = one dotted quarter note. Notes shorter than the beat unit are grouped into the same beat cell. The visual separator between sub-beat notes within a cell is unconfirmed. |
| **Rationale** | This is the standard theoretical grouping for simple and compound time. The separator character cannot be finalised without verification against a real choir sol-fa sheet. |
| **Impact** | `src/music/rhythm/beatGrid.ts` implements the grouping. The separator in `BeatCell.tsx` is a placeholder until confirmed (see unresolved item U-008). |
| **Source** | `solfa-rules.md` §7 |
| **Amended** | 2026-11-11 — A time signature is classified as exactly one of simple or compound under a single rule; any other outcome is an `InvalidTimeSignatureError`. See D-024. Status remains Proposed. |

---

## Accepted Decisions (continued): importer compatibility, D-044 to D-050

---

### D-044 — Up to four voices on one staff; unwritten time is an implied rest only where the staff is silent, otherwise unresolved (amends D-022, D-042, D-043)

| Field | |
|---|---|
| **Date** | 2026-11-16 (first form); revised 2026-11-16 at the owner's review |
| **Status** | Presentation of voices on one staff amended by D-060 (row grouping, no label change); Accepted by the project owner. The first form (every unwritten span became a silent implied rest shown as an empty cell) was not approved and is replaced by this entry. Acceptance condition: unresolved events stay visibly identifiable, are never silently interpreted or played as notes or rests, the part stays flagged incomplete where unresolved events exist, and implied rests stay distinct from unresolved time. |
| **Decision** | (1) **Voices per staff.** A MusicXML `<part>` with one staff may hold up to four voices (`MAX_VOICES_PER_STAFF`, the usual limit in notation programs). With two to four voices it is separated into one single-voice part per voice (ids `<part id>~1` … `~4`, labels `na`…`nd`, full name "<part name> (staff n), voice v"). A fifth voice is rejected with `UNSUPPORTED_VOICE_STRUCTURE` ("A fifth voice (…) was found in …. At most 4 voices per staff are supported."). Voice numbers order the parts and never decide an SATB role (D-042 item 5, U-020). (2) **Three kinds of time.** On a shared staff, every tick of every voice is exactly one of: (a) **written**: a note or a visible rest from the file, unchanged; (b) **implied rest** (`RawRest.implied`, `RestEvent.implied`): the voice writes nothing there, or only a hidden rest (`print-object="no"`), and every other voice of the staff that writes anything there writes a visible rest and none sounds a note. The whole staff is silent, so the voice rests: shown and played as a rest, and listed in an `impliedVoiceRest` notice; (c) **unresolved** (`RawUnresolved`, `UnresolvedEvent`, `kind: 'unresolved'`): any other time the voice does not write, that is, where another voice sings or where no voice writes anything. The file does not establish whether the voice rests, sings in unison with another voice, or follows another convention. Unresolved time is its own event kind, never a rest: no sol-fa (`SolfaUnresolved`), nothing is played and any tie chain is broken, each beat is shown as one "?" in a dashed box (screen readers hear "no note or visible rest written for this voice"); the marker and the notices below are also printed, the part is marked "(incomplete)" in the mixer and in My part (`ViewPart.playbackIncomplete`), and an `unresolvedVoiceTime` notice starting "Playback is incomplete." names each voice (row label, staff and voice) and its measures and asks the user to check the printed score. Hidden rests count as unwritten, because notation programs hide a voice's rests where it joins another voice. Unwritten spans are split where the other voices' events start or end, and each piece is held as ordinary note values. If a piece has no such value (for example when another voice changes between note and rest inside a triplet), the whole span is kept as unresolved instead, which never claims silence; a span that cannot be held as ordinary note values even as a whole is rejected. No note is invented, nothing is copied between voices, and no unresolved passage is turned into a rest. The narrow D-043 item 4 case is kept: when every voice that writes anything in a non-pickup measure writes exactly one visible rest at tick 0, that written rest is copied to the voices with no events there, with its notice. (3) **No confirmation step.** The app does not ask the user to resolve passages. A confirmation would have to say, passage by passage, whether a voice rests or doubles which other voice: that is the musical intent the file does not record, it would need a new editing interface, and a single "treat as rests" switch would be the guess this decision avoids. The marking, the "(incomplete)" flag and the notice make the gap visible instead; the score can be corrected in the notation program and imported again. (4) **Measure length on a shared staff.** The parser records the furthest cursor position reached in each measure (`TimedMeasure.extent`): the end of the latest note or of a trailing `<forward>`, whichever is later; a trailing `<backup>` does not reduce it. Every voice is completed to that length, so a pickup ended by a `<forward>` keeps its written length. `buildScore` then checks the length against the time signature, so an overfull measure is still rejected with `MEASURE_DURATION_MISMATCH`, reported for the staff ("part P1 (Name), measure n has …"). Messages about a single voice name the staff and voice ("part P1 (Name), voice 2, measure n"), not the internal id. (5) **Still rejected.** Overlapping events in one voice, hidden notes on a shared staff (whether they sound is unknown), a `<backup>` before the start of the measure or a cursor move without a positive whole-number duration, unwritten time that cannot be made of ordinary note values, and `<backup>`/`<forward>` in a one-voice part (D-022). Chords and multi-staff parts are read under D-048 and D-049, which state what stays rejected for them. Hidden notes and rests in a one-voice part are still read as ordinary notes and rests. |
| **Rationale** | A real MuseScore export of an SATB hymn (Hark the Herald Angels Sing) was rejected with "A third voice ("3") was found in part P1 (Soprano & Alto), measure 23". Notation programs write extra voices only where they are needed and leave the rest of those voices empty, as `<forward>` or hidden rests; D-042 rejected all of these. Rejecting them again would block ordinary hymn files. Treating them all as rests (the first form of this decision) would play a voice as silent where it most likely sings with another voice, which is misleading. Silence is certain only where the whole staff rests, so only that time becomes a rest. Everything else is kept with its timing and voice, marked as unknown, and the playback is reported as incomplete rather than presented as the full part. |
| **Impact** | Amends D-022, D-042 items 2 and 4 (no rejection for absent voices, gaps, unequal lengths or hidden rests on a shared staff; labels beyond `b`), D-043 item 4 (generalised to more voices) and D-033 item 7, and the score-model-import requirements, design and tasks. Adds the `unresolved` event kind to `RawEvent`, `ScoreEvent` (`BeatCell.events`), `SolfaEvent`, `ViewItem` and `ViewCell`; the timeline, sol-fa, transposition, view, print styles and mixer handle it explicitly. `RawVoiceSplit.order` and `VoiceSplit.order` become numbers. The bundled samples are unaffected. D-001 and the offline architecture are unchanged. |
| **Source** | Project owner instruction to make ordinary choir arrangements from notation programs import, 2026-11-16, and the owner's review of the first form ("do not silently convert uncertain musical meaning into silence"), 2026-11-16. |

---

### D-045 — A pickup measure and the short final measure that completes it (amends D-033 item 7, D-044 item 4)

| Field | |
|---|---|
| **Date** | 2026-11-17 |
| **Status** | Accepted by the project owner. Amended 2026-11-18, with the owner's approval: by D-052 (a full-length implicit measure is not a pickup; a bar that closes a repeat or ending may complete a pickup) and by item 2 below (an unmarked short first measure may be inferred as a pickup under strict conditions). Amended again 2026-11-23, with the owner's approval (Option 2): amendment 3 below (an unmarked short first measure is also read as a pickup when the final measure is a complete bar and every part agrees). Amended again 2026-11-26, with the owner's approval: amendment 5 below (the same time signature restated in a later measure no longer refuses a pickup). Amended again 2026-11-27, with the owner's approval in the PR #28 decision round: amendment 6 below (the final bar may complete the pickup across a meter change; mixed-meter support is an important Clef2Do requirement). |
| **Decision** | A measure marked `implicit="yes"` is an explicit pickup and may be short. A later measure that is not marked implicit may also be shorter than its time signature when, and only when, all of these hold: the latest pickup before it uses the same divisions and the same time signature, the two lengths add up to exactly one bar, and the measure ends the part or the next measure starts a new section (it is itself marked `implicit="yes"`, as after a repeat sign, or it states a time signature, as at the next movement). It is then built as a short measure (`Measure.isImplicit`, played at its written length). Measure numbers are kept verbatim, so repeated and non-numeric numbers ("0", "X1", a second "1") do not matter. Every other short or long measure is still rejected with `MEASURE_DURATION_MISMATCH`, with the one exception of item 2. *(FEAT-003 widened the first form, "the part's first measure is the pickup and the short measure is the last one", to the form above.)* The rule is applied per part, after voices on a shared staff are separated. No file name or exporter is tested. **Amendment 1 (D-052):** the completing measure is also accepted when its own barline closes a repeat (`<repeat direction="backward">`) or an ending (`<ending>` of type `stop` or `discontinue`), and only an `implicit="yes"` measure shorter than the bar is recorded as the pickup. **Amendment 2 (owner approval, 2026-11-18): an unmarked pickup is inferred, never assumed.** The first measure of a part that is not marked `implicit` is read as a pickup (`Measure.isImplicit`, `Measure.inferredPickup`) only when ALL of these hold: (a) it is shorter than the bar; (b) the part has at least one more measure; (c) the first and the last measure add up to exactly one bar, in integer arithmetic with no rounding, `(first + last) * beatType == beats * divisions * 4`; (d) the first measure states the time signature and the divisions, they are valid, and the divisions in force at the last measure are the same as at the first; (e) no later measure states a time signature (not even the same one), so there is no new section and no change that makes the sum unreliable; (f) no measure of the part is marked `implicit` (no explicit pickup competes); (g) every event of the first and last measure has a valid duration, and the last measure is not empty; (h) the part passes all other validation unchanged: every other measure is still checked as before, so one wrong middle measure still rejects the file, and the last measure must still satisfy the completing rule above. An unresolved span (D-044) counts by its length only, because it is the staff's own measure length. When any condition fails, the measure is rejected as before. Nothing is added: no rest is inserted, no duration changes, and the sol-fa and playback of the written notes are unchanged. The inference is shown to the user as a non-blocking notice (`ViewNotice.kind` `inferredPickup`, in the same list as the repeats notice): "Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because the final measure (N) completes it to exactly one measure. Nothing was added or changed. If this is wrong, check the printed score." **Amendment 3 (owner approval, Option 2, 2026-11-23): an unmarked pickup before a complete final bar.** Reported by "private test hymn P" (9/8, divisions 480, a bar of 2160 ticks): measure 1 has 240 ticks, nothing is marked implicit, and the final measure is a complete bar of 2160 ticks, so amendment 2 (first + last = one bar) does not apply. The unmarked first measure is also read as a pickup when ALL of these hold: conditions (a)-(e) of amendment 2 are unchanged (at least two measures; no measure marked implicit; the first measure states exactly one time signature, at its start, and states the divisions; no later measure states a time signature; the divisions are unchanged to the last measure); the first measure is non-empty and shorter than one bar; the FINAL measure is exactly one complete bar (integer arithmetic with the time signature and divisions in force: last * beatType = beats * divisions * 4); every other measure passes the existing validation unchanged (this rule exempts measure 1 only, and a short middle bar is never accepted as completing an unmarked pickup of this kind, even before a repeat sign); and all relevant parts agree. **Relevant parts** are the parts `buildScore` is given, which is after voices of a shared staff are separated (each voice of a staff is filled to the staff's length, D-044, so a staff cannot disagree with itself), that have events in their first measure. Each relevant part must itself satisfy (a)-(e) and the complete-final-bar condition, and all must have the same first-measure length as a fraction of a quarter note (ticks / divisions, compared exactly by cross-multiplication, no rounding). The decision is made once for the score: if any relevant part disagrees (another length, a full first measure, a final bar that is not complete, a failed condition), no part's first measure is read this way and the existing MEASURE_DURATION_MISMATCH stays. A part whose final measure completes its first measure (amendment 2) is still read on its own, exactly as before. Nothing is added and no duration changes. **Notice:** the existing `inferredPickup` notice is kept; its text is byte-identical for amendment 2. For this case it reads: "Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because every part starts with the same short measure and the final measure is a complete measure. Nothing was added or changed. If this is wrong, check the printed score." (The amendment 2 sentence "the final measure (N) completes it" would be false here.) `Measure.inferredPickupBasis` ("completes" or "full-final-bar") records which. | **Amendment 5 (owner approval, 2026-11-26): restating the same time signature does not end a pickup.** A later measure that states the same beats and beat type as the first measure, at the start of that measure, is no longer a reason to refuse the unmarked-pickup inference (condition (e) of amendment 2, condition (d) of `unmarkedPickupFacts`), and no longer discards the pickup that the final bar completes (`buildMeasure`). Still refused as before: a later measure that states a different signature, one stated after the measure's first event, an invalid or unparsable signature, a signature that differs between staves of the first measure, and any measure whose duration does not match its time signature (`MEASURE_DURATION_MISMATCH`). The sum rule, the divisions rule and every other condition are unchanged, and nothing is added or changed in the music. Evidence: "Away in a Manger" (CapToMusic) has an unmarked 480-tick pickup in 3/4 and restates 3/4 in measure 6; it was rejected with "measure 0 has 480 ticks but its time signature needs 1440". Tests: `src/import/__tests__/realHymns.test.ts`, and the cases of `unmarkedPickup.test.ts`, `pickupSections.test.ts` and `hymnAccuracy.test.ts` that expected a same-signature restatement to refuse the reading. **Amendment 6 (owner approval, 2026-11-27, PR #28 decision round): the final bar completes a pickup across a meter change.** Owner wording: "Meter-change pickup rule - APPROVED. Implement the proposed rule: allow the final bar to complete a pickup across a meter change only when: Divisions remain consistent. The pickup plus final bar add up to exactly one complete bar of the final meter. The relevant parts agree on the measure structure. Add a clear notice explaining that the final bar completes the pickup. Do not weaken normal measure-duration validation. Mixed-meter support is an important Clef2Do requirement. In particular, `private test hymn P` uses 9/8 for its verses and 6/8 for its chorus. We must support legitimate meter changes without guessing missing musical information." The unmarked first measure of a part (conditions (a)-(d) and (f)-(g) of amendment 2 unchanged: at least two measures, no measure marked `implicit`, the first measure states its time signature once at its start and the divisions, shorter than one bar, non-empty, the divisions unchanged to the last measure) is read as a pickup with basis `completes-meter-change` when ALL of these also hold: (1) a later measure of the part states a different time signature, always at the start of that measure (a `<time>` after the first note of a measure, an unparsable one, a `<senza-misura/>` one, or two different ones in one measure refuse the reading); (2) the part ends in a time signature other than its first (a return to the first meter is not read this way); (3) the first and the last measure add up to exactly one bar of the FINAL time signature, in integer arithmetic: `(first + last) * finalBeatType == finalBeats * divisions * 4`; (4) every relevant part (as in amendment 3) reads it the same way: the same first-measure length as a fraction of a quarter note, the same first time signature, the same list of meter changes at the same measure positions, and the same final time signature. One disagreeing part (a part without the change, a change at another measure, another first length, a final bar that does not complete it) means no part is read this way and the existing `MEASURE_DURATION_MISMATCH` stays. The 'full-final-bar' reading of amendment 3 is never used across a meter change: a complete final bar after a meter change does not make the first measure a pickup. This rule does not infer a meter: a time signature that the file does not state is never added (no 6/8 is guessed). Normal validation is unchanged: every measure is still checked against the time signature in force, so a wrong middle bar in either meter still rejects the file. The completing final bar is accepted as short only when the part's pickup was read this way, the divisions are equal, and the two lengths sum to one bar of the time signature in force there. The pickup is kept in its own per-part field, not in the explicit-pickup state, so the section logic of amendment 1 and D-052 is untouched. Nothing is added and no duration changes. **Notice** (same `inferredPickup` notice, distinct text): "Measure 1 is shorter than a full measure and the file does not mark it as a pickup. It was read as a pickup because the final measure (N) completes it to exactly one measure of the final time signature (6/8). The time signature changes from 9/8 to 6/8 in measure M. Nothing was added or changed. If this is wrong, check the printed score." The texts of amendments 2 and 3 are byte-identical. `Measure.inferredPickupBasis` gains the value `completes-meter-change`. Explicit `implicit="yes"` pickups are out of scope and unchanged. **Real file:** the real "private test hymn P" file states 9/8 once, in measure 1, and never states 6/8 (its measures 10 to 16, the chorus, hold 1440 ticks each under the 9/8 in force), so it is still rejected with `MEASURE_DURATION_MISMATCH` ("part P1, measure 1 has 240 ticks but its time signature needs 2160."); the importer does not infer 6/8. A scratch copy with 6/8 added at measure 10 of both parts gets past the pickup and fails at part P2, measure 2 (2880 ticks against 2160, an overlong voice 2 in the file); only with that voice corrected as well does it import. |
| **Review note** | Why the completing measure is not limited to the final bar or a repeat boundary: the rule already needs a pickup (explicit, or inferred under amendment 2) in the same section, an exact complement of one bar, and a next measure that is another pickup, states a time signature, closes a repeat or ending, or does not exist. A section that ends before a repeated pickup or a new movement is the case it exists for, and it is not the final bar, so limiting it would reject those scores. A mis-timed bar that is exactly the pickup's complement and sits right before a section boundary is indistinguishable from a real one. The owner accepted the rule with these amendments. |
| **Rationale** | Bach Cello Suite 1 (MuseScore 3.6.2, six movements in one part) is exported with a pickup `implicit="yes"` measure numbered "0", a bar split at each repeat sign ("16" has 90 of 96 ticks and "X1" is an implicit 6-tick measure), and a movement-final bar that completes the pickup, followed by a movement that restates its time signature. Bach Chorale-Corpus B001 and B002 (MuseScore 4.4.4, 4/4, divisions 2) start with an `implicit="yes"` measure of 2 ticks (one beat) and end with a dotted half note (6 ticks) before a light-heavy barline: 2 + 6 = 8, one bar. Engraving practice splits a bar this way, so the shortness is stated by the file and is not an error in the notes. They were rejected with "measure 10 has 6 ticks but its time signature needs 8". Amendment 2 evidence: 21 OpenScore Lieder scores (for example Die Wiese, Volkslied, Schmetterling) write the pickup as an unmarked measure 1 and end with the bar that completes it; the first and last measures add up exactly in every part of each file, no later measure states a time signature, and no measure is marked implicit. They were rejected before. Where the final bar does not complete the first measure, as in Bella Ciao and four other MuseTrainer files, there is no evidence of a pickup and the file is still rejected. Thirteen of the 21 accepted files fill a voice of a shared staff in the first or last measure (D-044); a file-by-file audit found that the staff length always equals a written voice's length there, so the fill cannot change a sum or hide a misaligned voice (see `real-world-corpus.md`). |
| **Impact** | `buildMeasure` in `src/music/buildScore.ts` records the pickup in the per-part state. `Measure.isImplicit` now also means "short final measure completing a pickup". `unmarkedPickupCompletedByLastMeasure` in the same file decides amendment 2. Tests: `pickupFinalBar.test.ts` (a short final bar that does not complete the pickup and a short middle bar are still rejected; the case of an unmarked first measure that the final bar completes is now accepted), `pickupSections.test.ts` (D-052) and `unmarkedPickup.test.ts` (every inference condition, the notice, and each refusal). Amendment 3: `unmarkedPickupFacts`, `unmarkedPickupBasis` and `unmarkedPickupPlan` in `buildScore.ts` (the score-level agreement, computed once before the parts are built), `Measure.inferredPickupBasis` (`src/music/types.ts`), `inferredPickups` in `scoreViewModel.ts`. Test: `unmarkedPickupFullFinalBar.test.ts`. Edited in `unmarkedPickup.test.ts`: the "final measure does not complete it" case no longer uses a full final bar (now accepted), and the shared-staff "last measure a full bar" refusal is now an acceptance by amendment 3 plus a new refusal at a staff length of 14 ticks. Amendment 6: the same functions, plus `meterPickup` in the per-part state and the completing-bar check in `buildMeasure` (`buildScore.ts`), the notice sentence in `inferredPickups` (`scoreViewModel.ts`). Tests: `src/import/__tests__/meterChangePickup.test.ts` (accepted: two parts, one part, the exact notice, nothing added; refused: a final bar that does not complete, a complete final bar, changed divisions, parts that disagree on the change measure, a part without the change, another first length, a mid-measure time, an implicit measure, a wrong middle bar in either meter, a return to the first meter, the real-file shape without a stated 6/8) and the opt-in real-file test in `realHymns.test.ts`. |
| **Source** | `.kiro/specs/score-model-import/compat-matrix.md` (FEAT-001 evidence). |

---

### D-046 — Grace notes are left out and counted; cue notes become rests; both are announced (amends D-022, D-033 item 7)

| Field | |
|---|---|
| **Date** | 2026-11-17 |
| **Status** | Accepted by the project owner. |
| **Decision** | A grace note (`<grace/>`) is no longer rejected. It has no duration, so leaving it out does not change any timing. A cue note (`<cue/>`) takes time but shows another instrument's music, so it is read as a rest of the same length; the extra tones of a cue chord take no time, so they add no rest and are left out. Both are counted in `RawScore.skippedNotes` and `Score.skippedNotes`. The cue count is of cue `<note>` elements, so each additional chord tone of a cue chord adds 1 to the count although it adds no rest: a cue note followed by one extra cue chord tone reports 2 but shows one rest. The notice `skippedNotes` says how many grace notes were left out and how many cue notes are shown and played as rests (for example "1 grace note was left out (not shown, not played). 2 cue notes are shown and played as rests."), so the cue number can be larger than the number of rests on screen. Nothing is dropped without a count. Lyrics on a grace note are lost with it. Unpitched notes are still rejected; chords are read under D-048 and `<transpose>` under D-050, which state what stays rejected for them. |
| **Rationale** | Grace notes (24 in the Mozart Requiem, one in the Bach cello suite) blocked whole files although they carry no time. Rejecting a file for ornaments is stricter than the app's purpose (sol-fa practice of the sung line) requires; leaving them out silently would hide content, so the count is shown. |
| **Impact** | `readNote` in `src/import/parseMusicXml.ts` returns `null` for a grace note. `Score` gains optional `skippedNotes` and `omittedParts`. `scoreViewModel.ts` adds the `skippedNotes` and `partsSelected` notice kinds. The old rejection tests for grace and cue notes in `parseMusicXml.test.ts` were removed; `graceCueAndChoirParts.test.ts` covers the new behaviour. |
| **Source** | FEAT-002 of task-musicxml-compat. |

---

### D-047 — When a file cannot be imported whole, import its Soprano, Alto, Tenor and Bass parts (amends D-033 item 8, D-043 item 1)

| Field | |
|---|---|
| **Date** | 2026-11-17 |
| **Status** | Accepted by the project owner. |
| **Decision** | If importing the whole file fails and the part-list declares more than four parts with exactly one part identified as each of Soprano, Alto, Tenor and Bass (by part name or abbreviation only, never by position), the import is repeated reading only those four parts. The other parts are not parsed, so their notation cannot fail the import. `Score.omittedParts` lists their names and the notice `partsSelected` names them. If the repeat also fails, the first error is reported. A file that imports whole is never reduced. `identifyParts` now ignores one closing full stop ("Soprano.", "S.") and knows "Tenore" and "Basso". |
| **Rationale** | In the Mozart Requiem Introitus the choir is P11 to P14 in a 17-part score whose other parts hold chords, transposition, two staves and mid-measure attributes. Rejecting the file made the choir unusable, although the choir parts are plain. A product choice is involved (dropping parts), so it only happens after a failure and is always announced. |
| **Impact** | New `src/import/selectChoirParts.ts`; `parseMusicXml(xml, { partIds })` and `listParts(xml)`; `runXmlStages` in `src/import/pipeline.ts` retries. The harness compares counts only for the selected parts. Mozart_Requiem_Introitus.mxl now imports as a whole file (D-042 to D-050): 17 source parts shown as 25 rows, 13 of them split voices or staves, 561 lyrics, and no omitted-parts notice. The fallback still applies to scores whose whole-file import fails, for example Mahler 8 Finale: 6 rows and 83 omitted parts listed. No dialog lets the user pick parts yet. |
| **Source** | FEAT-002 of task-musicxml-compat. |

---

### D-048 — Chord tones stay on the note event of their voice; sol-fa shows them slash-joined in file order (amends D-022, D-033 item 7)

| Field | |
|---|---|
| **Date** | 2026-11-17 |
| **Status** | Accepted by the project owner. |
| **Decision** | A `<note>` with `<chord/>` is no longer rejected. Its pitch is added to the `chordTones` list of the note before it (`RawNote.chordTones`, `NoteEvent.chordTones`, each with its own `tieStart` and `tieStop`), in file order. A chord never becomes a part of its own, never changes timing, and no tone is dropped. **Display:** the tones are shown in one cell item joined by a slash, in file order, for example `Do/Mi/Sol`; the screen-reader label is "chord of Do, Mi, Sol"; the octave is not shown for a chord, even when the octave convention (D-019) is switched on, because the tones may lie in different octaves (a known limitation: the octave is only hidden in the display, every tone still plays at its written octave, and showing per-tone octaves is left to the owner); a tone that has no syllable is shown as a letter name and counts for the chromatic, microtonal and minor notices. **Playback:** one timeline note per tone, all starting together. **Ties:** tone by tone. A tone continues a tie only from the tone at the same pitch that started one, so a chord with a tie on every tone holds every tone, and a tone without a tie sounds again. **Transposition:** every tone is moved by the same interval; the shift is unavailable if any tone cannot be spelled. **Still rejected with `UNSUPPORTED_CHORD`:** a chord tone with no pitched note before it in the same measure (after a rest, a `<backup>`, a `<forward>`, or at the start), in a different voice, with a different duration, with a lyric, or unpitched. Chord tones of grace notes are counted as grace notes and those of cue notes as cue notes (D-046). |
| **Rationale** | A chord on one voice is one event in time with several pitches, and the ties, lyrics and duration belong to the event, so storing the extra pitches on the event is the smallest change that keeps every note. Splitting tones into extra parts would add vocal parts the file does not have. A slash keeps one cell per beat and keeps the order the file wrote; sorting by pitch would hide the file order and stacking needs a new cell layout, so both are left for the owner. Which tone is "the melody" is not decided. |
| **Impact** | `parseMusicXml.ts` (`addChordTone`), `src/import/types.ts`, `src/music/types.ts`, `buildScore.ts`, `ties.ts` (`tonesOf`, `toneContinuesTie`), `transpose.ts`, `solfa/convert.ts` (`SolfaNote.chordTones`), `scoreViewModel.ts` (`ViewItem.letterReasons`), `audio/timeline.ts`. The harness compares chord-tone counts, pitches and tie flags with an independent XML count. Tests: `src/import/__tests__/chords.test.ts`. `cello_suite_1_violin` and `test_multiple_voices` now import. `ImportErrorCode` keeps `UNSUPPORTED_CHORD`. |
| **Source** | FEAT-003 of task-musicxml-compat. |
| **Note (2026-11-18)** | D-058: each tone of a chord now carries its own register mark (`Do/Mi'`), so the octave of a chord is no longer hidden. The screen-reader label lists the tones with semicolons when any tone has a register or "written as" wording ("chord of Do; Mi; Do, upper octave"). The text above is the earlier behaviour. |

---

### D-049 — A part with several staves is one source part; its voices are keyed by (staff, voice) and never take a choir role (amends D-042, D-044)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Presentation of voices on one staff amended by D-060 (row grouping, no label change); Accepted by the project owner. |
| **Decision** | The hierarchy is part, then staves, then voices, then notes and chords. `<staves>` (1 to 2) and each `<note>` and `<forward>` `<staff>` are read; a missing `<staff>` is staff 1; a `<staff>` that is not a whole number from 1 to `<staves>`, `<staves>` outside 1 to 2, or a change of `<staves>` after it was declared is rejected with `UNSUPPORTED_NOTATION`, naming part and measure. One cursor serves the whole part, so `<backup>` and `<forward>` move across staves exactly as before, and a measure is as long as the furthest point any staff reaches; `buildScore` checks that length against the time signature (`MEASURE_DURATION_MISMATCH`, pickup rules of D-045 unchanged). Each (staff, voice) becomes one split part (`RawVoiceSplit.staff`, `.staves`, `Part.split.staff`, `.staves`), ordered by staff and then voice, with at most four voices per staff. **Unwritten time and the shared whole-measure rest of D-043 item 4 are judged against the other voices of the same staff only**: a voice on staff 2 never takes an implied rest from a rest on staff 1, so it is unresolved (D-044) unless its own staff is silent. A chord tone must be on the same staff as the note before it (`UNSUPPORTED_CHORD`). A voice id written on two staves is accepted only when the two staff streams sound together somewhere (then they are separate voices that share an id); if they never overlap, it could be one voice moving between staves, and the part is rejected with `UNSUPPORTED_VOICE_STRUCTURE` instead of being split into two incomplete voices. A part that declares two staves but writes on only one (an unused staff) is an ordinary part and keeps its name-based identification. A part whose notes sit on two staves, or in several voices, is never identified as Soprano, Alto, Tenor or Bass, whatever its name (D-042); choir selection (D-047) still looks at part names only, so a piano part never takes a choir slot. **Row labels** (full name in `scoreViewModel.ts`; the short label is the source part's position plus a letter for the voice's order, such as "1a"): a voice of a single-staff part reads "<name> (staff n), voice v", where n is the part's position in the score, for example "Choir (staff 3), voice 2"; a voice of a part that declares two staves reads "<name> (part p, staff s), voice v", where p is the part's position and s its staff number, for example "Piano (part 1, staff 2), voice 5". A part without a name reads "Staff n, voice v" or "Part p, staff s, voice v". Import messages in `buildScore.ts` use the part id instead: "part P1 (Name), voice v" for a single-staff part and "part P1 (Name), staff s, voice v" for a multi-staff part. |
| **Rationale** | The file names parts, staves and voices separately, and a keyboard part has both hands in one part. Treating its staves as choir parts would assign roles the file does not state, and merging them would lose voice identity. Keying by (staff, voice) keeps every note, its onset and its tie, and the existing split-part model carries it without a new UI. A voice crossing staves cannot be represented as one voice by the current model, so it is rejected. |
| **Impact** | `parseMusicXml.ts` (`readStaff`, `<staves>`, `addChordTone`), `splitVoices.ts` (streams keyed by staff and voice, `checkSharedVoiceIds`, `MAX_STAVES`), `types.ts` files, `buildScore.ts` (labels), `scoreViewModel.ts` (labels and notices per staff). Tests: `src/import/__tests__/multiStaff.test.ts`; the harness compares every (part, staff, voice) stream with an independent XML extraction (onset, duration, every chord tone, ties, lyric text). |
| **Source** | FEAT-002 of task-multistaff-transpose. |

---

### D-050 — A transposing part keeps its written pitch; playback adds the part's offset once (amends D-005, D-037 for transposing parts)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the project owner. |
| **Decision** | Finding: the model stores the pitch exactly as the file writes it, and MusicXML `<pitch>` of a transposing part is written pitch. Sol-fa (`solfaForPitch` with the part's own key signature), the printed letters and the key label therefore stay in the instrument's written frame; only playback needs concert pitch. `<transpose>` is read per part into `RawPart.transpose` and `Part.transpose` (`diatonic`, `chromatic`, `octaveChange`); the sounding offset is `chromatic + 12 * octaveChange` semitones (`soundingOffset`), added once in `buildTimeline` to the user's whole-score shift (D-037, which moves the written pitch). Nothing else reads the offset, so there is no second application. Checks: whole numbers; `|chromatic| <= 24`; `|octave-change| <= 3`; a `<diatonic>` must agree with the chromatic value (within one semitone of the major-scale interval of that many steps, which accepts -1/-2, -4/-7, -5/-9, -8/-14); `<chromatic>` is required. Rejected with `UNSUPPORTED_NOTATION`, naming part and measure: inconsistent steps, non-integer (microtonal) values, `<double>` (it asks for doubled notes the file does not write), and any `<transpose>` that differs from the part's first one (including one that first appears after notes). A `<transpose number="N">` is staff-scoped: each staff takes its own element, else the part-wide one, else none, and the part is rejected when the staves end up with different values (the model keeps one offset per part) or when N is not a staff of the part. A part with all zeros has no transposition. Parts with different written keys keep their own keys; concert pitch is only the playback result. Not done: the row label does not state the transposition. |
| **Rationale** | (Review note) The real-score tests of this decision (`realScores.test.ts`) need a corpus outside the repository and skip themselves without it; the corpus is too large to vendor, and `transpose.test.ts` and `multiStaff.test.ts` cover the rules with small XML on every run. Converting the stored pitches to concert pitch would change letters, key and sol-fa away from the part the singer or player reads, and would make the original file and the view disagree. Keeping written pitch and one offset leaves every consumer unchanged except audio. |
| **Impact** | `parseMusicXml.ts` (`readTranspose`), `types.ts` files, `buildScore.ts`, `music/types.ts` (`soundingOffset`), `audio/timeline.ts`. `music/transpose.ts` needed no change because it copies the part's other fields. Tests: `src/import/__tests__/transpose.test.ts`, `realScores.test.ts` (per-part transposition and first sounding pitch compared with the XML). |
| **Source** | FEAT-003 of task-multistaff-transpose. |

---

### D-051 — Lyric number "part<N>verse<M>" is verse M (amends D-043 item 5 and the lyric rule of requirement 8.4)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the project owner, 2026-11-18. |
| **Decision** | `<lyric number>` is an `xs:NMTOKEN` in the MusicXML schema, so a non-numeric value is legal. The importer reads two forms: a positive whole number (unchanged) and an identifier that matches exactly `part<N>verse<M>` (lower case, whole numbers N and M, nothing before or after; surrounding white space is ignored), which is verse M (`verseFromNumber` in `parseMusicXml.ts`). The part number N is ignored. **Amendment (owner approval, 2026-11-26): M may be 0.** `part1verse0` (and the plain number `0`) is verse 0, which is kept as written in `Lyric.verse`, sorted before verse 1; with verse 1 only displayed (U-011) it is not shown and the "more than one verse" notice appears. An error message now quotes up to 40 characters of the token (`TOKEN_IN_MESSAGE` in `parseMusicXml.ts`, and the same limit for voice ids in `buildScore.ts`) instead of 10, so `part1verse0` and a voice id are not cut. Every other token (for example `verse1`, `part1verse`, `refrain`, other capitalisation) is rejected with `UNSUPPORTED_NOTATION` as before. The whole import fails with that error, so no lyric text is ever dropped, merged or numbered by order of appearance without the user being told. The duplicate-verse rule of D-043 item 5 applies after the mapping, so `part1verse1` and `part2verse1` (or `1`) on one note are rejected. Verse display is unchanged (verse 1 only, U-011). |
| **Rationale** | Sibelius writes `number="part1verse1"`, where the part's position and the verse are joined in one token. Reading the trailing whole number as the verse keeps every verse on its own line and loses nothing. A token that carries no verse number cannot be placed without guessing, so it stays rejected. |
| **Impact** | `src/import/parseMusicXml.ts` (`verseFromNumber`, error message), `src/import/__tests__/lyricVerseIds.test.ts`, `realHymns.test.ts` ("private test hymn G" carries `part1verse0`). Bundled samples are unaffected. |
| **Amendment (D-103, owner instruction)** | Two lyrics with one verse number on a note are no longer rejected. Each is kept as its own line (`line`, and the lyric `name` when present); only the same number with the same non-empty name twice on one note, or lines that cannot be matched between notes, are rejected. See D-103. |
| **Source** | Production report of "Good King Wenceslas" (error text `verse number "part1verse"`, which is the first 10 characters of the token). The source file has not been inspected. |

### D-052 — Two real-score pickup shapes: a full-length implicit measure is not a pickup, and a bar that closes a repeat or ending may complete one (amends D-045)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the project owner, 2026-11-18. Items 1 and 2 are implemented here; item 3 was approved with conditions and is specified and implemented in D-045, amendment 2. |
| **Decision** | (1) **Only a short implicit measure is a pickup.** `buildMeasure` records a pickup (`PartState.pickup`) only when an `implicit="yes"` measure is shorter than the bar. An implicit measure of full length (MuseScore marks the second-ending bar "X1" this way) no longer replaces the pickup that the final bar completes. An implicit measure longer than the bar is still rejected. (2) **A section-closing barline ends a section.** `RawMeasure.sectionEnd` is true when a `<barline>` of the measure holds `<repeat direction="backward">` or an `<ending>` of type `stop` or `discontinue`. The D-045 completing bar is then also accepted when its own measure has `sectionEnd`, in addition to "ends the part", "next measure is implicit" and "next measure states a time signature". Every other D-045 condition is unchanged (same divisions and time signature, exact one-bar sum, explicit pickup, no time signature stated in between). A forward repeat or an ending start does not end a section. (3) **An unmarked short first measure** is handled by D-045, amendment 2 (inferred only when the final measure completes it exactly and every other condition holds, with a warning). It is not repeated here, so that the conditions are stated once. The next step shown for `MEASURE_DURATION_MISMATCH` names pickups instead of saying the file is damaged. |
| **Rationale** | Item 1: Bach Chorale-Corpus B097 (MuseScore 4.4.4) has a 4-tick pickup "0", a full-length implicit second ending "X1" and a 12-tick final bar; it was rejected with "measure 17 has 12 ticks but its time signature needs 16". Item 2: MuseTrainer Für Elise (MuseScore 3.6.0) has a 12-tick pickup and a 24-tick first-ending bar (36 ticks per bar) closed by `<ending type="stop">` and a backward repeat. Item 3 evidence: of 89 OpenScore Lieder files that failed with a bar-length error, 47 failed on a short unmarked first measure. In 26 of them the last measure completes it exactly; 21 of those are now accepted and 5 stay rejected because another measure is the wrong length. In the other 21 and in five MuseTrainer files (Bella Ciao, Danse villageoise, Greensleeves, Nocturne Op.9 No.2 easy, Waltz in A minor) the final measure does not complete the first, so nothing in the file shows that the first measure is a pickup, and they stay rejected. |
| **Impact** | `src/import/parseMusicXml.ts` (`endsSection`), `src/import/types.ts` (`RawMeasure.sectionEnd`), `src/music/buildScore.ts`, `src/state/importState.ts` (next step for `MEASURE_DURATION_MISMATCH`). Tests: `src/import/__tests__/pickupSections.test.ts`, `importState.test.ts`. Bundled samples are unaffected. Amends D-045 as recorded in that entry. |
| **Source** | Real-score investigation of 2026-11-18; see `.kiro/specs/score-model-import/real-world-corpus.md`. |

### D-053 — Selectable compact sol-fa style (Tonic Sol-fa symbols), standard by default (selection removed by D-089)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Proposed. Item 6 (default Standard) is amended by D-080: compact is now the default. **Amended by D-089 (2026-11-28): the Standard layout and the style choice are removed, so items 1 and 6 (two selectable styles) no longer apply; compact is the only sol-fa layout.** Implemented for review; the inferred points (a) to (h) need the project owner's confirmation. Revised 2026-11-18 after the owner's correction: the first reading (':' as beat separator, '.' as a leading mark, '-' as a held beat, measure boundary inferred at '-d') was wrong and is withdrawn. **Amended 2026-11-18: the owner explicitly approved `:-:` (3 crotchets, dotted minim) and `:-:-` (4 crotchets, semibreve).** These two patterns are owner-approved, not inferred. |
| **Decision** | (1) **Two display styles of one score.** "Standard notation" is the existing display and is unchanged. "Compact notation" shows the same events in Tonic Sol-fa (Curwen) symbols. It is a render-time choice only: the score, the view model, transposition and playback are the same objects in both styles. The short letters are an additive field of the existing formatting path (`FormattedNote.short`, `ViewItem.compact`), and the length of each event is an additive field (`ViewItem.crotchets`, a reduced fraction); there is no second conversion. (2) **The owner's duration rules.** `d r m f s l t` are Do Re Mi Fa Sol La Ti (`s` is Sol, D-035). `:` is one crotchet. `.` is one quaver. `:.` is one crotchet plus one quaver. `:-` is two crotchets (one minim). `:-:` is three crotchets (one dotted minim) and `:-:-` is four crotchets (one semibreve), approved by the owner in the 2026-11-18 amendment. The six patterns are: `.` ½ crotchet, `:` 1, `:.` 1½, `:-` 2, `:-:` 3, `:-:-` 4. A duration symbol belongs to the note before it: `s:` is Sol for one crotchet, `s.` one quaver, `s:.` one and a half crotchets, `s:-` two crotchets, `s:-:` three, `s:-:-` four. Duration symbols are not beat separators, measure boundaries or note introductions. (3) **A token is a note plus its duration.** The compact line of a measure is the concatenation, in time order, of one token per event of that part in that measure. Nothing is written between tokens. Measure boundaries come only from the score: each measure is its own block, and punctuation never decides where a measure ends. Each token is drawn in the beat cell where its event starts, so playback highlighting and the alignment of parts keep using the beat cells. (4) **The supplied string** `s:.f.m.f.s.m.f:.m.r.m.f.r.m:.r.d.r.m.d.r:.d.t.d.r.t.d:.t.l.t.d.l.t:.l.s:s:l:d:d:t:d:-d:-` is eight measures of 4/4 and is reproduced exactly as `s:.f.m.f.s.m.` / `f:.m.r.m.f.r.` / `m:.r.d.r.m.d.` / `r:.d.t.d.r.t.` / `d:.t.l.t.d.l.` / `t:.l.s:s:` / `l:d:d:t:` / `d:-d:-`. This split is derived from the score structure and the arithmetic of the owner's rules: the string adds up to exactly 4 crotchets in each of those eight groups (32 crotchets in all), which is consistent with eight bars of 4/4. (5) **Inferred, not stated by the owner.** (a) The rest glyph `_`, followed by the same duration symbols (`_:`, `_.`, `_:-`, `_:-:`, `_:-:-`): classical Curwen leaves rests blank, but a visible mark keeps the duration attached to something and keeps the text unambiguous. (b) A duration the owner's six patterns do not define (5 crotchets and longer, 5/2, shorter than a quaver, a triplet) is written as the letter plus its exact length in crotchets in brackets, such as `s(5)`, `s(5/2)`, `s(1/4)`, `s(1/3)`. It is never rounded, guessed or dropped; it is shown in a different style with a tooltip and screen-reader text, and a notice above the measures counts them. (c) A held cell (a long note that began in an earlier beat) draws nothing, because the duration is already on the note's token. (d) Unresolved time (D-044) keeps `?` with no duration symbol. (e) The tones of a chord are joined by `/` and followed by one duration: `s/m:`. (f) A tie keeps the "tied" label; the tie-stop note is its own token with its own duration. (g) A crotchet is one quarter note whatever the time signature (durationTicks / divisionsPerQuarter), so in 6/8 a dotted-crotchet beat is `:.`. (h) The compact line has no separators and no bar-line glyph, because measures are already separate blocks. Chromatic and minor-key notes keep their letter names (U-002, U-003 stay open); the octave stays hidden (D-019); lyrics stay under their own note. **Parsing rule.** The grammar is a note letter (or the rest mark `_`) followed by exactly one duration group, matched longest first from the table `:-:-` (4), `:-:` (3), `:-` (2), `:.` (3/2), `:` (1), `.` (1/2), or a bracket fallback. The group is consumed whole, so `s:-:-d:` is s(4) then d(1), `s:-:d:` is s(3) then d(1) and `s:-d:` is s(2) then d(1). Whatever follows a group must start a new token. A leftover symbol is an error at its own index and nothing is skipped or guessed: `s:-:.` fails at the `.` (index 4), `s:-:-:` and `s:-:-:-` fail at the second `:` (index 5), and a leading `:-:` fails at index 0. Brackets for 3 or 4 crotchets are refused (`s(3)`: use `s:-:`). Rules live only in `src/presentation/compactNotation.ts`, which also has a parser (`parseCompactNotation`) for note-duration sequences; the parser is used by tests and is not used to draw the screen. (6) **Default and storage.** The default is Standard, so the experience does not change. The choice is kept in `localStorage` under `solfa-studio.notation-style` (`standard` or `compact`), written only when the user changes it. A missing, blocked or full store, or any other stored value, falls back to Standard without an error. Only this preference is stored: scores are still never stored, and the style is not part of a practice link. This is client data kept in the browser as D-001 allows. |
| **Rationale** | The user supplied the compact string and asked for a selectable style that keeps one musical engine. The owner then clarified the duration rules; the first reading is withdrawn because it treated the duration symbols as separators and introductions instead of attributes of the preceding note. |
| **Impact** | `src/presentation/compactNotation.ts` (symbols, tokens, widths, notice count, parser), `src/presentation/scoreViewModel.ts` (additive `ViewItem.crotchets`), `src/state/notationPreference.ts`, `src/components/ScoreView/NotationControl.tsx`, additive fields in `syllables.ts` and `formatNote.ts`, and `BeatCell.tsx` (compact tokens, no separator, dot or held dash), `MeasureBlock.tsx`, `ScoreView.tsx` (the compact-only notice), `App.tsx`, `App.css`, `printStyles.css`. Tests: `compactNotation.test.ts` (exact string, four patterns, the two extended patterns, longest-match parsing and error indices, sequences, unsupported durations, rests, comparison with every bundled sample and real files), `compactCss.test.ts`, `notation.test.ts`, `notationPreference.test.ts`. Open points: U-021. |
| **Source** | User request and correction, 2026-11-18. Amended by D-054 (2026-11-18): item (f) (the tie label is replaced by an arc) and the sentence that chromatic and minor-key notes keep their letter names, both for the compact style only. |
| **Note (2026-11-18)** | D-058: a compact token is now syllable + register marks + duration, for example `d':`, `s,:-`, `moh,.`. The parser accepts a run of one mark kind straight after a syllable and before the duration. Everything else in this entry is unchanged; the supplied exact string `s:.f.m.f.s.m.f:...d:-d:-` is written in octave 4 in C major, so it stays unmarked. |

### D-054 — Compact style: approved chromatic vocabulary, Do-based minor, rests, ties and SATB rows (amends D-053 (f); supersedes D-018 for the compact style)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the owner's instruction of 2026-11-18 for the approved vocabulary and the tie, SATB and rest representations. Applies to the compact style only. |
| **Decision** | (1) **Approved chromatic vocabulary (spelling exact).** `de` = raised Do, `ri` = raised Re, `fi` = raised Fa, `se` = raised Sol, `le` = RAISED La, `moh` = lowered Mi, `loh` = LOWERED La, `toh` = lowered Ti. It is `toh` not `tah`, `moh` not `me`, `loh` not `le`; `le` is raised La and `se` is raised Sol. `re`, `ra`, `me`, `tah` and `so` are not syllables. (2) **Mapping.** Read from the actual pitch against the major scale built on Do (the engine's `majorDegree`): (degree, alteration) (1,+1) de, (2,+1) ri, (4,+1) fi, (5,+1) se, (6,+1) le, (3,−1) moh, (6,−1) loh, (7,−1) toh. The existing enharmonic readings stay: (3,+1) fa, (7,+1) do, (4,−1) mi, (1,−1) ti. **No approved mapping:** lowered Re (2,−1), lowered Sol (5,−1), every double alteration (±2 or more) and every other combination. Nothing is invented for them and no neighbouring natural pitch is substituted. The same syllables apply in major and minor, decided from the pitch, the key signature, its accidental and the movable-do reference, never from the key's major/minor label alone and never by string replacement. (3) **Minor keys are Do-based on the minor tonic.** Do is the minor tonic (the 6th degree of the relative major: A for 0 fifths, E for 1 sharp, C for 3 flats) and each pitch is read against the major scale on that tonic. The natural minor scale is `d r moh f s loh toh d`. The raised seventh (harmonic) is plain `t` and the raised sixth (melodic) is plain `l`. Unknown mode is still read as major with the existing notice. This resolves U-003 and U-002 for the compact style only. (4) **Not yet supported.** A pitch whose alteration has no approved syllable is shown by its letter name with its accidental (for example D♭), followed by its normal duration symbols, with a dashed underline. The exact status text is **Not yet supported — under consideration** (em dash included). It is the token's tooltip and part of its screen-reader text, and one compact-only notice above the measures counts the notes: "N notes use a chromatic alteration that has no approved sol-fa syllable yet: Not yet supported — under consideration. They are shown by pitch name; the pitch, the score data and playback are unchanged." This is a notation compatibility warning, never an import failure. It is distinct from a rest (`_`), a missing note (empty cell) and unresolved time (`?`). Microtones keep letter names as before. Score pitch data is never changed. In minor scores a compact-only note says: "Minor keys are read Do-based on the minor tonic (natural minor: d r moh f s loh toh d)." The shared notices about letter names for minor and chromatic notes describe the standard style and are not shown in the compact style. (5) **Rests.** A rest is `_` followed by the same six duration patterns (`_.`, `_:`, `_:.`, `_:-`, `_:-:`, `_:-:-`), a duration outside them keeps the bracket fallback (`_(5)`), and a whole-bar prelude rest in 4/4 is `_:-:-`. A rest is one token in the beat cell where it starts; the cells it covers draw nothing. Implied rests (D-044) are rests; unresolved time stays `?` and is not a rest. (6) **Ties.** The two notes stay separate tokens with their own durations. Nothing is merged and no data changes. A small CSS arc (borders only, never a text character, not part of the compact text or the parser grammar) ends the first token and begins the second, also across a barline. The arc follows the rule playback uses (`src/music/ties.ts`), so it is drawn exactly where playback holds a note on; a chord is tied per tone and the arc shows when any tone is continued. This replaces the small "tied" label in the compact style (amends D-053 (f)); screen readers hear "tied to the next note" and "tied from the previous note". The standard style keeps its label and has no arc. (7) **SATB.** Each part or voice is its own row with its own label and its own durations; simultaneous events share a beat column. `/` joins only the tones of a chord inside one voice (D-048) and is never made from separate parts. (8) **Scope.** These rules apply to the compact style only. The standard style is intentionally unchanged: it keeps letter names for chromatic and minor-key notes, which is why D-018's old Di Ri Fi Si Li table, U-002 and U-003 stay as they are for it. Phase B items (fermatas, bar lines, repeats, segno, D.S., coda), semiquaver and triplet symbols, rest glyph changes, octave marks and bar-line glyphs remain open (U-021). |
| **Rationale** | The owner approved the vocabulary and the Do-based minor reading, and asked that ties, rests and SATB rows be shown clearly. One engine (`majorDegree`) with a different reference for minor keeps a single conversion path; the standard style needs no change. Showing the pitch name and an exact status text for the unmapped alterations never loses or replaces musical information. |
| **Impact** | `src/music/solfa/majorKey.ts` (`minorTonic`), `syllables.ts` (vocabulary and mapping table), `convert.ts` (`compactSolfaForPitch`, used only by the compact path); additive fields on `ViewItem` (`tieNext`, `compactLetter`, `compactStatus`, `compactTones`, `compactAriaLabel`, `compactTitle`); `compactNotation.ts` (parser reads the new syllables longest first, notices, widths); `BeatCell`, `ScoreView`, `App.css`, `printStyles.css` (compact branch only). `solfaForPitch`, `formatNote` output and the standard DOM are unchanged. |
| **Source** | Owner instruction of 2026-11-18. |
| **Amendment (2026-12-16)** | D-102 (owner instruction) adds `me` = raised Mi: (3, +1) reads `me` and no longer `f`, and `me` is no longer rejected. The rest of this entry is unchanged. |
| **Note (2026-11-18)** | D-058: a compact token is now syllable + register marks + duration, for example `d':`, `s,:-`, `moh,.`. The parser accepts a run of one mark kind straight after a syllable and before the duration. Everything else in this entry is unchanged; the supplied exact string `s:.f.m.f.s.m.f:...d:-d:-` is written in octave 4 in C major, so it stays unmarked. |

### D-055 — Compact style: fermatas, barlines, repeats, endings and navigation markings (annotations only; playback of repeats and navigation superseded by D-062)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the owner's instruction of 2026-11-18, section 12. The display choices listed under U-022 remain open for review. The "playback unchanged" part for repeats, endings and navigation is superseded by D-062 (fermatas are still not held). |
| **Decision** | (1) **Annotations, never notes.** Fermatas, barlines, repeat signs, alternate endings, segno, coda, D.S., D.C., Fine and To Coda are read from MusicXML and kept as separate annotations of a note, rest, measure edge or measure. They are never sol-fa syllables, never duration symbols, never part of `compactRowText` / `compactBeatText` or the compact parser grammar, and never change a duration, an event or a measure boundary. Everything the importer accepted or rejected before is accepted or rejected the same way, with identical notes, rests, durations, pitches, ties and lyrics; the new fields are optional and additive (`RawNote/RawRest.fermata`, `RawMeasure.barlines/directions`; `NoteEvent/RestEvent.fermata`, `Measure.barlines/navigation`). They are carried through voice separation (every split part keeps the measure-level data; each event keeps its fermata; implied rests, unresolved time and the D-043 item 4 stand-in rest have none) and transposition. (2) **Fermata.** `<notations><fermata type>`: `upright` is above, `inverted` below, no type is recorded as `unspecified` and shown above. Distinct placements are kept in file order, so a note with both shows both. A fermata on a chord tone belongs to the chord's event. A fermata on a barline is kept on that bar and shown in the label row. A fermata on a grace note (left out, D-046) or on a cue note (turned into a rest) is not this part's sounding event: it is counted (`skippedNotes.fermatas`) and named in the fermata notice, never dropped silently. Compact display: a small inline SVG (arc and dot; no font, no image) over or under the token, `aria-hidden`, with the screen-reader text "fermata above" / "fermata below" on the token. A measure with any fermata above (below) reserves the same strip in every beat of every row, so the rows stay aligned. (3) **Barlines.** Each `<barline>` is recorded verbatim: location (`right` when absent; `left`; `middle` with the number of events before it), `<bar-style>` text, `<repeat direction times>` (times kept only when it is a whole number of 1 or more), `<ending number type>` and its text, and a barline fermata. Classification for display: no style or `regular` → single; `light-light` and `heavy-heavy` → double (style kept); `light-heavy` → final; any `<repeat direction="forward">` → repeat-start; `<repeat direction="backward">` → repeat-end, or repeat-end-final with `light-heavy` (MuseScore's final repeat; drawn as one repeat-end bar, both facts kept); any other style (`dotted`, `dashed`, `heavy`, `light`, `short`, `tick`, `none`) → other, style kept, drawn as the ordinary bar. A double barline is not a repeat; a final barline is not an ending; endings are kept separately. When parts disagree, the first part that writes an edge decides it. Compact display (CSS only, inside `.score--compact`): double = two thin lines, final = thin + thick, repeat-start = thick + thin + two dots, repeat-end = two dots + thin + thick; `N×` next to a repeat-end when the file gives `times`. A barline inside a measure is kept and named in the label row ("bar inside the measure: …") but not drawn at its place, because drawing it would move tokens. (4) **Alternate endings.** A volta label (`1.`, `1, 2.`, or the ending's own text) with a rule over the measures from `type="start"` to `stop` or `discontinue`. An ending with no stop closes at the repeat sign that ends it, at the next ending or at the last measure; no stop is written into the data. (5) **Navigation.** From `<direction>`: `<segno>`, `<coda>`, the `<sound>` attributes `segno`, `coda`, `dalsegno`, `dacapo="yes"`, `fine="yes"`, `tocoda`, and `<words>` that are exactly (case-insensitive) D.S. / Dal Segno, D.C. / Da Capo (each optionally "al Fine" / "al Coda"), Fine, To Coda. Other words ("dolce", "Allegro") are ignored as before. The words are kept verbatim for display. Position: the measure, and start / middle / end from the number of events before the direction. **Destinations are never guessed:** a D.S. goes to the segno whose id equals its `dalsegno` only when exactly one measure has that segno; a To Coda (and the coda leg of "al Coda") goes to the coda whose id equals its `tocoda` likewise; "al Fine" goes to the Fine only when exactly one measure has one; a D.C. goes to the start of the score only when the file says `dacapo="yes"`. Anything else (no id, an id that matches nothing or several measures, "al Coda" with no reachable coda) is shown as **destination not identified** and no link is drawn. Identical marks written in several parts are shown once (key: measure number, kind, id, text). Compact display: segno and coda as small inline SVG glyphs with sr-only "Segno" / "Coda"; D.S., D.C., Fine and To Coda as their words in a small label row above the measure, with the resolution ("→ segno at measure 5", "→ start of the score", "destination not identified") visible and in the tooltip; marks at the end of a measure sit at its right side. (6) **Playback investigated, not changed.** The timeline (`src/audio/timeline.ts`) is one flat list of beats per part on one shared measure grid, played at one tempo; highlighting is `{measureIndex, beatIndex}` into the written measures; looping uses written measure ranges. A fermata hold would need a per-beat tempo or a stretched grid shared by all parts, and the highlight and loop maths would have to follow it. Repeats, endings and D.S./D.C./coda jumps would need an expanded performance order with a beat → written-measure map for highlighting, looping and My Part, and a wrong or partial reading can loop forever or jump to the wrong place. Neither is done: the audio timeline is byte-identical with and without the markings (tested). Instead three playback notices are shown, in **both** styles because they are about what is heard: `repeats` (existing text, unchanged, triggered only by repeat signs and endings as before; a double or final barline never triggers it), `fermatas` ("This score has N fermata(s) (measures …). They are shown in the compact notation but playback does not hold them: every note plays at its written length.", plus the count on grace or cue notes) and `navigation` ("This score has navigation markings (… : measures …). They are shown in the compact notation but not followed: playback plays the measures once, in written order, from start to end."). (7) **The one standard-visible change.** The standard style draws none of these markings; its measure DOM is byte-identical. The only change it can show is the fermata and navigation notices, and only for scores that contain such markings. The bundled samples show none. |
| **Rationale** | The owner asked that these markings be preserved and shown clearly, never treated as notes, and that playback limits be stated rather than faked. Recording the file's facts verbatim and resolving destinations only by explicit ids keeps the meaning and never invents a jump. |
| **Impact** | `src/import/types.ts`, `parseMusicXml.ts`, `splitVoices.ts`; `src/music/types.ts`, `buildScore.ts`; `src/presentation/scoreViewModel.ts` (`ViewItem.fermata*`, `ViewMeasure.bars/marks/endingSpan/fermataAbove/fermataBelow`, `classifyBarline`, notices), new `src/presentation/markings.ts` (labels); `BeatCell.tsx`, `MeasureBlock.tsx` (compact branch only), `App.css`, `printStyles.css`. Tests: `src/presentation/__tests__/markings.test.ts`, `markingsRealScores.test.ts`, `src/components/ScoreView/__tests__/markings.test.ts`, `compactCss.test.ts`. Open points: U-022. |
| **Source** | Owner instruction of 2026-11-18, section 12. |

---

### D-056 — "Find music to practise" guide: MusicXML explained, verified sources, linked starter scores

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Proposed |
| **Decision** | (1) **Guide.** A `<details>` section "Find music to practise" sits at the end of the import panel (`src/components/ScoreImport/FindMusicGuide.tsx`, data in `musicSources.ts`). It is open for a visitor with no score, closed once a score is loaded, and never changed automatically after the user opens or closes it. Nothing is stored. It is hidden in print. It explains MusicXML in plain words (and that a PDF is not MusicXML), lists sources, lists starter scores, gives the seven import steps with the real control label ("Choose a MusicXML file"; there is no button named "Import MusicXML") and the accepted extensions `.mxl`, `.musicxml`, `.xml`, and has a "Go to import" button that focuses the file input. A PDF or unsupported-extension error shows a sentence and button that open the guide (importer codes and messages are unchanged). (2) **Only verified sources are called download sources.** Status of each source, as of 2026-11-18: <br>• **OpenScore Lieder on GitHub** (github.com/OpenScore/Lieder, commit 38c5db510224): VERIFIED. README states CC0; each song folder holds the MuseScore original and a MusicXML `.mxl`; the `.mxl` files carry `<rights>OpenScore (CC0)</rights>`. All 1,462 `.mxl` were run through the importer: 627 import, most failures are piano parts (a voice moving between staves, more than four voices on a staff). <br>• **fourscoreandmore.org/openscore/**: NOT REACHABLE from the build sandbox, not verified. Shown as the OpenScore home page, "not checked yet". <br>• **musicxml.com example set**: NOT REACHABLE, not verified. Shown as test and learning files, format and licence "not checked". <br>• **musescore.org**: NOT REACHABLE, not verified. Described as free notation software with a MusicXML/MXL export option. Known indirectly: hundreds of imported real files say in `<software>` that MuseScore 2, 3 or 4 exported them. No menu path is given. <br>(3) **Starter scores, links only.** Five CC0 songs for voice and piano from OpenScore Lieder, pinned to commit `38c5db510224d9facdc4b08d741fc788cfb58ea8`: An Laura (3/4, 4 measures), Der Winter (2/4, 9), An eine Blume (6/8, 8), Mollys Abschied (Beethoven, 4/4, 11), An einer Freundin Geburtstag (2/2, 9). Each was downloaded from the pinned URL, is a ZIP with a MusicXML rootfile and `<rights>OpenScore (CC0)</rights>`, is byte-identical to the copy in the full-corpus test set, and imports. Nothing is bundled in the app or repository. No verified CC0 hymn or SATB set exists yet; the guide says so and points to the built-in samples (Alleluia, Evening Song). Bach chorales (CC BY-NC-SA) and MuseTrainer/maialib scores (no clear per-score licence) are not listed. (4) **Offline.** Practice never needs a network. Only the guide's links do, and each says "(opens a website; needs internet)". <br>**Beta readiness.** Tested end to end in real Chromium, fresh storage, at 360x740, 768x1024 and 1280x800: the browser downloaded every starter from raw.githubusercontent.com, "Go to import" focused the file input, the downloaded file imported, the score showed, Play started, one `aria-current` per row, and the guide collapsed. Offline reload (service worker) loaded a built-in sample and an already downloaded starter. NOT tested, and still needing external software or internet: opening the three external websites; MuseScore export; finding SATB or hymn material; many OpenScore files with complex piano parts do not import yet (627 of 1,462 do). Beta readiness is therefore claimed only for the listed starter path, not for the three external sites. |
| **Rationale** | A first-time user may not know what MusicXML is or have any file. Presenting unverified pages as download sources would risk sending users to formats the importer cannot read, or to unclear licences. |
| **Impact** | New `src/components/ScoreImport/FindMusicGuide.tsx`, `musicSources.ts`, `__tests__/findMusic.test.ts`; edits to `ImportPanel.tsx`, `ImportErrorBox.tsx` (optional `onOpenGuide`), `App.css`, `print/printStyles.css`. No importer, audio, sol-fa or view-model change. No new dependency. **Amended by D-088 (2026-11-27; also the guide stays open after a library load):** the list of GitHub source URLs and the five linked starter scores were replaced by a local search of a bundled CC0 music library, and the five starters moved into that library. The MusicXML explanation, the seven import steps and the "Go to import" button are unchanged. |
| **Source** | Owner instruction of 2026-11-18, section 14. |

---

### D-057 — "Suggest a Feature" link in the footer (Tally)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Proposed |
| **Decision** | The app footer shows a short "Suggest a Feature" section (`src/components/SuggestFeature.tsx`): a lightbulb icon link to the published Tally form `https://tally.so/r/4a7O8r` (`target="_blank"`, `rel="noopener noreferrer"`), with one sentence explaining that ideas help shape future work. It is a plain external link: no embed, no in-app form, no backend, no network request on load, nothing stored, hidden in print. When `navigator.onLine` is false at click time, navigation is prevented and a role=status message says the user must reconnect and that nothing has been sent. No success message exists. Tally is not precached by the service worker. Accessibility (verified in Chromium, 360x740 and 1280x800, light and dark, with and without a score): the link is the last tab stop in DOM order (after the page content, before the browser UI), 44px high, accessible name "Suggest a Feature (opens a website in a new tab; needs internet)", 3px focus outline (light #b45309, 5.02:1 on white and 4.53:1 on the page background; dark #fbbf24, 9.41:1 and 10.68:1), muted text 6.09:1 light and 8.83:1 dark, link text 14.67:1 and 13.49:1. The empty status region stays rendered (not `display:none`) so later text is announced. Not tested: the real form (tally.so is unreachable from the build sandbox); `navigator.onLine` can be true on a network with no internet, in which case the browser shows its own load error in the new tab. |
| **Rationale** | Beta users need a low-effort feedback route that does not weigh on offline practice. |
| **Impact** | New `SuggestFeature.tsx`, `__tests__/suggestFeature.test.ts`; edits to `App.tsx` (footer) and `App.css`. No importer, audio, sol-fa or view-model change. No new dependency. |
| **Source** | Owner instruction "Suggest a Feature for Beta Users". |
| **Amendment** | The heading and link text now read "Feature Requests & Feedback", the supporting text "Have an idea, found a problem or want to share your experience? Help us make Solfa Studio better.", and the accessible name "Feature Requests & Feedback (opens a website in a new tab; needs internet)". The offline message reads "You're offline. Reconnect to the internet to send a suggestion or feedback. Nothing has been sent." URL, new-tab behaviour and offline handling are unchanged. The exported identifiers keep their old names. The external Tally form itself was not edited from the repository (no access); its title and questions remain the owner's action. |

### D-058 — Octave-aware sol-fa: register marks `d'` / `d,` (both styles at the time; one layout since D-089), from the sounding pitch (supersedes D-019, resolves U-004)

| Field | |
|---|---|
| **Date** | 2026-11-18 |
| **Status** | Accepted by the owner's instruction of 2026-11-18 ("octave-aware sol-fa recognition"). The reference register in item 3 is the rule in force and is listed in U-024 for the owner's confirmation. **Amended 2026-11-19 (Option B approved by the owner): items (3) and (7) below are superseded by the amendment row; everything else stands.** **Clarified 2026-11-19 by the owner: step D of that amendment (the containing octave) is superseded by the nearest-tonic rule in the next row.** |
| **Decision** | (1) **Root cause.** The sol-fa engine returned the degree and alteration only (`solfaForPitch`, `compactSolfaForPitch`, `majorDegree`: "Octave is ignored"), and the view model hid the octave by convention (`conventions.octave = hidden`, D-019; `octaveDisplay()` returned null; chords always null). The `<octave>` value was kept in `Pitch` and used by playback, so a note sounded in its true octave while the sol-fa on screen could not show it: a melody that spans two octaves looked like one. Playback had no defect: `midiNumber` is `(octave + 1) * 12 + step + alter`, plus `soundingOffset(part)` once (D-050); the new tests confirm display and playback agree for every tone. (2) **Marks (the owner's wording).** Curwen marks written AFTER the syllable or letter: an apostrophe for one octave up (`d'`), a comma for one octave down (`d,`); two octaves are two marks (`d''`, `d,,`); never mixed. No dots, no octave numbers, no superscripts. Standard style: `Do'`, `Sol,`, `F♯'`, with a small suffix span; chords mark each tone (`Do/Mi'`). Compact style: syllable, marks, then duration (`d':`, `s,:-`, `moh,.`); `,` and `'` are not duration symbols. Screen readers hear "Do, upper octave", "Sol, two octaves down". (3) **Reference register. [SUPERSEDED 2026-11-19 by the Amendment row: the reference is now part-relative; the fixed octave-4 text is kept as history.]** The unmarked register is the tonic octave that begins on the tonic LETTER in scientific octave 4 (the middle-C octave): Do is C4 in C major, G4 in G major, F4 in F major, B♭4 in B♭ major; a minor key uses its minor tonic (A minor: A4), as the compact style already does (D-054). A note's register is `floor((diatonicIndex(note) - diatonicIndex(Do)) / 7)` with `diatonicIndex = 7 * octave + letter (C = 0 .. B = 6)`. It is the same letter distance that gives the degree, so degree and register cannot disagree. It depends only on the note's own pitch and the key in force at that note (a key change is respected), never on order, direction or staff position. NO repository source defined the unmarked register, and external sites could not be reached from the sandbox, so this rule is an explicit choice, flagged in U-024. (4) **Enharmonic readings keep the sounding register.** A raised seventh shown as Do (B♯4 in C) is `d'`; a lowered Do shown as Ti (C♭4 in C) is `t,`; E♯ as Fa and F♭ as Mi keep their letter's register. A note shown as a letter name (no syllable) is marked by its own letter. Microtonal pitches carry the register of their letter too. (5) **Sounding frame (D-050).** For a transposing part the degree stays in the written frame (as before) but the register is computed from the SOUNDING pitch against the SOUNDING tonic: the sounding letter shift is `<diatonic>` plus 7 per `<octave-change>` (when `<diatonic>` is absent it is the usual interval of the `<chromatic>` semitones, for example -2 is one step down). A horn in F with written C5 sounds F4 in F: `d`. A tenor written an octave up (`<octave-change>` -1) with written G4 sounds G3: `s,`. (6) **Clefs and octave lines are display-only.** MusicXML 4.0 (`schema/musicxml.xsd`): "The clef-octave-change element is used for transposing clefs. A treble clef for tenors would have a value of -1" and "The octave shift type indicates where notes are shifted up or down from their true pitched values because of printing difficulty. Thus a treble clef line noted with 8va will be indicated with an octave-shift down from the pitch data indicated in the notes." The `<pitch>` is the true pitch, so the importer applies nothing for them (it never read them). Real files confirm it: in an 8va passage of a lieder file the pitch data reads C6 to A6, in an 8vb passage B0 to G4 (checked in the corpus tests). (7) **Key shifts. [SUPERSEDED 2026-11-19: with the part-relative reference the marks do not change under a key shift; see the Amendment row.]** Degrees are kept (D-005, D-037) and the marks are recomputed from the transposed pitches and the new Do. Because the reference is fixed to octave 4 of the tonic letter, a shift that moves the tonic across the B/C boundary can change marks: the C-major line C4 D4 E4 C4 is `d r m d`; shifted down to B major (Do = B4) it is `d, r, m, d,`. This is the expected consequence of the fixed reference, not a defect. (8) **Playback is unchanged.** Convention `octave` is now `{ status: 'decided', ref: 'D-058', value: 'curwen-marks' }`; the unused octave-number path (`ViewItem.octave`, the `<sub>` in `BeatCell`) is removed. |
| **Amendment (2026-11-19)** | **Amended 2026-11-19 (Option B approved by the owner): the fixed octave-4 reference is replaced by a part-relative reference.** The owner approved Option B: a movable, part-relative register convention. It is a notation-reference change only. Pitches, `<octave>` data, transposition (D-050) and playback frequencies are untouched; the degree and alteration of every note are unchanged; only the apostrophe and comma marks can differ. **Algorithm (A to G).** **A. Part.** A part is each Score part after the importer's voice and staff separation: each SATB voice, each split voice (`~n`), each staff of a two-staff part. The reference is computed from that part alone; no other part is read, so one SATB voice never fixes another voice's register. **B. Sample set.** The SOUNDING MIDI number of every sounded tone, one entry per attack: each note event's main pitch and each chord tone counts once. Not counted: rests (including implied rests), unresolved time (D-044), and tie continuations (a tone that playback holds on from the previous note, by the shared rule `toneContinuesTie` in `src/music/ties.ts`, the rule the timeline uses), so a long tied note counts once. Sounding MIDI = `midiNumber(pitch)` = `(octave + 1) * 12 + step semitones + alter` (`src/music/midi.ts`, the helper `src/audio/timeline.ts` uses) plus the part's `soundingOffset` (D-050). Microtonal alters count at their exact value. Durations do not weight the median. **C. Median.** Sort ascending; an odd count gives the middle value; an even count gives the mean of the two middle values (may end in .5). Equal-median candidates are therefore resolved by the mean, never by order of appearance. A part with no sampled tone has no reference and nothing to mark. **D. Reference Do per key (SUPERSEDED 2026-11-19 by the owner's clarification in the next row; kept as history).** For the key in force at a note (the major tonic, or the minor tonic for a minor key as in D-054; mode `unknown` is read as major), the unmarked register is the tonic octave [Do, next Do) that CONTAINS the median: the tonic pitch Do_k (tonic letter and alteration at scientific octave k, in the SOUNDING frame for a transposing part) with `MIDI(Do_k) <= median < MIDI(Do_k) + 12`. A median exactly on a Do belongs to the octave starting there. The same part median is used for every key of the part: a key change inside the score derives Do_k again from the same median and the new tonic. **E. Register of a note** = `floor((diatonicIndex(note) + shift - diatonicIndex(Do_k)) / 7)` with `diatonicIndex = 7 * octave + letter`: the formula of item (3) with the reference octave k from step D instead of the constant 4. The enharmonic adjustment (B♯ read as Do: +1; C♭ read as Ti: -1; not applied for letter-name display), the sounding-frame shift and the marks are unchanged: `'` per octave up, `,` per octave down, repeated for several octaves, never mixed. **F. Consequences.** A melody whose median lies between Do and Ti shows that whole span unmarked. A key shift moves every pitch and the median by the same interval and moves the tonic with them, so Do_k moves with it and the marks are identical (rule 8); the tests prove it for every shift the transpose feature offers on the bundled samples and on constructed phrases (the earlier fixed-reference example `d r m d` becoming `d, r, m, d,` in B major no longer occurs). `transposeScore` moves every pitch by exactly the shift in semitones (it only respells across the B/C boundary), and the median and Do_k are computed from sounding MIDI numbers, so no respelling difference was found. *(Superseded by the next row: under the containing-octave step D the Alleluia bass, median D3 in G major, read its tonic as `d'` against G2; the nearest-tonic rule reads it as `d` against G3.)* **G. Determinism cases (tested; the single-note, B3/C4 and long-tied-note examples below are superseded by the next row).** A single-note part: that note is unmarked. Two notes an octave apart (C4, C5; median 66): `d d'`. An even count whose mean is exactly on a Do belongs to the octave starting there. A long tied note counts once. Chords count each tone. A part spanning three octaves gets double marks at the extremes. A part made only of rests has no reference and nothing to mark. Implied rests and unresolved spans are ignored. **Implementation.** `partReferenceMedian` / `partReferenceMedians` and `referenceOctaveFor` in `src/music/solfa/register.ts`; `solfaForScore` and the view model's compact path both pass the part median (`referenceMedian`) to `registerOf`, so the standard and compact styles read the same reference (rule 5). `registerOf` without a median (standalone unit calls only) still uses octave 4 as a fallback; production paths always pass the median. |
| **Amendment (2026-11-19, clarified)** | **Clarified 2026-11-19 by the owner: the unmarked Do is the tonic pitch nearest the part's median; ties pick the lower tonic.** The owner's words: "I would choose the Do pitch nearest to the median, rather than simply the octave containing the median." This supersedes step D above (the containing octave, kept there as history). Steps A, B, C, E and G's other cases are unchanged: sampling, median, the register formula, the marks, the enharmonic and letter-name rules, the sounding frame, and key changes that derive Do again from the same part median. Pitches and playback are untouched. **D (new). Reference Do per key.** For the key in force at a note (major tonic; minor tonic for a minor key, D-054; mode `unknown` read as major; in the SOUNDING frame for a transposing part), let L be the highest tonic pitch with `MIDI(L) <= median` and U = L + 12 semitones (the next tonic up). Compute `dL = median - MIDI(L)` and `dU = MIDI(U) - median`. The reference Do is U if `dU < dL`, otherwise L (`dL < dU`, or `dL == dU`). Exact equidistance always picks the lower tonic; a median exactly on a tonic has `dL = 0` and picks that tonic. Medians ending in .5 are compared exactly, without rounding. Equidistance happens exactly when the median is 6 semitones above L. Notes below the chosen Do get commas and notes above it get apostrophes. **Worked examples (hand-computed).** Alleluia bass: G major, median D3 = MIDI 50, L = G2 (43), U = G3 (55), dL = 7, dU = 5, so Do = G3 and G3 is unmarked `d`; its first measure G3 G3 C3 G3 reads `d d f, d` (the containing-octave rule gave `d' d' f d'`). C major median F#4 = 66: dL = dU = 6, so Do = C4. Median 65.5: Do = C4. Median 66.5: Do = C5. **Consequences.** A part's unmarked span runs from about 6 semitones below to 6 semitones above the chosen Do, so a lone Sol (7 above the tonic) now reads `s,` one octave below the next Do. A voice whose median lies on the dominant (Alleluia tenor, median D4 in G major) reads against the Do above it. Transposition stability (rule 8) holds: a key shift moves the median and every tonic by the same interval, so `dL` and `dU` do not change and the marks are identical. **Implementation.** `referenceOctaveFor` in `src/music/solfa/register.ts` returns the octave of the chosen Do; everything else passes through `registerOf` as before. Tests: `partReference.test.ts` (below, at and above the midpoint, on a tonic, .5 values, all 30 tonics at every half step), `octaveRegister.test.ts` (Alleluia bass, every sample voice, SATB, key shifts, playback agreement, exhaustive engine against the independent oracle in `registerOracle.ts`, which searches all octaves for the nearest tonic). |
| **Amendment rationale** | The fixed octave-4 reference made the marks depend on which letter the key's tonic has: a bass line in C major sat entirely below Do and was full of commas, a line crossing the B/C boundary under a key shift changed its marks, and tenor and bass parts were marked against a register they never sing in. A per-part median follows each voice's own tessitura, keeps the marks stable when the same music is moved to another key, and needs no per-piece setting. Unweighted counting by attack keeps the rule deterministic and independent of rhythm. Measured on the 80 importable real files of the test corpus the share of marked tones fell from 15,178 of 23,001 (66.0%) to 7,277 (31.6%), with 0 mismatches against the independent oracle and against playback. |
| **Rationale** | A real imported hymn showed that the degree was found but the register was lost, so two octaves looked the same on screen. Fixing it in the engine (one pure function, `registerOf`, used by both styles) keeps display, notation styles and playback in one rule. Reading the register from the sounding pitch keeps what a singer reads equal to what they hear. |
| **Impact** | New `src/music/solfa/register.ts` (`registerOf`, `registerMarks`, `registerSpoken`, `splitRegisterMarks`, `diatonicStepsOf`, `referenceTonic`). `SolfaResult` and `CompactSolfaResult` gain `register` (additive; degree and alteration unchanged); `solfaForPitch` and `compactSolfaForPitch` take the part's transpose. `formatNote` adds the marks to `text`, `short` and the spoken label. `scoreViewModel.ts`: `ViewItem.registers` replaces `ViewItem.octave`; compact tone text and labels carry the marks. `compactNotation.ts`: the parser accepts and rejects marks as specified and `ParsedEvent.register` is new. `BeatCell.tsx`: marks drawn in `.note__reg` (print rule in `printStyles.css`). Tests: `register.test.ts`, `octaveRegister.test.ts`, `registerOracle.ts`, `registerAgreement.ts`, and the real-score checks in `compactRealScores.test.ts` (an independent oracle recomputes every register from the source MusicXML and compares both styles and the playback timeline). No dependency, backend or importer change. |
| **Source** | Owner instruction of 2026-11-18 ("Implement and verify octave-aware sol-fa recognition throughout Solfa Studio"). |
| **Note (2026-12-01)** | Post-release corrections added tests for ascending and descending scales (`compactBeatGrouping.test.ts`). They passed without a code change: the register marks already followed the sounding pitch in both directions, so that commit adds coverage only. |

---

---

### D-059 — Floating practice toolbar: Play, Pause, Stop and Import always in reach

| Field | |
|---|---|
| **Date** | 2026-11-19 |
| **Status** | Proposed (awaiting owner review) |
| **Decision** | (1) **One state, one engine, one import path.** A `role="toolbar"` ("Practice controls") with four icon buttons (Play, Pause, Stop, Import a MusicXML file) is rendered by `PlaybackControls` and calls the same `startPlayback`, pause and `onStop` handlers as the inline transport; it reads the one `playbackReducer` status. Import calls a function that `ImportPanel` registers and that clicks the existing file input from the user's click, so the chosen file goes through the existing `importFile` pipeline; there is no second input. (2) **Availability.** Play: idle, paused, error (busy while the engine loads). Pause: playing only, and it keeps the position, so Play resumes from the same beat. Stop: playing, paused or loading (the inline Stop rule). Import: not while an import runs. Unavailable buttons use `aria-disabled` and stay focusable. One tab stop; arrow keys, Home and End move between buttons. (3) **Placement.** Shown only with a score. Desktop (64 rem and wider): fixed bottom right, 44 px targets. Tablet (40 to 64 rem): fixed bottom right, 52 px targets. Phone (under 40 rem): centred, directly above the existing fixed transport bar and the bottom safe area; the transport bar (with the tempo slider) is unchanged, so no control is lost, at the cost of one extra 54 px row. It is hidden on phones while a text-like input, select or the tempo slider has focus, or while the visual viewport is much shorter than the window (virtual keyboard). Hidden in print (`no-print`). (4) **Room.** `.app--has-transport` reserves 6 rem (10 rem on phones) plus the safe-area inset, and `.beat` scroll-margin keeps a followed beat clear of the bars. `MeasureBlock` now follows the lowest sounding cell of a measure when all rows fit in half the viewport, so the lower parts are not covered either. |
| **Rationale** | Play, Stop and Import were far from the score while practising. Reusing the handlers keeps playback behaviour, iOS audio unlock and import validation in one place. Stacking above the transport on phones keeps the tempo slider reachable while scrolling. |
| **Impact** | `FloatingToolbar.tsx`, `PlaybackControls.tsx`, `ImportPanel.tsx`, `App.tsx`, `MeasureBlock.tsx`, `App.css`. Tests: `PlaybackControls/__tests__/floatingToolbar.test.ts`. |
| **Source** | Owner request for a responsive floating practice toolbar. |

---

### D-060 — Key signature shown as written, and voices of one staff shown as voices (amends D-034, D-042, D-044, D-049, D-009)

| Field | |
|---|---|
| **Date** | 2026-11-20 |
| **Status** | Accepted |
| **Decision** | (1) **Key and mode.** A key signature does not say whether a key is major or minor (one sharp is G major or E minor), so `keyName` no longer turns a missing mode into "major". An explicit `<mode>major</mode>` or `minor` is shown as before ("G major · Do = G", "E minor"). When the mode is absent the summary reads "1 sharp · mode not specified · Do = G" ("No sharps or flats · mode not specified · Do = C"). A named mode other than major or minor (such as dorian) is kept in `KeySignature.modeName` and shown by name ("dorian mode"); its `mode` stays `unknown`. `fifths` and the file's mode are never rewritten. (2) **Sol-fa reference without a mode.** Conversion is unchanged from D-034: sol-fa needs a Do, so an `unknown` mode is converted with Do on the tonic of the major key with that signature. The summary labels this "Do = G" and does not call the key major; the `modeAssumed` notice (now under "Read more", D-061) says the file gives no major or minor and that Do is placed on the major-key note for the signature. Minor keys are unchanged (letter names, no Do). (3) **Voices on one staff.** The pipeline already keeps each voice as its own part for playback (D-042, D-044, D-049) and invents no staves, barlines, notes or labels; the file's structure is not changed. The view now says what those rows are: `ViewRow.sharedStaff` ({ name, voices, position }) is set for voices that share one staff of one source part. The first voice is drawn as before; the later voices carry `row--same-staff` and a dashed top border, so they read as further lines of the same staff and not as extra staves. Each row's accessible name adds "voice 2 of 3 on staff 1". Row labels (`1a`, `1b`), the playback parts and the mixer are unchanged. A keyboard part with one voice per staff is not marked, since those are two real staves. No Soprano, Alto, Tenor or Bass label is given unless the file names the part so (D-009, D-043) or the user assigns one (U-020). The `sharedStaff` notice wording now says "its own line under its staff". |
| **Rationale** | Showing "G major" for a signature with no mode misstates the file, and the same signature can be minor. The per-voice rows are needed for playback and per-voice sol-fa, so the fix is in how they are presented, not in the model. |
| **Impact** | `types.ts` (`modeName`), `buildScore.ts`, `scoreViewModel.ts` (`keyName`, `keySummaryText`, `ViewRow.sharedStaff`), `MeasureBlock.tsx`, `App.css`, `printStyles.css`. The test for a missing mode now expects the new text (requirement change). Tests: `ScoreView/__tests__/importSummary.test.ts`. |
| **Source** | Owner requirements of 2026-11-20 (key and mode accuracy, preserving staff and voice structure). |

---

### D-061 — Compact import summary; one-sided-lyrics notice removed (amends D-034, D-042)

| Field | |
|---|---|
| **Date** | 2026-11-20 |
| **Status** | Accepted |
| **Decision** | (1) A voice without lyrics is simply shown without lyrics: the `sharedStaffLyrics` notice ("On staff 1, this file attaches the lyrics to only one of the two voices ...") and its helper are removed. Lyrics are still never copied between voices (D-042 item 4). (2) Every `ViewNotice` has a `level`. `warning` notices stay visible under the facts: minor-key letter names, repeats, fermatas and navigation not followed in playback, left-out grace or cue notes, parts not read, incomplete playback. `info` notices (mode not specified, key changes, letter names for chromatic or microtonal notes, more verses, shared staves, shared-staff and implied rests, inferred pickup) are in a closed `<details>` "Read more" and are not shown when there are none. (3) In the import error box the numbered steps and the next step stay visible and the extra notes are under "Read more". Failures and unsupported-structure errors are not changed. |
| **Rationale** | The summary should show what affects the user and keep how the file was read one click away. |
| **Impact** | `scoreViewModel.ts`, `ScoreSummary.tsx`, `ImportErrorBox.tsx`, `App.css`. Tests edited: `multiStaff`, `multiVoice`, `sharedStaffHardening` (lyrics notice now absent), `scoreViewModel` (see D-060). |
| **Source** | Owner requirements of 2026-11-20. |

---

### D-062 — Playback follows repeats, alternate endings, D.C., D.S., Fine and To Coda/Coda (supersedes D-036 item 2 and the playback part of D-055; amends D-043 item 3)

| Field | |
|---|---|
| **Date** | 2026-11-21 |
| **Status** | Accepted by the owner's requirement of 2026-11-21, section 4 |
| **Decision** | (1) **Play order.** A new pure module `src/audio/playOrder.ts` turns the barlines and navigation marks read by D-055 into the list of measures played, in order (`buildPlayOrder`, `playOrderOf(score)`). With no supported marking the order is 0, 1, 2, ... and the timeline has exactly the shape it had before. (2) **Followed (each has a test).** A `<repeat direction="forward">` on a left barline and a `<repeat direction="backward">` on a right barline; `times` is the total number of plays (default 2; capped at 99 and reported); a backward sign with no forward sign returns to the start of the score, or to the measure after the previous backward sign; nested repeats; alternate endings with numbers "1", "1, 2", "1-3" or "1." (a group of endings runs from its `start` to its `stop` or `discontinue`; a new group starts after a measure with no ending or when a number comes again); a backward sign that closes an ending of a repeat that has no `times` goes back once for every ending number the group names; D.C., D.S. (to the segno with the same id; with no id only when the score has one segno), Fine, To Coda (to the first coda after it with the same id, or any coda when it has no id) and Coda, with "al Fine" and "al Coda". (3) **Not repeated after a jump.** After a D.C. or D.S. repeat signs are not taken again and, in a group of endings, the ending with the highest number plays. Fine stops playback after a jump unless the jump said "al Coda"; To Coda is taken only after a jump and unless it said "al Fine"; a D.C. or D.S. is taken once from its measure, which bounds the number of jumps. (4) **Measure level.** D.C., D.S., Fine and To Coda take effect at the end of the measure that holds them, segno and coda at its start. A repeat sign anywhere but a left forward or right backward barline, a barline in the middle of a measure, and "D.S./D.C. with repeats" are not followed. (5) **Visual only.** Bar styles are never read: double, heavy-heavy, light-heavy (final), dashed and the like do not repeat or jump. Only `<repeat>`, `<ending>` and the navigation marks do. (6) **Malformed input.** A D.S. with no matching segno, or a To Coda with no coda after it, is ignored and named in the notice; an ending number that cannot be read makes its measures play on every pass (reported); an ending with no `stop` runs to the next ending start or the end; a score whose order would pass 20 000 measures is cut there and reported. Nothing loops: each repeat sign plays at most 99 times, each D.C./D.S. once, each To Coda once. (7) **Timeline.** `buildTimeline` lays the measures end to end in play order, so a repeated measure has several passes: notes, beat cells (`beatStarts`) and ties follow the order, and the scheduler is unchanged apart from the loop region. `Timeline.playOrder` and `slotStartBeats` exist only when the order differs from the written one. `measureStartBeats[m]` is the start of the first pass of measure m (a measure never played points at the one before). `PlaybackPosition.beat` is the position in the played sequence. The highlight stays `{ measureIndex, beatIndex }`, so it jumps with the music; seeking to a measure goes to its first pass; the cursor, My Part, mix and tempo are unaffected. A loop over measures a to b is one pass from the first pass of a to the end of the first pass of b after it, and does not repeat a repeat inside it. (8) **Notices.** The `repeats` and `navigation` notices now say that playback follows them and name any jump that cannot be followed with its measure number. They stay warnings (D-061 keeps them in the open). |
| **Rationale** | The owner asked for playback that respects the written order and the composer's instructions, with ordinary double barlines kept visual, no infinite loops and consistent highlighting after jumps. Unrolling the order into the timeline keeps the scheduler, the highlight and the loop on one linear beat axis. |
| **Impact** | New `src/audio/playOrder.ts`; `timeline.ts`, `types.ts`, `scheduler.ts` (loop region only); `scoreViewModel.ts` (notices). Tests: `src/audio/__tests__/playOrder.test.ts`, `playOrderPlayback.test.ts`, `playOrderCorpus.test.ts` (W3C 45a-45k and real lieder, Bach and piano files, corpus-gated). Tests edited: `markings.test.ts` (presentation: the "timeline is identical" check now uses only the markings that stay visual, since repeats and navigation do change the timeline; the navigation notice wording), `components/ScoreView/__tests__/markings.test.ts` (notice text "not followed" is now "Playback follows ..."), `import/__tests__/compatFollowup.test.ts` (45b: expected order 1, 2, 1, 3, 4 and the new notice text). No weakened assertion. Not changed: fermatas are still not held (U-007, U-022). |
| **Source** | Owner requirement of 2026-11-21, section 4. |

---

### D-063 — Mute removed, Solo is a multi-select, Back to Top control (amends D-036 item 6; D-059 unchanged)

| Field | |
|---|---|
| **Date** | 2026-11-22 |
| **Status** | Accepted by the owner's requirement of 2026-11-22, sections 6 and 7 |
| **Decision** | (1) **Mute removed.** `PartMixer` shows one Solo button per part and the "My part" choice. `PartMixState` is `{ soloed }`; the `toggleMute` action and the `muted` flag are gone. Mute was never stored, saved or part of a practice link, so there is no persisted state to migrate. (2) **Solo is a multi-select.** Each Solo button toggles only its own part (`toggleSolo`); pressing one never clears another. `partGains`: with no solo every part sounds (at the "My part" levels when a part is chosen, D-036 item 6); with one or more solos exactly the soloed parts sound at full gain and the rest are silent; clearing every solo restores the previous levels. A solo overrides "My part" while it is on, as before. (3) **Live.** Changes reach the engine through `setMix` on every state change and ramp the part gains (no restart, no click; tempo and position unchanged). Solos chosen before the first Play are applied when the engine is created. (4) **Back to Top.** `src/components/BackToTop.tsx`, rendered by `App`, is a 44 px icon button labelled "Back to top". It is not drawn while `scrollY` is at most 240 px and appears after that. Activating it scrolls to the top (smoothly, or at once under `prefers-reduced-motion`) and moves focus to the page title, so keyboard users keep their place when the button disappears. It is `position: fixed` at the bottom left (`z-index` 8, below the toolbar at 9 and the transport bar at 10). The practice toolbar stays where D-059 put it (bottom right, or centred above the transport bar on phones). On phones with a score the button sits at the toolbar's height (`4.6rem` above the bottom) so it clears the transport bar. It is left out of printing. (5) **Follow-scroll.** During playback each beat scrolls the sounding cell into view, which would undo Back to Top at the next beat. Back to Top therefore pauses that follow-scroll (`followScroll.ts`) until a sounding cell is in view again, after which following resumes as before. |
| **Rationale** | Mute and Solo overlapped, and a single-select Solo could not play two parts together, which choirs need (for example soprano and alto). Back to Top helps on long scores without taking space from the score; the bottom left corner is free of the toolbar at every width. |
| **Impact** | `mix.ts`, `types.ts`, `playbackState.ts`, `PartMixer.tsx`, `MeasureBlock.tsx`, `BackToTop.tsx`, `followScroll.ts`, `App.tsx`, `App.css`. Tests edited (requirement change): `mix.test.ts` (the "silences muted parts", "solo wins over mute" and "keeps muted parts silent while my part is chosen" cases are removed because Mute no longer exists; the solo and my-part cases are kept and extended), `playbackState.test.ts` (the reset shape no longer has `muted`; the toggle test covers solo alone; the failure test and the missing-part test use `toggleSolo` instead of `toggleMute`), `engine.test.ts` (the first `setMix` call soloes the second part instead of muting the first, with the same expected gains). Tests added: `soloMixer.test.ts`, `backToTop.test.ts`, `followScroll.test.ts`, and solo combinations in `mix.test.ts` and `playbackState.test.ts`. |
| **Source** | Owner requirement of 2026-11-22, sections 6 and 7. |

---

## Unresolved Decisions

These items must not be implemented until each is resolved. When a decision is made, move the entry to the Accepted or Proposed section above, record the date and rationale, and update `solfa-rules.md`.

---

### D-064 — Selectable seasonal themes (extends D-053's preference pattern; D-015 print unchanged)

| Field | |
|---|---|
| **Date** | 2026-11-22 |
| **Status** | Accepted by the owner's requirement of 2026-11-22, section 8 |
| **Decision** | (1) **Themes.** Standard (default, unchanged), Christmas (evergreen, red, gold), Halloween (orange and purple; friendly pumpkins and leaves only, nothing scary), Easter (soft lilac and periwinkle, pastel flowers and eggs) and Holiday (warm red and gold, lights and stars). (2) **User choice only.** The theme changes only when the user picks it with the radio group in a new "Appearance" section above the import panel (visible before any score is loaded). It is never chosen from the date. (3) **Preference.** `src/state/themePreference.ts` follows `notationPreference.ts`: one key `solfa-studio.theme`, validated against the known ids, reads and writes never throw, an unknown or missing value gives the standard theme. It is not part of a practice link. `main.tsx` applies the saved theme to `<html data-theme>` before the first render so there is no flash; the standard theme has no attribute. (4) **Colours.** `src/themes.css` overrides only the surface, text, border, accent, barline and focus tokens, in `:root[data-theme='x']` for light and inside one `prefers-color-scheme: dark` block for dark. Light or dark still follows the device. The voice colours `--s --a --t --b` and the notation are not changed. (5) **Contrast.** `src/themes.test.ts` reads the real CSS and checks 23 token pairs for every theme in light and dark: text, muted text, headings, filled button text and the four voice colours at least 4.5:1, accent outlines and focus ring at least 3:1. (6) **Decoration.** One 28px strip at the end of the header, drawn as an inline SVG data URI in CSS (no asset request, no dependency), `aria-hidden`, `pointer-events: none`, no animation or transition (so nothing to reduce for `prefers-reduced-motion`). It sits in the header only, so it cannot cover the score, toolbar, transport or controls. The header rule takes a theme colour. (7) **Print.** `printStyles.css` resets the tokens for `:root[data-theme]` too and hides the strip; print stays black on white and the selector is not printed. |
| **Rationale** | Seasonal themes are decoration and must not reduce the readability of the score or the playback controls. Leaving the notation tokens alone and testing contrast from the CSS itself keeps that true as colours are edited. |
| **Impact** | `themePreference.ts`, `ThemeControl.tsx`, `ThemeDecoration.tsx`, `themes.css`, `main.tsx`, `App.tsx`, `printStyles.css`. Tests added: `themePreference.test.ts`, `themeControl.test.ts`, `themes.test.ts`. No existing test changed. |
| **Source** | Owner requirement of 2026-11-22, section 8. |

---

### D-065 — Microphone melody transcription: local YIN pitch detection, no new dependency (new feature; reuses D-013 lazy loading, D-036 playback engine and the import pipeline)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted by the owner's requirement of 2026-11-22, section 9 |
| **Decision** | (1) **Scope.** One singer or hummer, one note at a time. No polyphony and no harmonisation; the editable `Melody` (`src/transcribe/melody.ts`) is the single hand-over type a later harmonisation feature can take. (2) **Capture.** `getUserMedia` (echo cancellation and noise suppression off, auto gain on) and `MediaRecorder`, started only by the Start Recording button. The recording is decoded with `decodeAudioData` on an `OfflineAudioContext` and analysed after Stop, not live, so no AudioWorklet file is needed. Limit 60 s. (3) **Pitch.** A pure TypeScript YIN (`pitch.ts`): cumulative-mean-normalised difference, threshold 0.15, first dip then local minimum (so a strong 2nd or 3rd harmonic is not taken for the fundamental), parabolic interpolation, 70 to 1100 Hz. Audio is averaged down to about 12 kHz first. 64 ms window, 10 ms hop. (4) **Segmentation** (`segment.ts`). A frame is voiced when its level is at least a fraction of the loudest frame and YIN clarity is high enough; both depend on one Sensitivity setting (0 to 100, default 50). A 5-frame median removes single-frame octave slips. A new note starts only when the pitch stays more than 0.75 semitone from the note's median for 5 consistent frames, so vibrato up to about 50 cents and slow drift do not split a note. Voicing gaps up to 40 ms do not end a note, notes under 80 ms are dropped, the first 2 frames are ignored when taking the note's pitch. (5) **Notation** (`melody.ts`, `toMusicXml.ts`). Quantised to sixteenths at a tempo guessed from the median note length (66 to 131 bpm) and editable; silences under 0.15 s between notes are legato, not rests. 4/4, treble clef, key signature chosen as the major key with the fewest out-of-scale notes, written **without a `<mode>`** because the key is a guess (re-import shows "1 sharp · mode not specified", consistent with D-060; amended after review). Lengths with no single symbol and notes over a barline are split and tied. (6) **Editing.** Pitch (list, plus or minus a semitone), length, rest, add after, delete, octave shift of all notes, and "Find notes again" at another sensitivity or tempo (which replaces edits). (7) **Listening.** The recording through an `<audio controls>` element; the notes through `createEngine` (lazy, D-013) with a one-part `Timeline` from `playback.ts`. (8) **Score.** "Open in score" builds MusicXML, wraps it in a `File` and calls the app's normal `runImportPipeline`; "Download MusicXML" saves the same text. (9) **Loading.** The section is behind a button and `React.lazy`; the chunk is about 20 kB (7 kB gzip) and is not loaded until opened. |
| **Rationale** | YIN is small, well known and works on monophonic voice without a model download. Doing it in TypeScript keeps the app offline and free of dependencies (react and react-dom remain the only runtime dependencies). Going through MusicXML and the existing importer means a transcription is shown, played, transposed and printed by code that is already tested. |
| **Impact** | Analysis runs on the main thread after one paint: about 0.9 s for a full 60 s recording on a development machine, so several seconds on a slow phone. Kept (no Worker, no new file, offline shell unchanged); the 60 s cap bounds it. Revisit with a Worker if users report freezes. A recorder failure or device loss before Stop is shown at once with its real message. New `src/transcribe/` (`pitch`, `segment`, `melody`, `toMusicXml`, `playback`, `recorder`), `src/components/MelodyRecorder/`, `App.tsx`, `App.css`. Tests added: `transcribe.test.ts`, `accuracy.test.ts`, `melody.test.ts`, `recorder.test.ts`, `melodyRecorder.test.ts`. No existing test changed. Known limits are listed in the README. The service worker needed no change: it hashes and precaches every file in `dist/`, so the new chunk is cached and the version changes by itself. |
| **Source** | Owner requirement of 2026-11-22, section 9. |

---

### D-066 — Microphone audio stays on the device (privacy and offline stance for D-065)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted by the owner's requirement of 2026-11-22, section 9 |
| **Decision** | (1) Nothing is recorded until the user presses Start Recording; the browser's own permission prompt appears then and not earlier. (2) The recording is held in memory as a Blob, played from a local `blob:` URL, analysed in the page and never sent anywhere: no upload, no paid or external recognition service, no server. It is not saved: Discard, a new recording or leaving the page releases it, and the microphone is released on Stop, on error and on unmount. (3) Offline: all code is part of the precached shell, so recording and transcription work without a connection once the app has been opened online once. (4) If a future feature ever sends audio off the device it needs a new decision and explicit per-use consent. (5) Browser limits are stated to the user: recording needs a secure page (https or localhost), a browser with `MediaRecorder`, and the user's permission; denied, missing, busy and unsupported microphones each show their own message. |
| **Rationale** | Voice recordings are personal data. A local-only design is also what the app's offline direction already requires. |
| **Impact** | The recorder text says the recording is never uploaded. `recorder.ts` maps `getUserMedia` errors to messages. Tested with mocked `getUserMedia` and in headless Chromium with a fake device. |
| **Source** | Owner requirement of 2026-11-22, section 9. |

---

### D-067 — Tonic sol-fa for microphone transcriptions: key chosen by the user, same engine (extends D-065; reuses D-054, D-058, D-060)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Proposed (owner request of 2026-11-23, "Microphone Transcription: Tonic Sol-fa Conversion"; awaiting review) |
| **Decision** | (1) **One engine.** Sol-fa for a transcription comes from `compactSolfaForPitch` (D-054) through the score view's `compactTone`, so the list shows d r m f s l t, `de ri fi se le`, `moh loh toh` in minor, register marks `'` and `,` (D-058) and "Not yet supported" letter names exactly as the score does after "Open in score". No second conversion. (2) **Octave.** The unmarked Do is the app's part-relative rule: the tonic nearest the median of the melody's sounding notes, a tie going to the lower tonic. C4..C5 in C major has median 66, an exact tie, so C4 is unmarked and the result is `d r m f s l t d'`. The recorder has no special rule. (3) **Key.** The key guessed by `suggestKey` is not reliable (it cannot tell major from minor and prefers C on ties), so it is never presented as confirmed. Until the user picks a key, Do sits on the tonic of the suggested key signature (read as major, D-034, D-060) and the label reads "mode not specified" (D-034, D-060), with a note asking the user to choose. A selector (`Key of the melody`, major and minor, up to six sharps or flats) confirms the key; a new recording asks again, "Find notes again" keeps the choice. (4) **Live.** Sol-fa is computed from the melody and key on every render (`melodyToSolfa`, `src/transcribe/solfa.ts`); changing the key or editing a note updates it at once, and the key never changes pitches, lengths or order. Pitch names are spelled from the chosen key and mode by one shared function (`spellMidi`) that the list and the export both use: the notes of the key itself (its scale, and in minor the natural-minor degrees plus the raised 6th and 7th) get the letters the key gives them (D minor C♯, G minor F♯, G♭ major C♭, F♯ major E♯, D♯ minor C double sharp); any other note takes, in order, a plain letter, then the accidental the key leans to (sharps in C major and sharp keys, flats in flat keys), then the other one, then a double accidental, the first that has an approved syllable; a letter name shows only when no spelling has one. The recorded MIDI pitch never changes, only its name. (4a) **Deliberate difference from the score view.** For a confirmed minor key the recorder label reads "A minor · Do = A", while the score view reads "A minor". The recorder keeps "Do = ..." because it tells the singer where Do is in the Do-based minor reading (D-054); the score view is unchanged. A major key shows "Do = ..." in both. (5) **Export.** A confirmed key is written with `<mode>`; an unconfirmed one is written without it, as D-065 required. (6) **Hand-over.** `Transcription = { melody, key }` is the input a future harmony step takes; it must add parts and leave `melody` untouched. No harmony is generated, and the intro text calls SATB a planned extension. |
| **Rationale** | A transcription has no reliable key, so asking is more honest than guessing; reusing the compact engine keeps the on-screen sol-fa and the score identical (tested by export and re-import). |
| **Impact** | New `src/transcribe/solfa.ts`; `MelodyRecorder.tsx` (intro copy, key selector, sol-fa per note and as a line); `toMusicXml.ts` (`spellMidi`, optional `mode`); `scoreViewModel.ts` exports `CompactTone`/`compactTone`; `App.css`. One existing assertion changed: the intro sentence check ('asks permission' became 'will ask for microphone permission'). Standard style is not used here because it shows letter names for minor keys. |
| **Source** | Owner request of 2026-11-23. |

---

### D-068 — Pipe Organ as a second, selectable playback instrument (relates to D-036 item 5 and U-014)

| Field | |
|---|---|
| **Date** | 2026-11-20 |
| **Status** | Proposed (owner request for a Pipe Organ sound; sound not yet judged by ear) |
| **Decision** | (1) **Additive, no assets.** `src/audio/organ.ts` builds each note from four sine oscillators at 1x, 2x, 3x and 4x the note (organ 8', 4', 2 2/3' and 2'), with relative amplitudes 1, 0.5, 0.25 and 0.12, normalised to sum to 1. Partials above 0.45 x the sample rate are left out. (2) **Envelope.** Linear 50 ms attack, 200 ms release inside the note's length, peak 0.2, then the same stop gain as the default voice, so stopping fades over about 12 ms. All nodes are disconnected when the last oscillator ends. Four voices at peak through the 0.8 master gain reach at most 0.64. (3) **Default unchanged.** `playNote` in `src/audio/synthesiser.ts` is not edited and stays the default; its label is "Synth (triangle)". (4) **Selection.** An "Instrument" select in the Playback section offers "Synth (triangle)" and "Pipe Organ". The choice is stored under `solfa-studio.instrument` (`default` or `pipe-organ`) by `src/state/instrumentPreference.ts`, the same pattern as the theme (D-064). The engine takes it through `setInstrument`; new notes use the current instrument, notes already sounding finish in theirs, so changing it during playback does not stop or restart anything. (5) **Not a sampled organ.** This is a synthesised approximation, not a recording of a pipe organ. (6) **U-014 stays open** for the choice of a final, higher-quality voice; D-036 item 5 still describes the default voice. |
| **Amendment (post-release, private test hymn P)** | Envelope timing of both voices changed because the fade-out used to run inside the note's written length: at 80 beats per minute an eighth of a 9/8 hymn lasts 0.25 s, so the 200 ms organ release left almost no sustain and the level at each join of consecutive notes fell to 2 to 10 percent of the sustained level (offline render, measured by analysis, not by ear). Now the envelope holds its peak until the written end and the fade-out runs for the next ATTACK seconds (10 ms default, 50 ms organ; `ORGAN_RELEASE` equals `ORGAN_ATTACK`). A note that starts where the previous note of its part ends crosses over with it at a constant summed level. Onsets and durations are unchanged. The longer organ room-like release in item 2 no longer applies; the default voice's 60 ms release in D-036 item 5 is likewise 10 ms after the end. Tests: `src/audio/__tests__/legatoPlayback.test.ts`, `organ.test.ts`. |
| **Rationale** | Choirs rehearsing from the score expect a sustained, organ-like tone with clear pitch; stacked octave and twelfth partials give that without samples, new dependencies or a download. Keeping the original voice as the default and a separate module avoids changing what existing users hear. |
| **Impact** | New `src/audio/organ.ts`, `src/state/instrumentPreference.ts`; `engine.ts` (`setInstrument`), `types.ts` (`InstrumentId`), `PlaybackControls.tsx` (selector). Three existing test mocks of `PlaybackEngine` gained `setInstrument: vi.fn()` because the controls now call it. Measured by an OfflineAudioContext render in Chromium (partials, envelope, peak); nobody has listened to it. The floating toolbar has no selector. |
| **Source** | Owner request, Pipe Organ instrument. |

---

### D-069 — A whole-measure rest takes its length from its measure (amends D-023 and Requirement 8 criterion 11)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted by the project owner (approved with the Option 2 decision for D-045 amendment 3, as the independent whole-bar rest fix of Stage 1). |
| **Decision** | A rest written `<rest measure="yes"/>` (recorded as `RawRest.measureRest`) that has no `<type>` and whose length is not one supported note value (a bar of 9/8 is 2160 ticks at divisions 480, of 5/4 is 2400) is accepted when its `<duration>` equals the length its measure is required to have: one full bar of the time signature in force for a normal measure, or the measure's own written length for a measure treated as short (marked implicit, completing a pickup, or an inferred pickup). It becomes a `RestEvent` with `wholeMeasure: true` and a nominal `durationType` "whole"; `durationTicks` stays the authoritative length, so the beat grid, the timeline (silence for the full length) and both views behave as for any rest. If the duration differs from the measure length it is rejected with `MEASURE_DURATION_MISMATCH` ("The whole-measure rest in part P1 (Soprano), measure 1, voice 1 lasts 2400 ticks, but it must last a full measure of 9/8 (2160 ticks)."). Unchanged: a typeless rest without `measure="yes"` (or `measure="no"`) that has no single note value is still `DURATION_UNKNOWN_TYPE`; a rest with a recognised `<type>` is read as written; a typeless measure rest whose length IS one note value (4/4, 6/8, and 7/8 whose 3 1/2 crotchets read as a double-dotted minim) is inferred as before and carries no `wholeMeasure` flag. Nothing is invented: no rest is added and no length is changed. The compact notation shows such a bar by its existing bracket fallback and notice (`_(9/2)` for 9/8, `_(5)` for 5/4), because its six approved durations do not include it. |
| **Rationale** | 1,370 of the 1,538 real files in the compact corpus use `<rest measure="yes"/>`, and MuseScore omits `<type>` on it. In 4/4 and 6/8 the bar happens to be one note value; in 9/8, 5/4 and similar metres the file was rejected although it is well-formed. Taking the length from the measure is what the element means, and the check keeps a mis-sized rest from passing silently. |
| **Impact** | `parseMusicXml.ts` (reads the attribute), `types.ts` (`RawRest.measureRest`), `music/types.ts` (`RestEvent.wholeMeasure`), `buildScore.ts` (`toDomainEvent`, the check in `buildMeasure`). The D-043 item 4 shared whole-measure rest and D-044 implied and unresolved spans are unchanged (the shared copy keeps the flag). Requirement 8 criterion 11 and its documented limitations (requirements.md, design.md, D-023) were updated. Test: `wholeMeasureRest.test.ts`; `parseMusicXml.test.ts` ("typeless rest keeps durationType null") now also expects `measureRest: true`. |
| **Source** | Owner decision, Stage 1 (pickup inference and whole-bar rest). |

---

### D-070 — Clefs are read and carried to each measure (Stage 2, staff notation)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (Stage 2 staff-notation plan; awaits owner review with the rest of Stage 2). |
| **Decision** | A `<clef>` in `<attributes>` is read as `RawClef` (sign verbatim, `line`, `clef-octave-change`, staff from the `number` attribute, 1 when absent, and `eventIndex` like keys and times). It is never an error: a clef with no `<sign>` or a bad `number` is ignored, a bad `<line>` is read as absent, and unknown signs are kept. `buildScore` sets `Measure.clef` (the clef in force at the measure start, inherited from earlier measures; G, F and C without a line take 2, 4 and 3) and `Measure.clefChanges` (clefs between notes, with `eventIndex` of at least 1). A clef after the last note takes effect in the next measure, as a key does. A part split from a shared or multi-staff source gets the clefs of the staff its voice is written on (`Part.split.staff`), so in a two-staff SATB file S and A read the treble clef and T and B the bass clef. When the file gives no clef, the field is absent and nothing is invented; the renderer chooses a default and says so. |
| **Rationale** | Staff notation needs the clef of each part at each measure; reading it beside keys and times reuses the same position handling, and per-staff selection follows D-049. |
| **Impact** | `import/types.ts` (`RawClef`, `RawMeasure.clefs`), `parseMusicXml.ts`, `splitVoices.ts` (`withVoice` filters by staff), `music/types.ts` (`Clef`, `ClefChange`, `Measure.clef`, `Measure.clefChanges`), `buildScore.ts`. `transposeScore` spreads measures, so clefs are kept and not changed by a key shift. Test: `import/__tests__/clefs.test.ts`. |
| **Source** | Stage 2 plan, FEAT-002. |

---

### D-071 — Staff notation drawn by a custom SVG renderer, lazy loaded, shown beside or instead of sol-fa (Stage 2)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). |
| **Decision** | (1) **Renderer.** A custom SVG renderer in `src/staff/` (layout) and `src/components/StaffView/` (React), with no new dependency. Library options were measured by npm `unpackedSize`: vexflow 30.5 MB (MIT), opensheetmusicdisplay 2.6 MB (BSD-3, and a second MusicXML parse path beside ours), abcjs 6.0 MB (MIT), verovio 27.9 MB (LGPL-3.0). The custom renderer draws from our own `Score`, so it shows the transposed score and the playback position with no second parser. Built size: the lazy chunk `StaffView-*.js` is 33.63 kB raw, 12.07 kB gzip, plus `StaffView-*.css` 0.40 kB raw, 0.24 kB gzip. The main bundle went from 343.05 kB to 345.93 kB raw (110.14 kB gzip) because of the view-mode control and linking code; the renderer itself is not in it. (2) **Drawing choices.** Voices split from one source staff share a stave (voice 1 stems up, voice 2 down); other parts get one stave each; a bracket joins several staves and a brace marks one multi-staff part. The time signature is drawn as numerals (the model keeps no C or cut symbol). Beams are flat. When the file has no clef the renderer picks one from the part voice or median pitch; a TAB or unknown clef falls back to treble; percussion is drawn with treble positions. Lyrics show verse 1 only. Microtones are drawn as the nearest sharp or flat with `data-microtone`. There are no tuplet brackets (the model has no tuplet data). A voice span that is unresolved or silent is drawn as a dashed placeholder. (3) **View mode.** A "View" radio group in the tools section offers Sol-fa (default, unchanged), Staff and sol-fa, and Staff. It is stored under `solfa-studio.view-mode` by `src/state/viewModePreference.ts` (same pattern as D-053). The default markup of the sol-fa view is unchanged (no new attributes appear until a staff mode is chosen). (4) **Lazy loading.** `StaffView` is a `React.lazy` import mounted only in the two staff modes, behind a `Suspense` fallback with `role="status"`. The build's service worker lists the chunk and its CSS in its precache `FILES`, so the staff view works offline. (5) **Same score.** The staff receives `playScore`, the already transposed score, so a key change updates the key signature, pitches and sol-fa together. Playback position is passed to both views and marks the playing notes (`aria-current="true"`) and measure (`data-playing`). Both views show all parts: the sol-fa view has never filtered parts, and "My part", mute and solo only change what is heard, so the staff does not filter either. (6) **Both mode layout.** Interleaving a stave under each sol-fa measure would need the two layouts to agree on measure widths, so the staff section is placed above the sol-fa measures instead. A click or tap on a measure in either view sets a shared "picked measure" for the current score; both views mark it with `aria-current="location"` and a visible outline, and the other view scrolls to it. Measure numbers come from the same model in both views and match. Picking is pointer only; the staff measures are not keyboard stops. (7) **Follow scroll.** In "Staff" mode the staff follows playback; in "Staff and sol-fa" only the sol-fa view follows (as before), so two scrolls never compete and the staff highlight can be out of view. Both follow only when the playing item is out of the viewport and both honour `followScrollPaused` ("Back to top", D-063). (8) **Print.** The staff section prints in black on white, systems do not split across pages, and screen-only outlines are removed. Printing one part leaves the staff out (its section has a `data-part-id` that never matches), while "All parts" prints it. (9) **Mobile.** The staff width follows its container (ResizeObserver) and wraps into more systems, so it does not widen the page at 360 px; the view control keeps 44 px touch targets like the sol-fa style control. |
| **Rationale** | A choir singer who reads staff notation can follow the same transposed score with a familiar view, without a 2.6 to 30 MB library, a second parser or an LGPL dependency. Loading it only on demand keeps the first load almost unchanged. |
| **Impact** | New `src/staff/*`, `src/components/StaffView/*`, `src/state/viewModePreference.ts`, `src/components/ScoreView/ViewModeControl.tsx`. Changed `App.tsx` (lazy import, mode, picked measure), `ScoreView.tsx` and `MeasureBlock.tsx` (optional props only), `StaffView.tsx` (focus, select and follow props), `App.css`, `printStyles.css`. Tests: `staffView.test.ts`, `viewModePreference.test.ts`, `src/__tests__/appViewMode.test.ts`. No existing assertion was edited. Limits: no tuplet brackets, no cut-time symbol, flat beams, one lyric verse, no single-part staff printing, no keyboard access to measure picking. |
| **Source** | Stage 2 plan, FEAT-003 and FEAT-004. |

---

### D-072 — The staff shrinks, to a floor, when one bar is wider than a phone line (Stage 2)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). |
| **Decision** | `layoutForPixels` (`src/staff/layoutScore.ts`) lays the score out at the usual staff size (9 px per staff space, 7.5 below 520 px). If one measure is still wider than a line, the staff size is reduced by 8% steps down to 5.5 px per space until the line fits. Below that floor the line stays wider than the container and the staff view scrolls sideways. `StaffView` uses it. |
| **Rationale** | Real-browser checks at 360 and 390 px showed dense bars (Bach chorales with two voices per stave, a lied in 6/8) drawn wider than the screen, so the right-hand notes were cut off until the reader scrolled. |
| **Impact** | `layoutScore.ts`, `StaffView.tsx`, two tests in `layoutScore.test.ts`. Known limit: a few very dense bars still scroll at 360 px. |
| **Source** | Stage 2 plan, FEAT-005. |

---

### D-073 — Staff review fixes: shared accidentals, voices 3 and 4, default clef, keyboard picking, approximation notes (Stage 2)

| Field | |
|---|---|
| **Date** | 2026-11-23 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). |
| **Decision** | (1) **Accidentals** are tracked per staff and bar, not per voice: after each voice is analysed, `shareAccidentals` redoes them in onset order (ties by voice number), so a natural is printed in voice 2 after voice 1 sharpened the same note, and a sharp already printed by another voice is not repeated. (2) **Voices 3 and 4** on one staff keep voice 1 and 2 stem directions, but their rests stand two further spaces out (voice 3 above, voice 4 below). Their notes can still overlap those of voices 1 and 2, so a note above the staff says so when a staff has more than two voices; fully engraved four-voice staves are not attempted. (3) **Keyboard**: when a measure can be picked (the two linked view modes), each staff measure and each sol-fa measure is a tab stop and Enter or Space picks it, only when the measure itself has focus. Neither is a tab stop in the default sol-fa mode. This replaces the "no keyboard access" limit in D-071 item 6 and its Impact line. (4) **Default clef** of a part with no clef in the file is chosen from the part as imported, not from the transposed pitches: `StaffView` takes `clefScore` (the untransposed score, passed by `App`) and `analyzeVoice` uses its part. A shift of up to 6 semitones can no longer turn treble into bass. (5) **Approximation notices**: grace and cue notes are already reported by the `skippedNotes` notice (shown above both views, D-046). Tuplets are now counted while reading (`<time-modification>` on a note or rest, not on chord tones) into `Score.skippedNotes.tuplets` (absent when none; it does not change the existing grace and cue notice). The staff view alone, where the rhythm looks wrong, shows a note stating how many notes and rests are in a tuplet and that sol-fa and playback keep the true lengths. Flat beams get no notice: they are a drawing style, the rhythm they show is correct, and D-071 lists them. (6) **Accepted limits, tracked as follow-ups**: the staff shows every part whatever the mixer says (D-071 item 5), and a few very dense bars (B001, B097, the Requiem) still scroll sideways inside the staff at 360 px (D-072). |
| **Rationale** | Review of Stage 2 found a misleading accidental on shared staves, overlapping rests, a pointer-only control, a clef that could change on transposition and a silent tuplet approximation. |
| **Impact** | `layoutPart.ts` (`shareAccidentals`, `analyzeVoice` clef source, rest shift), `layoutScore.ts` (`clefScore` option, `layoutForPixels` fourth argument), `StaffView.tsx` (`clefScore`, key handling, note), `MeasureBlock.tsx`, `App.tsx`, `App.css`, `StaffView.css`, `parseMusicXml.ts`, `import/types.ts`, `music/types.ts`, `buildScore.ts`. Tests: `staff/__tests__/sharedStaffReview.test.ts`, and additions to `staffView.test.ts`, `notation.test.ts`, `graceCueAndChoirParts.test.ts`. No existing assertion was edited. |
| **Source** | Stage 2 review (2026-11-23). |

---

### D-074 — Title recognition: movement and work titles, first-page credit, file name, no placeholders (Stage 3)

| Field | |
|---|---|
| **Date** | 2026-11-24 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). |
| **Decision** | (1) The title comes from, in order: `work-title` and `movement-title` (joined as `Work: Movement` when both exist and differ; the longer one alone when one contains the other as whole words, ignoring case and punctuation, so a short movement such as "I" is joined to "Mass in B" rather than dropped), then the first-page `credit` with `credit-type` "title", then, when no credit has a `credit-type`, the credit in the largest `font-size` of at least 18 (MuseScore 2 and PianoXML exports), then the file name without its `.musicxml`, `.mxl` or `.xml` extension, then a placeholder, then "Untitled score". (2) Placeholder titles are never shown while any other source exists: "Title", "Untitled", "Untitled score", "Subtitle", "Composer", "Lyricist" and their Portuguese, Spanish, French, Italian and German forms (accent and case ignored), checked in every source. The list is closed: only these words in these languages are recognised, and any other text is kept as the title. A file whose only title is a placeholder is shown under its file name; the placeholder appears only when no file name is supplied. (3) Whitespace and line breaks in a title are squashed to single spaces. (4) A credit is read only with a `credit-type` title or a large font, so a lone copyright line is not taken. (5) The file name is passed through `ParseOptions.fallbackTitle` by `runImportPipeline`; samples and `parseMusicXml` called without it keep returning `null` when the file has no title. (6) Not done: `movement-number`, `credit-type` "subtitle" and "composer", `identification/creator` and splitting one file into movements. They are not part of the title (see Impact). |
| **Rationale** | Corpus survey (1,805 files): in 1,224 of the 1,462 lieder files `work-title` is the collection ("6 Lieder, Op.48") and `movement-title` is the song, so the old rule showed every song of a collection under one name. Symphony_9th shows the opposite case (work "Symphony No. 9", movement a tempo), so both are kept rather than choosing one. 10 files had no work or movement title but a typed title credit; 30 more had only untyped credits. MuseScore 3 writes "Title" as `work-title` in 11 files. A file name is a better title than "Title" or "Untitled score" because it is what the user chose and recognises. |
| **Impact** | `parseMusicXml.ts` (`readTitle`, `creditTitle`, `isPlaceholderTitle`, `ParseOptions.fallbackTitle`), `pipeline.ts` (`titleFromFileName`, `fallbackTitle` threaded through `parseAndBuild` and `runXmlStages`), `title.test.ts` (new), `parseMusicXml.test.ts` (one assertion edited). The summary heading in `scoreViewModel.ts` is unchanged. Practice and share links, print and the recorder do not use the title. Open for the owner: whether subtitle or composer lines should be shown, and whether long joined titles should be shortened in the heading. |
| **Source** | Stage 3 task (2026-11-24); corpus survey in `.compat4/title_survey.py` and `.compat4/title_cov.test.ts.txt`. |

---

### D-075 — File chooser accept list: generic types added so phone pickers keep .mxl and .musicxml selectable (Stage 4)

| Field | |
|---|---|
| **Date** | 2026-11-24 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review on real devices). |
| **Decision** | The `accept` list of the one import input (`ACCEPT` in `src/components/ScoreImport/importAccept.ts`) keeps every extension and MusicXML/PDF MIME type and adds `application/octet-stream`, `application/zip` and `application/x-zip-compressed`. `accept` stays a hint: `readFile.ts` still decides by extension after selection, so a wrong pick gets the existing clear message. The toolbar Import button (D-059) and "Go to import" still use the same input. |
| **Rationale** | Mobile pickers (Android DocumentsUI, iOS Files) tend to filter by MIME type, and the system has no registered type for `.mxl` or `.musicxml`, so such files are reported as `application/octet-stream` (or `application/zip` for `.mxl`) and can be greyed out when only extensions and MusicXML types are listed. This is the documented-in-practice behaviour from browser and platform pickers, not verified on a device here. Options: (a) add generic types (chosen: keeps the desktop filter, small change, reversible); (b) drop `accept` (most reliable on phones, but desktop shows all files and the hint is lost); (c) add `*/*` (same as b). |
| **Impact** | `importAccept.ts` (new), `ImportPanel.tsx`, `importAccept.test.ts` (new). On desktop, the picker's file-type filter now also admits generic binary and zip files; they are rejected after selection with a message. If real devices still grey out files, choose option (b). |
| **Source** | Stage 4 task (2026-11-24). |

---

### D-076 — Standard style: parts of a measure share one column grid; lyrics 13 px (Stage 5) (grid part superseded by D-089)

| Field | |
|---|---|
| **Date** | 2026-11-24 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). **Superseded in part by D-089 (2026-11-28): the Standard style and its shared subgrid column rules are removed; the 13 px screen lyric stays.** |
| **Decision** | In the standard style, the scroll box of a measure (`.measure__scroll`) is one CSS grid (`2rem` label column plus `--beats` columns of `minmax(auto, 1fr)`); each part row and its cell list are `subgrid`s of it, so every part uses the same column tracks. `MeasureBlock` sets `--beats` (cells of the widest row) on the scroll box in the standard style only. The scroll box gets edge shadows on the side that has more content. Standard lyrics are 13 px (were 12 px) with a 1 rem minimum height. Screen only (`@media screen`, `@supports subgrid`): the print layout, the compact style (D-053, D-055), alignment between parts, sol-fa text and playback highlighting are unchanged. From 40 rem a beat is at least 3.25 rem, as before. |
| **Rationale** | Each row sized its own columns, so in a measure that scrolls sideways one row's long lyric widened only its own columns and the parts drifted apart. At 360 px: 3 of 48 Requiem Introitus measures, 16 of 65 Carol and 29 of 32 Lacrimosa measures were misaligned (up to 212 px); after: 0. Measures that scroll at 360 px: Requiem 3 to 0, Carol 16 to 1, Lacrimosa 29 to 20 (widest scroll 1.74 times the box, now 1.08). At 768 and 1280 px nothing scrolled before or after. |
| **Impact** | `App.css`, `MeasureBlock.tsx` (one inline custom property), `sharedColumns.test.ts` (new). Standard DOM changes only by a `style` attribute on `.measure__scroll`. Browsers without subgrid keep the previous layout. |
| **Source** | Stage 5 task (2026-11-24). |

---

### D-077 — Microphone: repeated notes on one pitch are split at a loudness dip (Stage 6)

| Field | |
|---|---|
| **Date** | 2026-11-24 |
| **Status** | Accepted (owner instruction, MVP release step). Limitations recorded below stay in force. Earlier status: Proposed (awaiting owner review). |
| **Decision** | `pitchTrack` also returns a loudness envelope (RMS over 24 ms per frame). `segmentTrack` takes it as an optional fourth argument and, inside one pitch segment, starts a new note at a frame where the loudness is a local minimum at most half (6 dB) of the quieter of the peaks within 0.25 s on each side, when both parts are at least 0.2 s long (`findDips`). Each part takes its own median pitch. Nothing else changes: the 80 ms minimum, the 4-frame gap bridge, the 0.75 semitone hysteresis, the tempo guess, the 4/4 grid and main-thread analysis are as before. |
| **Rationale** | Measured with synthesised voice (12 sung syllables, 5 runs of repeated pitch, no silence, 44.1 kHz): before, 5 of 12 notes were found for every dip of 50 % down to 0 % lasting 20 to 40 ms (equal runs merged; only a full 80 ms silence or a 120 ms dip at 10 % separated them); after, 12 of 12 with the right pitches in all 32 combinations of dip depth (0.5, 0.25, 0.1, 0), dip length (20, 40, 80, 120 ms) and noise (none, 0.01 RMS). False splits: a 2 s note with 5.5 Hz vibrato and amplitude modulation of +/-10 %, 20 % and 30 % (min/max 0.82, 0.67, 0.54) stayed one note at 4, 5.5 and 7 Hz; with a 3 dB threshold and an 80 ms minimum part it split into 8 to 13. A deeper modulation (+/-40 %, min/max 0.43) still splits (5 to 7 notes), a recorded limit of the rule, pinned by a test (the 0.2 s part length alone does not stop a tremolo this deep from splitting). A swell and fade stays one note. Real singers and microphones were not tested. |
| **Impact** | `segment.ts`, `transcribe.test.ts` (5 tests added), README limits line. Quick repeats under 0.2 s (sixteenths above 75 bpm) are still not split. Other known limits are untouched. |
| **Source** | Stage 6 task (2026-11-24). |

---

### D-078 — Product renamed Clef2Do, formerly Solfa Studio; identifiers unchanged

| Field | |
|---|---|
| **Date** | 2026-11-25 |
| **Amended** | The package name is renamed to `clef2do` (D-099 item 4). Routes, storage keys, cache prefix, Worker name and URL stay unchanged. Status unchanged. |
| **Status** | Accepted (owner instruction, MVP release step). |
| **Decision** | The user-facing product name is Clef2Do. Page title, metadata, manifest, header, footer ("Clef2Do, formerly Solfa Studio."), in-app text and the README use it. The routes, `solfa-studio.*` localStorage keys, service-worker cache keys, worker name and workers.dev URL are not renamed. The package name was not renamed at the time of this decision (renamed to `clef2do` by D-099 item 4). |
| **Rationale** | Renaming identifiers would lose users' saved preferences and break the deployed URL. Older decisions and sample provenance keep the former name as history. |
| **Impact** | `index.html`, `public/manifest.webmanifest`, `src/App.tsx`, in-app strings and their tests, README, `product.md`. |
| **Source** | Owner instruction, MVP release step. |

---

### D-079 — The summary key comes from a part that states a key; an unstated key is never shown as "C major"

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Proposed (owner report on hymn uploads; awaits owner confirmation against the real files, which were not available). |
| **Decision** | `buildScore` records, per measure, whether the part had stated a key signature by then (`Measure.keyStated`, `false` only until the first `<key>`; absent after). The summary key (`ScoreView.summary.key`) is taken from the first part whose first measure has a stated key, not from the first part in file order. When no part states a key, the summary reads "No key signature stated · mode not specified · Do = C": the C default is used for sol-fa as before (D-034) but is not presented as the file's key. A key with no `<mode>` is still shown without "major" or "minor" (D-060). Parts, measure content, sol-fa and playback are unchanged. No part is dropped or added: a part with no note or rest in a measure is already rejected (`MEASURE_DURATION_MISMATCH`), and a part that writes only rests is a real silent part and stays. |
| **Rationale** | A first part that states no key (for example a part that only rests, or one a notation program wrote without attributes) took the built-in C-major default, and the summary then said "C major" for a score the other parts mark as B-flat or G major. Reading the key from the part that states one is the smallest change that respects the file. |
| **Impact** | `src/music/buildScore.ts` (`PartState.keyStated`), `src/music/types.ts` (`Measure.keyStated`), `src/presentation/scoreViewModel.ts` (`summaryKeyText`, `keyMeasure`). Test: `src/import/__tests__/hymnAccuracy.test.ts` (synthetic scores). **[Amended by D-083: a part with no key anywhere now inherits the score key; the next sentence applies only to a part whose first key comes later.]** A part that has notes but states no key, while another part does, still converts and plays in C; a warning notice (`partKeyMissing`) names that part, says its sol-fa is read in C, and says the header key is not applied to it. Key-change notices and `firstKeyOf` (transpose "from" label) use the same keyed part. The time signature in the summary still comes from the first measure (no time-stated flag exists). Limits: the owner's real files were not available, so the cause of the reported phantom "Part 1" row is not confirmed. |
| **Source** | Owner report, live MVP validation. |

---

### D-080 — Compact sol-fa is the default style (amends D-053 item 6; selection removed by D-089)

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Accepted (owner instruction: compact sol-fa is easier to count and less congested). **Amended by D-089 (2026-11-28): Standard is no longer selectable and the stored key is ignored; compact is the only layout.** |
| **Decision** | `DEFAULT_NOTATION_STYLE` is `compact`. A stored choice under `solfa-studio.notation-style` (`standard` or `compact`) still wins; a missing, blocked or invalid value gives compact. Standard notation stays selectable in the "Sol-fa style" control. The key is not renamed. A user who had chosen nothing now sees compact. |
| **Rationale** | The owner prefers compact for counting measures. The standard style is kept because it shows letter names, minor-key and chromatic detail that the compact style also shows but in a different form, and removing it was not requested. |
| **Impact** | `src/presentation/compactNotation.ts`; tests `notationPreference.test.ts` and `ScoreView/__tests__/notation.test.ts` now expect the compact default (the persistence, invalid-value and blocked-storage assertions are unchanged in meaning). |
| **Source** | Owner instruction, live MVP validation. |

---

### D-081 — D-045 amendment 4: a time signature repeated in the first measure does not refuse the unmarked pickup reading

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Proposed. The owner's "private test hymn P" file is now available and was investigated: it does not fail for the cause this entry fixes (its first measure states one time signature). It stays Proposed as a general fix for a plausible cause that no real file in the 16 uploaded has confirmed. The real file's actual causes are in D-045 amendment 6 (it never states its 6/8 chorus) and in its overlong voice 2 of part P2. |
| **Decision** | Condition (c) of D-045 (as amended) required exactly one `<time>` in the first measure. Parts of two staves may state the same signature once per staff (with a staff `number`). The inference now accepts several `<time>` elements in the first measure when all are at the start of the measure and all give the same beats and beat type. Different signatures still refuse the reading. Condition (d) was unchanged by this entry (a later measure that states a time signature, even the same one, still refused it); D-045 amendment 5 later relaxed it for the same signature restated at the start of a later measure. No duration is changed and no rest is added; other measures are checked as before. |
| **Rationale** | A repeated identical statement in measure 1 carries no new information, so it cannot make the part ambiguous. A later restatement can start a new section (D-052) and stays refused. The real file was not available when this was written; it is now (see Status) and does not need this fix. |
| **Impact** | `unmarkedPickupFacts` in `src/music/buildScore.ts`. Tests: `hymnAccuracy.test.ts` (repeated identical statement accepted; different statements and a still-short final bar rejected with the original message). Limits: other possible causes of the reported error (a later restated time signature, parts that disagree on the first measure, an incomplete final bar) are unchanged. |
| **Source** | Owner report, "private test hymn P"; the file was later obtained and investigated (it fails for other reasons, see D-045 amendment 6). |

---

### D-082 — A failed import names the file that failed and the score still shown

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Proposed |
| **Decision** | The reducer already keeps the previous score on screen after a failed import and records the failed source and the shown one (`source`, `loadedSource`). The error box now says "“<failed>” was not loaded. The score still shown below is the previous one, “<shown>”, not “<failed>”." (`previousScoreNotice` in `src/state/importState.ts`, shown by `ImportErrorBox`) instead of "The previous score is still shown." The previous score is kept. |
| **Rationale** | A reader who saw the old score after an error could think it was the new file. |
| **Impact** | `src/state/importState.ts`, `ImportErrorBox.tsx`, `ImportPanel.tsx`, `App.tsx`. Test: `src/components/ScoreImport/importFailureNotice.test.ts`. |
| **Source** | Owner report, "private test hymn P". |


---

### D-083 — A part that states no key inherits the score-level key; major or minor comes only from the file or, as a labelled convention, from the key signature (amends D-079)

| Field | |
|---|---|
| **Date** | 2026-11-27 |
| **Status** | Accepted (the mode-from-signature rule is an owner instruction; the inheritance rule follows from it and from the owner's report that a keyless part must not become C major when the score establishes another key). |
| **Decision** | (1) **Inheritance.** After all parts are built, a part with no `<key>` in any of its measures takes the key of the score-level source, the first part whose first measure states a key (the same part the summary, `firstKeyOf` and key-change notices use), measure by measure, so a key change of the source part reaches it too. Each such measure keeps `keyStated: false` (the part did not state it) and gets `keyInherited: true`. Sol-fa, the staff key signature and accidentals, transposition and the summary all read `Measure.activeKey`, so they now agree for every part. Playback uses the written pitches and is unchanged: a keyless part sounds exactly as when its key is written out. (2) **Not overridden.** A part that states its own key (even a different one) keeps it. A part whose first `<key>` comes after measure 1 is not inherited: its earlier measures stay on the C default and the warning notice "states no key signature for its first measures, so those are read in C" remains. When no part states a key nothing is inherited (D-079: "No key signature stated"). (3) **Notice.** For an inherited part `partKeyMissing` is now `info` and says the part states no key signature and uses the score key (named) for sol-fa, staff and playback. D-079's "read in C" text applies only to the mid-part case. (4) **Mode (owner rule).** The key signature alone gives the pitch set and the major-key Do. When `<mode>` is `major` or `minor` it is stated and wins: the summary reads "B♭ major · Do = B♭" or "G minor". When there is no `<mode>` (or an unsupported one) the mode stays `unknown`; nothing is invented. Sol-fa then uses the major convention for the key signature (Do on the major tonic), and the UI says so: the summary key reads "2 flats · mode not specified · Do = B♭" (a named but unsupported mode reads "<name> mode"), and the `modeAssumed` notice reads "The file does not say whether the key is major or minor. By convention the key signature is read as major, so sol-fa puts Do on the major-key note for it. This is a convention from the key signature, not a mode stated in the file." "major" and "minor" appear without a qualifier only when the file states them. Explicit musical headings (a title such as "in A minor") are text and are not parsed; they do not override and no mode is guessed from them. (5) **Octave reference** is unchanged (D-058): per part, the tonic nearest the median sounding pitch of that part, now computed with the inherited key. |
| **Rationale** | A keyless part read in C showed wrong syllables, accidentals and a conflicting key signature next to parts in another key. Copying the score key for parts that state none removes that without touching explicit keys. The mode is never promoted from convention to fact. |
| **Impact** | `inheritScoreKey` in `src/music/buildScore.ts`; `Measure.keyInherited` in `src/music/types.ts`; notice text in `src/presentation/scoreViewModel.ts`. Tests: `src/import/__tests__/keyInheritance.test.ts`, `hymnAccuracy.test.ts` (all synthetic; no real hymn file was available). Limits: a part with a mid-part first key is not given the score key for its earlier measures. |
| **Amendment (2026-11-27)** | Owner instruction: show "major" or "minor" only when the file states `<mode>` (or the user chose the key themselves), everywhere. Audit of every place that names a key: the summary (`keySummaryText`), the key-change notice, the transpose list and the "(from …)" label (`shiftLabel`, `keyName`), the partKeyMissing notice, the library catalogue key (written with `keyName`), print (uses the summary) and the melody recorder. All already used `keyName`, which names only the signature ("1 sharp", "2 flats", "No sharps or flats") when the mode is `unknown`. Two gaps fixed: (a) `firstKeyOf` returned the placeholder `major` of a score that states no key at all, so the transpose list and "(from …)" label said "C major"; it now returns `unknown` in that case; (b) the partKeyMissing fallback used a `major` placeholder and now uses `unknown`. The `modeAssumed` notice no longer says "major" or "minor": "The file does not state a mode for this key signature. Sol-fa puts Do on the tonic that this number of sharps or flats gives in the usual do-based reading … a reading convention, not a mode stated in the file." "Do = X" stays (movable-do needs it). The only other reliable source of a mode is the key the user picks in the melody recorder (an explicit choice, shown as chosen); nothing else is accepted. Ding-dong (owner file) has no `<mode>`, so it reads "2 flats · mode not specified · Do = B♭". Tests: `src/presentation/__tests__/modeDisplay.test.ts` (a file without `<mode>` never yields "major"/"minor" in the summary, notices, transpose labels or catalogue; a stated mode still shows). |
| **Source** | Owner instruction (mode from key signature) and report, real-score validation. |

---

### D-084 — A time signature no part states is shown as assumed, not as stated; a left-out part does not renumber the others

| Field | |
|---|---|
| **Date** | 2026-11-27 |
| **Status** | Proposed (awaits the owner's real files). |
| **Decision** | (1) `Measure.timeStated` is `false` until the part's first `<time>` (`buildScore`). The summary time comes from the first part that states one; `ScoreView.summary.timeStated` is false only when no part does, and then the header reads "4/4 assumed (the file states no time signature)". Measure content, the 4/4 default for the beat grid and D-081 pickup inference are unchanged. (2) `sourcePositions` gave an unnamed ordinary part its rank among the shown parts and a split staff its part-list position, so after a left-out part an unnamed part was called "Part 1" again (the left-out part is also reported as "Part 1") and could share a number with a split staff ("2a", "2b", "2"). An ordinary part now carries `sourceIndex`, its part-list position (`RawPart.sourceIndex`, `Part.sourceIndex`), and uses it. Nothing is added or removed: parts, staves, rows and playback come from the same parts as before. (3) Other structures that can show a "Part 1" are listed in the task findings and are unchanged: a score-part with no `<part-name>` (`partLabel`), the `PartMixer` fallback for a missing name, and the `omittedParts` text. |
| **Rationale** | The owner reported an extra "Part 1" and a 4/4 header the file does not state; the real files were not available, so only demonstrable defects were changed. |
| **Impact** | `src/music/buildScore.ts`, `src/import/parseMusicXml.ts`, `src/import/types.ts`, `src/music/types.ts`, `src/presentation/scoreViewModel.ts`, `ScoreSummary.tsx`. Tests: `keyInheritance.test.ts` (synthetic). The 240 versus 2160 error was not changed: `keyInheritance.test.ts` records three synthetic structures that produce it (a restated `<time>` in measure 2, a divisions change in measure 2, parts that disagree on measure 1). |
| **Source** | Owner report, real-score validation. |

---

### D-085 — A shared staff named "Soprano/Alto" labels its voices from the source name

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Proposed |
| **Decision** | A voice split from a shared staff (D-042) is labelled from the source part name when that name lists one name per voice, separated by `/`, `&`, a comma or "and": the order-th name is used. A name that is Soprano, Alto, Tenor or Bass (D-009 table) gives S, A, T, B; any other name of at most 10 characters (for example "Solo", "Descant") is used as written. Otherwise the position label ("1a", "1b") stays, and so does a part with two staves (D-049). The staff view labels such a staff "S/A" instead of "Sop./Sop.". **Amendment (2026-11-26):** A staff whose voices all get the same label (a part name that does not list one name per voice, for example "Music" with four voices, or "SOPRANO ALTO" with three) shows that label once ("Mus.", "SOP.") instead of repeating it per voice ("Mus./Mus./Mus./Mus."). S, A, T, B are used only where the source name establishes them by this rule (separators `/`, `&`, comma, "and"); a name written with white space only is split only under amendment 2 below, otherwise it shows once; "Descant" and "Solo" stay as written. Only the label changes: `Part.voice` stays null for a split voice, so colours, playback and D-042 are unchanged. **Amendment 2 (Accepted; owner instruction, 2026-12):** (a) A name made only of role words separated by white space ("S A", "T B", "Soprano Alto") lists the voices when its word count equals the number of voices on the staff; "SOPRANO ALTO" on a staff of three voices still shows once. (b) A closed score with no part but two shared single-staff parts, a treble one (clef G) and a bass one (clef F), two voices each, labels the treble voices S, A and the bass voices T, B, when no staff name contradicts it (the name is empty or generic: "Music", "MusicXML Part", "Part 1", "Choir") and the first voice of each staff lies higher on average than its second (this stands in for stem up/down, which the model does not keep). Any other shape (a third staff or part, three or four voices on a staff, a non-generic name, voices in the opposite order) keeps the position label ("1a"). A hidden empty part (D-087) is not a part of the score, so it does not stop the rule or number the rows ("2a", "3a"). Display only: voices stay separate parts, `Part.voice` stays null, pitches and playback are unchanged. Cause of the release regression report: the files in question had no names, so D-085 had no source evidence and fell back to "1a"; D-043 item 1 forbids guessing from part order, and the clefs plus the order of the notes are the evidence this amendment adds. Files with four voices on a staff ("Soprano & Alto" on four voices, Hark the Herald handbell arrangement) and the "private test hymn P" files (voice 2 of the treble staff lies above voice 1) are deliberately still "1a". **Owner decision recorded (review of the post-release corrections):** the owner's instruction (b) is the accepted exception to D-043 item 1 and to "labels only where the source supports them": for a closed score of exactly this shape, the clef pair plus the order of the notes count as the source's evidence for S, A, T, B. It is not a general rule: any other shape keeps the position label, and the rule changes the label only. **Stricter order check:** the first voice of a staff must lie above the second overall (strictly, not at or above) and in at least three quarters of the measures where both voices have notes; a voice with no notes at all fails the check. Crossing voices and level voices keep "1a". Real-hymn expectations, run with the hymn directories set: "Good King Wenceslas - Full Score" shows `['SOP.', 'T/B']` because the source names are "SOPRANO ALTO" (three voices on the staff, so the name does not list one name per voice and shows once, amendment 1) and "TENOR BASS" (two voices, so amendment 2(a) gives T/B). Both labels come from source names, not from the clef rule. |
| **Rationale** | "1a, 1b, 2a, 2b" says nothing to a singer, while the file already says "Soprano/Alto". The order of the names is assumed to follow the voice order (upper voice first), which is the usual MusicXML convention but is not stated by the format. |
| **Impact** | `src/music/satb/sourceVoiceLabel.ts` (new), `partLabel` in `src/presentation/scoreViewModel.ts`, `partLabel` in `src/staff/layoutScore.ts`. Tests: `sourceVoiceLabel.test.ts`, `closedScoreLabels.test.ts`; the Bach chorale test in `compactRealScores.test.ts` now expects S, A, T, B. Limit: two staves with the same "Soprano/Alto" name would repeat the labels; the full names still carry the staff number. |
| **Source** | Owner print observations (P1). |

---

### D-086 — Printing keeps every staff system and measure whole, and closes the measure box

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Proposed |
| **Decision** | The staff view draws one `<svg>` per system (inside a `div.staff-systems` group labelled "Staff notation") instead of one tall svg. A page break can then fall only between systems, because an svg is not split across pages (the single tall svg was cut through systems). On screen the look is unchanged: each svg keeps the gap that followed its system as a bottom margin. In print the gap is 0.4rem. A printed measure box has a 1px top and bottom border as well as its 2px sides, so it is closed; marked barlines keep their own sides. The gap between measures is 0.5rem (was 0.75rem) and the measure number line is 1.1rem (was 1.25rem). Margins stay 12mm and no type size changes. |
| **Rationale** | Whole systems are the readability requirement; the small spacing changes save paper without touching note sizes. |
| **Impact** | `StaffView.tsx`, `StaffView.css`, `src/print/printStyles.css`. Tests: `src/print/__tests__/pageBreakCss.test.ts`, `staffView.test.ts`. |
| **Source** | Owner print observations (P1). |

---

### D-087 — A hidden part without any note is left out, with a notice

| Field | |
|---|---|
| **Date** | 2026-11-26 |
| **Status** | Accepted by the project owner, 2026-11-26. |
| **Decision** | A part is left out of the import only when ALL of these hold: every `<staff-details>` of the part has `print-object="no"` and together they cover all of its staves (one without a `number` covers all), the part has no `<note>` other than rests (pitched, unpitched, cue and grace notes all count as notes), and at least one other part remains to import. The notice `hiddenEmptyPart` (information) names the part: "This part is hidden in the file and has no notes, so it was left out: P1. Nothing was lost." Names are in `RawScore.hiddenEmptyParts` and `Score.hiddenEmptyParts`. A part that is empty but not hidden, hidden but holding a note, or only partly hidden, is imported as before; other empty parts are never removed. The check is on the file's own statement, not on part names or exporters. |
| **Rationale** | CapToMusic exports a hidden placeholder part P1 (whole-bar rests, `print-object="no"`) before the real staves; one of them (one of them) even states 4/4 for a 3/4 hymn, which made the whole import fail or showed an empty first row. |
| **Impact** | `isHiddenEmptyPart` and `parseMusicXml` in `src/import/parseMusicXml.ts`, `buildScore.ts`, `src/presentation/scoreViewModel.ts` (notice). Tests: `src/import/__tests__/hiddenEmptyPart.test.ts`, `realHymns.test.ts`. Limit: a hidden part that holds only rests is never shown or played, as in the source. |
| **Source** | Owner's uploaded hymns (the private test hymns). |

---

### D-088 — Curated, searchable CC0 music library inside the "Find music to practise" guide

| Field | |
|---|---|
| **Date** | 2026-11-27 |
| **Status** | Accepted. The owner approved the library in principle and stated the name "Music Practice Library" (never "Hymn Library"), 2026-11-27. |
| **Decision** | (1) The app ships a small curated library of 24 scores as same-origin static files under `public/library/`, with one small `catalogue.json` (title, composer, key signature, voices, category, licence, source, file name and size per score). (2) The guide searches the catalogue locally in the browser (`src/library/search.ts`); nothing is sent anywhere. The catalogue is fetched once, when the visitor first opens the library, and a score file is fetched only when the visitor selects it, then passed to the normal import path. (3) The score files are not precached. `precacheFiles()` leaves out `library/*.mxl`, and the service worker caches a score the first time it is opened, in the runtime cache `solfa-library-v1`, so first install stays small and a score opened once works offline. A score never opened shows a friendly offline message and the app stays usable. (4) Licence rules: only a file whose licence is stated in the repository and inside the file, and that is free to redistribute, is included. All 24 files come from OpenScore Lieder (CC0 1.0, pinned commit) and were copied unchanged; each one imports. Sources and exclusions are recorded in `docs/music-library-sources.md`. (5) Honest finding: these are art songs for one voice with piano. No clearly licensed SATB hymn set was found, so none is offered. The investigation is not exhaustive. (6) Excluded: the Bach chorales (non-commercial, share-alike terms, see D-056), sources with no clear per-score licence, and the owner's own hymn files, which are not bundled. |
| **Amendment (2026-11-27, owner approved)** | (7) The user-facing name is "Music Practice Library" (guide heading, search label, licences section, `docs/music-library-sources.md`, README). The guide is still called "Find music to practise". (8) The guide no longer closes after a library score loads, so the user can keep searching (this amends D-056's auto-close for library loads; a file or sample load still closes it). The results fold into one line, "Loaded: <title> · Show results", the search box stays, typing or "Show results" unfolds the list, and the long help sections (MusicXML explanation, sources, licences, how to import) are hidden behind a "Show the help sections" button. The folded guide stays short so the score and playback controls stay near the top. Tests: `musicLibrary.test.ts`. |
| **Rationale** | A list of links sends a first-time user away to find a file and gives no way to search by title, composer or key. A small bundled set with clear rights lets the user find and open music at once, and it works offline after first use. |
| **Impact** | New `src/library/` (search, client, types, sources), `src/components/ScoreImport/MusicLibrary.tsx`, `public/library/`, `docs/music-library-sources.md`; edits to `FindMusicGuide.tsx`, `musicSources.ts`, `ImportPanel.tsx`, `App.css`, `build/serviceWorkerPlugin.ts`, `build/serviceWorkerSource.ts`. Amends D-056. No importer, audio or sol-fa change. No new dependency. This is a separate proposal from the hymn importer work (PR #29). |
| **Source** | Owner direction, 2026-11-27. |

---

### D-089 — Standard sol-fa layout removed; compact is the only sol-fa layout (amends D-053, D-076, D-080)

| Field | |
|---|---|
| **Date** | 2026-11-28 |
| **Status** | Accepted (owner instruction: remove Standard sol-fa; keep Compact as the sole sol-fa layout). |
| **Decision** | (1) The "Sol-fa style" control, its two radio buttons and `NotationControl.tsx` are removed. The `notation` prop of `ScoreView`, `MeasureBlock` and `BeatCell`, the `NotationStyle` type, `NOTATION_STYLES`, `DEFAULT_NOTATION_STYLE`, `isNotationStyle` and `src/state/notationPreference.ts` (`useNotationStyle`, read and write helpers) are removed. The sol-fa view always renders the compact layout (`score score--compact`). The `data-notation` attribute is gone. (2) The browser key `solfa-studio.notation-style` is no longer read or written. A value stored by an earlier visit (`standard` or `compact`) is ignored and left in place; it is harmless, and the app shows compact. The key name is not reused for anything else. (3) Standard-only CSS is removed: the shared subgrid column rules of D-076 (`.score:not(.score--compact)`), `.note__tied` and `.note__separator`. The compact layout keeps its own column template. The 13 px screen lyric of D-076 stays. The print rules, including the closed top and bottom measure borders of D-086, are unchanged. (4) The notice for a duration the compact rules do not define no longer tells the reader to switch to Standard notation. `STANDARD_ONLY_NOTICE_KINDS` is renamed `LETTER_NAME_NOTICE_KINDS` and is still filtered out of the sol-fa summary. (5) Not changed: sol-fa syllable derivation, register marks (D-058), measure alignment, the staff renderer and the combined Staff + sol-fa view (D-071), playback, transcription and the importer. The view model keeps its letter-name fields (`ViewItem.text`, `ariaLabel` and the like) because the compact derivation, the staff view and the transcription list still read them. |
| **Rationale** | Compact is the default since D-080 and the owner prefers it. A second layout doubled the markup, CSS and tests for a choice the owner no longer wants, and the Standard layout could not show the markings of D-055. |
| **Impact** | Removed: `src/components/ScoreView/NotationControl.tsx`, `src/state/notationPreference.ts`, `src/state/__tests__/notationPreference.test.ts`. Edited: `compactNotation.ts`, `ScoreView.tsx`, `MeasureBlock.tsx`, `BeatCell.tsx`, `App.tsx`, `App.css`, `printStyles.css`, README and steering documents, and the tests that used the Standard layout (`notation.test.ts`, `sharedColumns.test.ts`, `screenCss.test.ts`, `markings.test.ts`, `compactNotices.test.ts`, `compactTies.test.ts`, `octaveRegister.test.ts`, `compactFixtures.ts`). |
| **Source** | Owner instruction, 2026-11-28. |

---

### D-090 — Read bars as written: a bar that does not match its time signature is drawn and played at the length its notes add up to; `<senza-misura/>` is read (amends D-033 item 7, D-044, D-045, D-069)

| Field | |
|---|---|
| **Date** | 2026-11-29 |
| **Status** | Accepted (owner approval, 2026-11-29: "relax the strictness just as MuseScore or hymnary.org would play it as bars are written and let us see the outcome"). Supersedes the rejection parts named below; every acceptance condition of D-045 for READING a short bar as a pickup is unchanged. |
| **Decision** | (1) **Read as written.** `MEASURE_DURATION_MISMATCH` is no longer raised for a measure whose notes and rests add up to more or less than its time signature gives (`buildMeasure`, `buildBeatGrid`). The measure keeps every event at its written length. It is flagged `Measure.irregular = { writtenTicks, expectedTicks }` and its beat cells cover the written length: a longer bar has more cells than the time signature has beats, a shorter bar fewer (a bar that ends inside a beat gets a last, partly filled cell). The same applies to a measure marked `implicit` that is longer than a bar, to a whole-measure rest (D-069) that does not fill its bar, and to a staff whose longest voice is longer or shorter than the bar (every voice of the staff is completed to the staff length as before, D-044). Nothing is added, removed, moved or re-spaced, no rest is invented, and no time signature is guessed: bars of 6 eighths under a stated 9/8 stay 9/8. (2) **Files that import today do not change.** The new path runs only where a mismatch used to be thrown; a bar that adds up, an explicit pickup, and every pickup reading of D-045 (including amendments 2 to 6) are untouched. Checked by the corpus tests (all five corpus directories plus the real hymns) and a before/after run over the first 120 sweep files (88 import after, 81 before, none changed or lost). (3) **Still rejected:** a measure with no notes or rests at all, a duration that is missing or not a positive whole number, a length with no note type that matches no supported value, zero or negative divisions, an invalid time signature (`<time>` with neither `<beats>` nor `<senza-misura/>`, or beats outside 1 to 32), a time signature in the middle of a measure, and every corrupt file. (4) **Notice.** A warning `irregularBars` lists every irregular bar per staff (voices of one shared staff are one entry), in plain words: what the bar adds up to, what the time signature gives, and the measure numbers, grouped by length. It says the music was read as written, that nothing was added, removed or moved and that no time signature was guessed. When parts write different lengths for one measure it says the shorter part shows a marked gap, and no rest was added. When an irregular first bar and an irregular last bar add up to exactly one bar it points that out ("may be a pickup that the file does not mark"), without reading it as one. (5) **Display.** Sol-fa: each irregular measure carries a short label ("4 1/2 quarter notes, not 4", or "Parts differ in length here"); where parts differ, the shorter part is padded with `gap` cells (hatched, dotted outline, no text, no rest) and its last real cell gets `gapAfter`, so the parts stay aligned. The header (`summary`) still shows the time signature the file states and now carries `irregularMeasureCount` only when it is above zero. Staff: the measure is laid out from the written tick positions as before, so a longer bar is wider; an irregular bar gets a small label above it ("5 of 4": written beat-unit notes of the stated count) with a title saying the same sentence; no time signature is drawn that the file does not state. (6) **Playback.** The timeline places notes by written ticks; a measure lasts as long as its longest part (`measureLengthBeats`, `beatStarts` from the part with the most cells), so the highlight advances through every cell of an irregular bar and the next measure starts after the longest part. Repeats and navigation work by measure index and are unchanged. Transposition, mixer, and print use the same model and CSS. (7) **`<senza-misura/>`.** A `<time>` with `<senza-misura/>` no longer fails. A part that writes it has no fixed metre: its measures are flagged `senzaMisura`, `timeStated: false`, are never listed as irregular (no expected length), draw no time signature in the staff, and take the beat grid of the time signature in force in the first part that states one (else 4/4, and the header then says 4/4 is assumed). A time signature stated later in that part ends it. The notice `noFixedMetre` (information) names the staff and measures. A mid-measure `<time>`, or a `<time>` with neither `<beats>` nor `<senza-misura/>`, is still an error. (8) **private test hymn G ("part1verse0" twice on one note): left failing, no workaround (superseded by D-103: both lines are kept and the file imports).** The owner's earlier ruling (D-043 item 5, D-051) stands: two lyric lines with the same number on one note are not merged. A non-destructive reading exists (give the second and later `verse0` lines of a note the next free verse numbers 3 and 4 in source order), but it invents verse numbers the file does not state, the app shows one verse at a time (so the two lines would not be visible by default), and the result is only right because this particular hymn happens to have verses 3 and 4 there. That is a workaround, not a reading of the file, so it is not done. The import error already names part, measure and verse 0, and the real-file test pins it. |
| **Rationale** | MuseScore, and a printed hymnal, show a bar at the length it was written and play every note for its written length; they do not refuse the file. Real exporters produce such bars (private test hymn L, a large choir, handbells, organ and brass arrangement of 671 bars, 64 of them irregular; private test hymn N 3 + 5 beats; private test hymn I 29 of 32 ticks; "private test hymn P", both the NWC and the MuseScore 3.2.3 exports: 9/8 stated once, bars of 6 and 12 eighths). Rejecting the whole file left the user with nothing; showing it with a clear list of the odd bars lets them see and judge the music. The unstated metre is not guessed, so the app never claims more than the file says. |
| **Impact** | `src/music/buildScore.ts` (`resolveTime`, `gridTimesOf`, `buildMeasure`), `src/music/rhythm/beatGrid.ts` (`asWritten`, `unmetered`), `src/music/rhythm/irregular.ts` (wording), `src/music/types.ts` (`Measure.irregular`, `Measure.senzaMisura`), `src/audio/timeline.ts`, `src/presentation/scoreViewModel.ts` (`irregularBars` and `noFixedMetre` notices, `ViewMeasure.length`, `ViewCell.kind 'gap'`, `ViewCell.gapAfter`, `summary.irregularMeasureCount`), `src/presentation/compactNotation.ts`, `src/components/ScoreView/{BeatCell,MeasureBlock}.tsx`, `src/components/StaffView/StaffView.tsx`, `src/staff/layoutScore.ts` (`MeasureLayout.length`, no time for senza), `src/App.css`, `src/print/printStyles.css`. Amends D-033 item 7, D-044 (staff length may be irregular), D-045 (a short bar that does not complete a pickup is read, not rejected), D-069 (a whole-measure rest of the wrong length is read), and the senza-misura deferral. Tests: `src/import/__tests__/readAsWritten.test.ts` (new), `realHymns.test.ts` (17 files; `SOLFA_REAL_HYMNS_NEW_DIR` for the second "private test hymn P"); about 70 tests that expected `MEASURE_DURATION_MISMATCH` now assert the bars read as written (their titles start "D-090"). Limits: a bar longer than its time signature in a part where other parts are regular makes the others show a gap, never an invented rest; the sol-fa beat cells of an irregular bar are counted from the time signature's beat length, so a bar with an odd length shows a partly filled last cell; playback does not hold or re-time anything. |
| **Amendment (P5, owner instruction)** | (1) **Stated meter change.** A `<time>` at the start of a later measure is read as stated and each bar is checked against the signature in force there (unchanged). Corrected private copies of both "private test hymn P" files add `<time>` 6/8 at measure 10 of every part and nothing else (proved by comparing every note's part, measure, staff, voice, onset, duration, pitch, tie, chord flag, lyrics and type before and after: identical, with the two `<time>` elements the only added text). With them, measures 10 to 17 are 6/8, measure 1 is read as a pickup completed by measure 17 (D-045 amendment 6, `completes-meter-change`), measure 1 and measures 10 to 17 are no longer listed as irregular, and the sol-fa of every note and every lyric is unchanged. (2) **Notice.** A new information notice `meterChange` ("The time signature changes: 9/8 to 6/8 in measure 10. Each bar is read against the time signature in force there.") is added, read from the first part that states a time signature, because the summary shows only the first signature. (3) **Measures 2, 6 and 8 are not changed.** In the older file only voice 2 of part 2 holds 12 eighths (half, quarter and a further quarter chord) against 9/8, with no missing `<backup>` or `<forward>`; in the newer file every voice of both parts is filled to 12 eighths there (a 5-eighth filler rest in part 1, a quarter rest in part 2). The two files disagree, which note or rest is surplus cannot be told, and a 12/8 bar would be an interpretation. These bars stay "read as written" and listed. D-045 amendment 6 text about a scratch copy failing at "part P2, measure 2" is superseded by D-090 (the file imports). |
| **Source** | Owner instruction, 2026-11-29 ("Read bars as written"); real hymn files (private test hymn I, private test hymn L, private test hymn N, both "private test hymn P", private test hymn H, private test hymn G). |

---

### D-091 — Find music on the device or from a small verified online set; the 24 OpenScore Lieder removed (amends D-056, D-088)

| Field | |
|---|---|
| **Date** | 2026-11-30 |
| **Status** | Accepted (owner instruction, PR 2: file discovery and library cleanup). |
| **Decision** | (1) **Removed:** the 24 OpenScore Lieder scores and their catalogue entries. They were art songs for voice and piano, not music to practise in a choir. `public/library/` now holds nine hymns and carols from three pinned GitHub sources (the music21 corpus, cmpilato/worship-music, the OpenTiles catalogue), each copied unchanged and kept only if its licence is stated in the file and the repository (CC0, CC BY 3.0 or public domain), it imports and its notes play to the end. This changes D-088 item 1 (the count of 24), item 4 (any pinned public GitHub source, per-file licence, plain `.musicxml` as well as `.mxl`) and item 5. The service worker caches `library/*.musicxml` like `.mxl`. A library entry may be a simple piano arrangement, and the guide says so. Per-file sources and the evidence are in `docs/music-library-sources.md`. The built-in samples under `src/import/samples` are unchanged. (2) **Device files:** the import panel has one prominent "Browse files" button that opens the normal file chooser (`.mxl`, `.musicxml`, `.xml`). The `accept` list stays the generous one from D-075 (generic MIME types so Android and iOS pickers keep `.mxl` and `.musicxml` selectable, and PDFs selectable so the PDF guidance can show); `readFile.ts` still decides by extension. Drag and drop is kept. A failed import still names the file. (3) **Folders:** "Choose a folder" appears only where the browser supports `showDirectoryPicker` or `<input webkitdirectory>`, and is hidden otherwise. The user picks one folder; Clef2Do lists the `.mxl`, `.musicxml` and `.xml` files in it (recursive to 8 levels, at most 200 listed, 5000 entries looked at, files over 20 MB left out, hidden folders and `node_modules` skipped) and the user picks one to import. The wording says the app sees only the folder the user chooses. Nothing claims to search the whole device. (4) **Guide:** the external source links (OpenScore home, musicxml.com examples, MuseScore) and the unrelated "recommended collections" steps are removed, replaced by short guidance: what MusicXML and MXL are, MuseScore "File → Export → MusicXML", and that PDFs and images cannot be read. |
| **Rationale** | A phone or computer user needs an obvious way to open a file they already have. Unchecked links and art songs sent people to material that did not fit the app. The guide also gets a short "Other places to find MusicXML" list (MuseScore.com, CPDL) marked external and unchecked, with licences varying and PDFs not working. A folder picker saves hunting through a download folder, but must not suggest the app can read the whole device. |
| **Impact** | New `src/import/folderScan.ts`, `src/components/ScoreImport/FolderChooser.tsx` and tests; edits to `ImportPanel.tsx`, `FindMusicGuide.tsx`, `MusicLibrary.tsx` (tidy empty state), `musicSources.ts`, `src/library/librarySources.ts`, `public/library/`, `App.css`, `build/serviceWorkerPlugin.ts`, `build/serviceWorkerSource.ts`, `docs/music-library-sources.md`, README. No importer, audio or sol-fa change. No new dependency. |
| **Source** | Owner instruction, PR 2. |


### D-092 — No new library entries: no further SATB hymn with clear redistribution rights was found (follows D-091)

| Field | |
|---|---|
| **Date** | 2026-12-01 |
| **Status** | Accepted (owner instruction, post-release corrections item 3). |
| **Decision** | The library still has nine entries, and Lift Every Voice and Sing is still the only genuine SATB one. Every `.mxl`, `.xml` and `.musicxml` file in the pinned music21 corpus outside the Renaissance, Ryan's Mammoth and folk folders (502 files) was checked for its own `<rights>` text. None is a SATB hymn or carol with a clear licence: the 410 Bach chorales and the classical files have no rights text, and the others are CC BY-SA, CC BY, "Copyright" or "All Rights Reserved", or are not choral music. Other GitHub repositories (mzealey/openhymnal, crenem/Cantus-Proprius, sjbowden/Cantique-de-la-Mission-Belge-de-Bruxelles) have no licence for the scores or are code licences. Nothing was added to raise the count. A test refuses an entry with empty file rights and any music21 Bach chorale. The evidence is in `docs/music-library-sources.md`. |
| **Rationale** | The owner's rule is clear redistribution rights only, with source, licence, attribution and hash recorded, and no entry added just to increase the count. |
| **Impact** | `docs/music-library-sources.md`, one test in `src/library/__tests__/catalogue.test.ts`. No code, catalogue or library file change. |
| **Source** | Owner instruction, post-release corrections item 3. |

### D-093 — Library results are a responsive card grid: 4, 3, 2 then 1 column (post-release corrections item 4)

| Field | |
|---|---|
| **Date** | 2026-12-01 |
| **Status** | Accepted (owner instruction, post-release corrections item 4). |
| **Decision** | `.library__results` is a CSS grid. It has 1 column below 37.5 rem (600 px), 2 from 37.5 rem, 3 from 56.25 rem (900 px) and 4 from 75 rem (1200 px), set with viewport media queries because the app column stops growing at 60 rem, so a container query would give 1024 px and 1280 px screens the same count. Measured in a browser: 4 columns at 1280, 3 at 1024, 2 at 768, 1 at 390 and 360, with no card overlap and no horizontal overflow. Each card stays an `li` holding the title, Load button and "About this score" details in the same order as before. A card is a flex column and the Load button has `margin-top: auto`. The grid uses `align-items: start` so opening "About this score" grows only that card. Markup is unchanged. |
| **Rationale** | A single long column made the nine entries hard to scan on wide screens. Equal tracks with `minmax(0, 1fr)` keep long titles from forcing overflow. |
| **Impact** | `src/App.css` (`.library__*`), `src/components/ScoreImport/__tests__/musicLibrary.test.ts`, `libraryGridCss.test.ts`. No behaviour change. |
| **Source** | Owner instruction, post-release corrections item 4. |

---

### D-094 — A note followed at once by the same pitch in its part is shortened by 70 ms (follows the legato envelope change, D-036)

| Field | |
|---|---|
| **Date** | 2026-12-01 |
| **Status** | Accepted (review response, post-release corrections item 2). |
| **Decision** | When the next note of a part starts exactly where a note ends and has the same frequency, the scheduler sounds the first note 70 ms shorter, or 35 percent of its length if that is less. The envelope then fades out in the gap and the repeat is heard as a new attack. Different pitches and tied notes (one note) are unchanged and still cross over at constant level. Only the sounding length changes, not the timeline, positions or highlight. |
| **Rationale** | Since the fade-out starts at the written end, two notes of equal pitch joined without any dip and sounded as one held note, which loses the syllable boundary of repeated notes in hymn text. 70 ms is longer than the 50 ms organ release, so the gap is silent for both voices. |
| **Impact** | `src/audio/scheduler.ts` (`REPEAT_GAP`), `src/audio/timeline.ts` (`markRepeats`), `TimelineNote.repeatsNext` in `src/audio/types.ts`. Test: `legatoPlayback.test.ts`. |
| **Source** | Review of the post-release corrections. |

---

### D-095 — The sol-fa view shows four measures per line

| Field | |
|---|---|
| **Date** | 2026-12-02 |
| **Status** | Accepted (owner instruction). |
| **Decision** | The sol-fa-only view (view mode "Sol-fa") groups measures into systems of exactly four consecutive measures, fixed by measure index (indices 0-3, 4-7, and so on), with a break after every fourth measure. The last system may hold fewer. A pickup (index 0) counts as one of the first four measures, as in the first line of a printed hymnal. The staff view and the combined Staff and sol-fa view are unchanged: the staff keeps its width-based wrapping (`src/staff/layoutScore.ts`), and in the combined view `ScoreView` renders the flat `ol.measures` list of measures with the same markup and styles as before (no `.system`, no width variables, no observer). `App.tsx` turns the systems on only for the sol-fa-only view (`systems` prop of `ScoreView`), so the staff lines and the sol-fa lines of the sol-fa view do not match. Each measure keeps its own box and barlines. Measure widths in a system are proportional to their content (flex-grow is the sum of the column character widths, flex-basis is the minimum width of the columns), so rows of the four parts line up across the measures and there are no large gaps. From 40rem up and in print, the part labels (S, A, T, B) are drawn once, at the left of the system; the labels of the other measures are hidden (the rows keep their `aria-label`). On phones (under 40rem) a system keeps readable measure widths and scrolls sideways as a whole, with a label in every measure so the rows stay named when scrolled. On wider screens a system whose content is wider than the page also scrolls sideways inside itself instead of squeezing or wrapping, and keeps a label in every measure (`ScoreView` sets `data-overflow` on such a system from its measured width, using `systemOverflows`). The scroll box has padding so the focus outline of an edge measure is not clipped. Print changes from the earlier word-wrap flow to four measures per line; this is intended by the owner instruction. In print, a system is kept whole (`break-inside: avoid`), unclipped, and its four measures share the page width in proportion to their content (`flex: <weight> 1 0`), with columns shrinking to fit; measure boxes stay closed (D-086). Playback highlighting, follow-scroll (`scrollIntoView` with `inline: 'nearest'` scrolls the system) and measure selection are unchanged. |
| **Rationale** | Owner instruction: four measures to a line, as in hymnals. Fixed groups of four are predictable and keep the same measures together at every screen width; a width-based wrap gave 1 to 4 measures per line. |
| **Impact** | `src/components/ScoreView/ScoreView.tsx` (with `systems` set, the `.measures` list is a `div.measures.measures--systems` of `ol.system` lists; without it the flat list is unchanged), `src/components/ScoreView/systems.ts` (`groupIntoSystems`), `MeasureBlock.tsx` (`--measure-min`, `--measure-grow`, only with `sized`), `App.tsx`, `src/App.css`, `src/print/printStyles.css`. The phone amendment adds `fitSystemSizes`, `groupBySizes`, `PHONE_QUERY` (`systems.ts`), the measuring effect in `ScoreView.tsx` and one rule in `src/App.css`. Tests: `systems.test.ts`, `systemsDom.test.ts`, `compactCss.test.ts`; `systemsDom.test.ts` also checks that the combined view keeps the flat list. |
| **Amendment** | **Phones (under 40rem) cut systems by width, not by index. Accepted (owner instruction: improve 360px usability without compromising notation); amends the phone sentence of the Decision above.** (1) Under 40rem the sol-fa-only view fills each system with consecutive measures while their natural widths plus the `.system` column gaps fit (read from the computed style: 0.25rem from the phone rule `.score--compact .system` in App.css, over the 0.375rem base `.system` gap) the width of the score box, at most four per system and at least one. A measure is never split, every measure appears once and in order, and all part rows of a measure stay together. The natural width of a measure is its flex-basis (column widths plus the label column); `ScoreView` reads it with `data-measuring` set on `.measures--systems` (flex-grow 0, removed in the same task, never painted) and cuts the systems before paint (`fitSystemSizes`, `groupBySizes` in `systems.ts`); it re-cuts when the box is resized (rotation). (2) From 40rem up, in print, and wherever `matchMedia` or `ResizeObserver` is missing, the rule above is unchanged: fixed groups of four by index. Print always uses four per line, including on phones: `ScoreView` listens for `beforeprint` (resets the cut synchronously with `flushSync` before the page is laid out) and for the `print` media query changing (browsers that print without the events), and refits on `afterprint`, when the print query stops matching, or at the next pointer or key press; the app's own print button (`triggerPrint.ts`) dispatches `beforeprint` before `window.print()`. `PHONE_QUERY` is `screen and (max-width: 39.99rem)`, so a print media evaluation never selects the phone path. A re-cut that changes the box width by under 20px within 100ms is ignored (scrollbar hysteresis). The staff view and combined view are unchanged. (3) A system whose single measure is still wider than the box keeps the sideways scroll inside the system, with `tabindex="0"` and `aria-label="Measures X to Y, scrolls sideways"`, or `"Measure X, scrolls sideways"` for a one-measure system. (4) Font sizes, column floors, measure numbers, marks, syllables, durations and rests are unchanged; the per-measure text is identical before and after. Measured at 360px in Chromium on the built app (systems / systems that scroll sideways / widest overflow): Lift Every Voice and Sing 8 / 8 / 841px before, 32 / 3 / 127px after; Amazing Grace 4 / 4 / 565px before, 15 / 0 / 0px after; Silent Night 6 / 6 / 456px before, 22 / 0 / 0px after. |
| **Source** | Owner instruction. |

---

### D-096 — Playback controls are named by voice (Soprano, Alto, Tenor, Bass)

| Field | |
|---|---|
| **Date** | 2026-12-03 |
| **Status** | Accepted (owner instruction). |
| **Decision** | The solo buttons and the "My part" choices are named by voice. Each button shows the voice name (Soprano, Alto, Tenor, Bass) and "✓ " before it while pressed, replacing "Solo" and "Solo on". Its accessible name is "Solo Soprano" and so on, and the group is still labelled "Solo". A voice is named Soprano, Alto, Tenor or Bass exactly when its sol-fa row label is S, A, T or B (an open score's parts, a closed score's voices by D-085, or a shared staff called "Soprano/Alto"). Every other part keeps its source name. SATB is never assumed. |
| **Rationale** | Owner instruction: the generic "Solo" label did not say which voice a button controls. Each voice of a shared staff is already its own part (D-042), so solo and My part already act on one voice; only the names were generic. |
| **Impact** | `src/presentation/scoreViewModel.ts` (`ViewPart.controlName`, computed from the same `partLabel` result as the row label), `PlaybackControls.tsx`, `PartMixer.tsx`. No change to audio, timeline, scheduler or state. Tests: `src/presentation/__tests__/controlNames.test.ts`, `src/components/PlaybackControls/__tests__/soloMixer.test.ts`. |
| **Source** | Owner instruction. |

---

### D-097 — Analytics are opt-in at build time and page-view only; import diagnostics stay on the device

| Field | |
|---|---|
| **Date** | 2026-12-04 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) The only analytics allowed is the Cloudflare Web Analytics beacon (`https://static.cloudflareinsights.com/beacon.min.js`), added to `index.html` at build time, only when the build-time variable `VITE_CF_BEACON_TOKEN` is set and valid. The beacon is added to `index.html` at build time when `VITE_CF_BEACON_TOKEN` is set, so view-source of the production page shows the script tag; no JavaScript injects it. Without the variable the built HTML and JavaScript contain no beacon code and make no request to cloudflareinsights. The script is loaded with `defer`, so its failure never blocks the app. It records page views only; Web Analytics has no custom events, and no score, file or import information is passed to it. (2) Import diagnostics are anonymous counts kept in `localStorage` under `solfa-studio.import-stats`: attempted, succeeded and failed totals, the same by format (`musicxml`, `xml`, `mxl`, `other`), failures by the importer's error code, and the app version. File imports only; built-in samples and library scores are not counted. The file name, size, contents and path are never stored. Nothing is transmitted. (3) Storage errors are swallowed and never change an import. (4) The counts are shown read-only in a collapsed "Import statistics on this device" panel in the footer, with a Clear button and a plain statement that the numbers stay on the device. (5) No other analytics, tracking or upload is added without a new decision. |
| **Rationale** | Owner instruction: learn whether the app is used and which import failures are common while keeping the privacy promise (no upload, no account). |
| **Impact** | `build/beaconPlugin.ts` (a Vite `transformIndexHtml` plugin), `vite.config.ts`, `src/state/importStats.ts`, `src/components/ImportStats.tsx`, the three recording calls in `run()` in `src/App.tsx`. The service worker ignores cross-origin requests, so it never caches or alters the beacon. The site has no Content-Security-Policy (no meta tag, no `_headers` file); if one is added it must allow only `https://static.cloudflareinsights.com` for scripts and `https://cloudflareinsights.com` for connections. Tests: `src/state/__tests__/importStats.test.ts`, `src/components/__tests__/importStats.test.ts`, `src/__tests__/beaconPlugin.test.ts`, `src/__tests__/beaconBuild.test.ts`. |
| **Source** | Owner instruction. |

---

### D-098 — My Part: manual selection isolates; practice links use the quieter mix (amends D-036 item 6)

| Field | |
|---|---|
| **Date** | 2026-12-14 (recorded after the Phase 0 audit; the behaviour was built earlier) |
| **Status** | Accepted (owner instruction, Clef2Do pull requests #2 and #3; recorded here because no entry existed). |
| **Decision** | (1) **Choosing a part with "My part" isolates it.** The `setMyPart` action sets `myPart` and solos that part, so every other part has gain 0. "All parts" (`null`) clears every solo and every part sounds at gain 1. (2) **A practice link gives the quieter mix.** A link with `#sample=…&part=…` loads the sample through `reset` with `myPart` set and no solo, so the chosen part sounds at gain 1 and the other parts at `OTHER_PART_GAIN` = 0.25. Pressing "My part" afterwards isolates the part (item 1). (3) **Solo is unchanged** (D-063): when any part is soloed, exactly the soloed parts sound. (4) `partGains` in `src/audio/mix.ts` is unchanged and still contains the 0.25 rule, which is used only while `myPart` is set and nothing is soloed. |
| **Rationale** | Owner instruction: a singer who presses their part wants to hear only that part. A shared practice link keeps a gentler mix so the recipient hears the other voices as context. The Phase 0 audit (2026-12) found that `src/audio/mix.ts` and the D-036 item 6 text still described a 0.25 mix for "My part" while `src/state/playbackState.ts` solos the part (reproduced in the running app: 23 oscillators at gain 1 and 69 at gain 0 for Alto). Nothing was wrong in the code; the decision log was missing the entry. |
| **Impact** | Code: `src/state/playbackState.ts` (`setMyPart`, `reset`), `src/audio/mix.ts`. Tests: `src/state/__tests__/practiceLinkMix.test.ts` (practice-link gains are 0.25; My part on the same or another part isolates) and `src/state/__tests__/playbackState.test.ts` ("setMyPart solos only that part, and null clears every solo"). Documentation: README and `docs/TESTING.md` now describe both behaviours. Known inconsistency: a singer who copies a practice link while "My part" is chosen shares the quieter mix, not the isolated mix they hear. This is documented, not changed. |
| **Source** | Owner instruction (Clef2Do PR #2 and PR #3); Phase 0 audit. Amends D-036 item 6; D-063 unchanged. |

---

### D-099 — Repository roles: Clef2Do is authoritative and the deploy source; solfa-studio is a private archive and mirror

| Field | |
|---|---|
| **Date** | 2026-12-14 |
| **Status** | Accepted (owner decision). |
| **Decision** | (1) **`Dgreatsammy/Clef2Do` (public) is the authoritative repository and the only Cloudflare deploy source.** Production deploys from its `main` branch through Cloudflare Workers Builds to the Worker `solfa-studio`. (2) **`Dgreatsammy/solfa-studio` (private) is a historical archive and a private mirror of Clef2Do `main`.** It keeps its private investigation branches. It must not be connected to Cloudflare Workers Builds. (3) **Direction of change:** Clef2Do changes are synced to the legacy repository by pull request. Nothing flows from the legacy repository to Clef2Do except through review in a Clef2Do pull request. Private branches and private real-hymn file names are never copied to Clef2Do. (4) **Package name:** the `name` field in `package.json` is changed from `solfa-studio` to `clef2do`, because nothing reads it at runtime or in the build (only `version` is read by `vite.config.ts`; the service-worker cache prefix, storage keys and Worker name are separate constants and stay). This amends the "package name is not renamed" sentence of D-078 only. |
| **Rationale** | The cutover to Clef2Do is verified: the Workers Builds check-run on `main` commit `2f49e5b` succeeded and the live footer shows that commit. Two repositories with different deploy rights and private branches need an explicit rule so that a merge in the wrong place cannot deploy private content. |
| **Impact** | `docs/DEPLOYMENT.md` (sections "Verifying a deploy" and "Legacy repository", including a check that the legacy repository has no Workers Builds connection before merging there). `package.json` `name` and `description`. The Cloudflare dashboard traffic percentage is for the owner to confirm. |
| **Source** | Owner decision; Phase 0 audit. |

---

### D-100 — Imported score files are kept on this device in IndexedDB and listed for reopening

| Field | |
|---|---|
| **Date** | 2026-12-15 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **What is stored.** After a successful import of a file the user chose (file picker, drag and drop, folder list), the original file bytes are stored in the browser's IndexedDB database `clef2do-scores`, version 1, with the name, extension, MIME type, size, `addedAt`, `lastOpenedAt` and a SHA-256 of the bytes. Metadata is in object store `scores` (key `id` = the SHA-256) and the bytes are in object store `scoreBytes` (same key), so the list is read without loading file bytes. The parsed model is never stored: the importer stays the single reader of a score. Library loads, sample loads and microphone melodies are not stored. Nothing is sent over the network. (2) **Limits.** Files over the 20 MB import limit are refused. At most 20 files are kept; after a save the least recently opened beyond 20 are deleted, never the file just saved. Files with identical bytes share one record (the name and `lastOpenedAt` are updated). (3) **What the user sees.** A status line "Saved on this device. Remove" (`aria-live="polite"`) after a save, and a list "Saved scores on this device" in the import panel with Open and Remove buttons whose accessible names include the file name, and "Remove all". Nothing opens by itself on load; the list is only shown. Opening a saved score wraps the bytes in a `File` and runs the same import path as a fresh file; a failure is the normal error box naming the file, with a button to remove the record. (4) **Failure handling.** Every IndexedDB call is wrapped and none can throw into an import. No IndexedDB, or an open that fails or throws: the feature is hidden and the list area shows one line saying so. `QuotaExceededError`: the score still opens and the message "Not saved: this device's storage is full" is shown. A record with missing bytes, a bad SHA-256 or malformed metadata is not opened and is offered for removal. The open handler `onupgradeneeded` creates the stores; later versions extend it by `oldVersion`. (5) **Privacy text.** The README, `docs/TESTING.md` and the import panel say that imported scores are kept only in this browser's storage and can be removed, and that clearing site data also removes them. (6) **Service worker** unchanged: IndexedDB is not fetched, so the worker neither sees nor caches it. "Reopen last score" is not built; the list's Open buttons cover it. |
| **Rationale** | Singers lost their imported score on every reload. Storing the original bytes keeps the importer as the single source of truth for what a score means (no second, stale model), and keeps everything on the device (D-004 permits browser storage). |
| **Impact** | New `src/state/savedScores.ts`, `src/state/useSavedScores.ts`, `src/components/ScoreImport/SavedScores.tsx`; `ImportPanel.tsx`, `App.tsx`, `importState.ts` (`ImportSource.savedId`), `App.css`. Tests: `src/state/__tests__/savedScores.test.ts`, `src/__tests__/appSavedScores.test.ts` with an in-memory IndexedDB in `src/state/__tests__/fakeIndexedDb.ts`. Amends the README, `docs/TESTING.md`, `docs/DEPLOYMENT.md` and `docs/ROADMAP.md` statements that imported scores are not kept. Import statistics (D-097) are unchanged; reopening a saved file counts as a file import there. |
| **Source** | Owner instruction. |

---

### D-101 — Practice links can name a Music Practice Library score

| Field | |
|---|---|
| **Date** | 2026-12-16 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **Form.** `#library=<entryId>&shift=<n>&part=<name>`, in addition to `#sample=<name>&shift=<n>&part=<voice>` (D-039), which is unchanged. A link can name only a sample or a library entry; there is no way to name an imported or saved score. (2) **Precedence and parsing.** A known `sample` wins when both keys are present; an unknown `sample` falls back to `library`. A repeated `shift` or `part` key counts as absent; unknown keys are ignored. The id must match `[a-z0-9][a-z0-9-]{0,79}`, the part is at most 80 characters with no control characters, the whole library fragment at most 400 characters, and `shift` is an integer from -6 to +6. (3) **Loading.** On start the app reads the catalogue, looks the id up, fetches the file through the library client (SHA-256 checked) and imports it through the same pipeline as the Load button, without saving it on this device (D-100). The shift is applied once the score is shown. "My part" is applied by the playback reset, so the chosen part plays at 1.0 and the others at 0.25 with no solo pressed (D-098); pressing My part by hand still isolates. (4) **Part name.** A part with an SATB voice is named by it (`Tenor`). Any other part is named by its source part name, URL-encoded, and only when exactly one non-split part in the score has that name. A split part (D-042), an empty name or a name shared by two parts (for example two parts named "Piano") is never put in a link and is never guessed: the link is made without `part=` and the copy message says so. The same rule resolves `part=` on opening. (5) **Bad input.** Unknown or malformed id: the app opens normally with the notice "This practice link refers to a score that isn't in the library." A part that is not found or not unique: the score opens with all parts and the notice "This practice link names a part that was not found; showing all parts." A bad `shift` is ignored. A fetch failure shows the existing "needs internet the first time" message. The notice is hidden by the next import. (6) **Creating links.** "Copy link" is offered for a score loaded from the library, using its id, the current My part and the current key shift; it is not offered for any file the user chose (that keeps "Share score"). |
| **Rationale** | A choir director can share a hymn from the library and a part in one message. |
| **Impact** | `src/share/practiceLink.ts`, `src/App.tsx`, `src/components/ShareControls.tsx`, `src/state/importState.ts` (`ImportSource.libraryId`), the library and guide components (they pass the entry id). Tests: `src/share/__tests__/libraryPracticeLink.test.ts`, `src/__tests__/appLibraryPracticeLink.test.ts`. No new dependency, no new network destination. |
| **Source** | Owner instruction. |

---

### D-102 — Compact style: a note spelled as raised Mi reads `me` (amends D-054)

| Field | |
|---|---|
| **Date** | 2026-12-16 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **Syllable.** `me` = raised Mi. The raised set is now `de ri me fi se le`, the lowered set is `moh loh toh`, and `le` stays RAISED La. (2) **Mapping.** (degree 3, alteration +1) reads `me`, relative to the key's Do (the minor tonic in a minor key, D-054). Examples: E♯ in C major, A♯ in F major, B♯ in G major. The mapping is by spelling: a natural F is degree 4, alteration 0, and stays `f`. In a Do-based minor key the plain third (C♯ in A minor) is still `m`; raised Mi is the double-sharp spelling. (3) **Unchanged.** The other enharmonic readings stay: raised Ti = `d`, lowered Fa = `m`, lowered Do = `t`. Lowered Re, lowered Sol and every double alteration still have no approved syllable and nothing is substituted for them. (4) **Register.** A note's octave mark comes from its written letter, as for every other spelling, so `me` takes exactly the register `m` has for the same letter and octave (E♯4 and E4 share an octave). (5) **Parser.** The compact notation parser reads `me` longest-first, so `me:` is a raised-Mi note with a duration, never `m` followed by an unknown `e`; `m:e:` is still an error at the `e`. Tooltip and screen-reader text read "me (raised Mi), written as E♯". |
| **Rationale** | The owner's convention includes raised fi, de, se, ri, me, le and lowered moh, loh, toh. D-054 had left `me` out and read raised Mi as `f`, which silently substituted another syllable for a note the score spells as raised Mi. |
| **Impact** | `src/music/solfa/syllables.ts` (table, enharmonic list, parser list, meaning), `src/presentation/compactNotation.ts` (comments), `src/transcribe/toMusicXml.ts` (comment); `.kiro/steering/solfa-rules.md` section 3. Tests: `src/music/__tests__/compactSolfa.test.ts`, `src/presentation/__tests__/compactChromatic.test.ts`, `compactParserSyllables.test.ts`, and the independent oracle `registerOracle.ts`. Playback and pitches are untouched; only the label of a spelled raised-Mi note changes. Amends D-054 (the vocabulary and the enharmonic list) and the register note of D-058 (E♯ keeps its letter's register, now shown as `me`). |
| **Source** | Owner instruction. |

---

### D-103 — Lyric lines that share one number are kept as separate lines (amends D-043 item 5 and D-051)

| Field | |
|---|---|
| **Date** | 2026-12-16 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **Keep, never merge.** When one note has several `<lyric>` elements with the same verse number (after the D-051 reading of `part<N>verse<M>`), each is a distinct lyric line. `RawLyric` and `LyricSyllable` gain two optional fields: `line` (the place among the lyrics of that number on the note: absent for the first, 1 for the second, and so on) and `name` (the trimmed `name` attribute, compared whole, when present). Nothing is merged, dropped, renumbered or reordered: within one verse number the lines stay in file order. (2) **Stable identity across the part.** Per voice of a staff, the fullest note defines the lines of each shared number. A note with fewer lines is placed by `name` when every one of its lines is named and found among them; otherwise the import fails (`UNSUPPORTED_NOTATION`, "has N lyric lines numbered V, but other notes of the voice have M"), because which line a lone syllable belongs to would be a guess. Lines of one number must carry the same names in the same positions on every note. (3) **Still rejected.** The same number with the same non-empty `name` twice on one note (one line given two texts), names that disagree between notes, and a note with fewer lines that cannot be placed by name. (4) **Display.** Unchanged convention (U-011): verse 1 only, and of verse 1 only its first line; a further line numbered 1 is kept but not shown (and not joined to the first). The "more verses" notice, when some number is shared, adds: "The file gives more than one lyric line the same number (verse N); all of them were kept as separate lines, in file order, and none was merged." The staff view shows the same first line. (5) **Music is untouched.** Pitches, durations, ties and rests are identical with or without the lyrics (checked by test, synthetic and on the real file). A missing `number` is verse 1 as before; two unnumbered lyrics are therefore two lines of verse 1. (6) **Real case.** A four-part hymn export writes, on every note, lyrics numbered `part<N>verse1`, `part<N>verse2`, and then two lines both `part<N>verse0` (no `name`); they are kept as verse 0 lines 0 and 1. The previous run of D-090 item 8 ("left failing") is superseded: the file imports. No verse number is invented. |
| **Rationale** | The owner asked that legitimate lyric structures be handled robustly, that no verse or line be silently discarded, and that malformed musical data still not be accepted by ignoring errors. A second line with the same number is legitimate text that some exporters write; the in-note order, and the name when given, identify it without inventing numbers. |
| **Impact** | `src/import/parseMusicXml.ts` (`readLyrics`, `resolveLyricLines`), `src/import/types.ts`, `src/music/types.ts`, `buildScore.ts` (`sortedLyrics`, by verse then line), `lyrics.ts`, `src/presentation/scoreViewModel.ts` (`verseShown`, notice), `src/staff/layoutPart.ts` (first line only). Tests: `src/import/__tests__/lyricLines.test.ts`, `compatFollowup.test.ts`, `lyricVerseIds.test.ts`, `realHymns.test.ts` (real file, env var). |
| **Source** | Owner instruction. |

### D-104 — Hymn catalogue data model and rights gating (P6 foundation)

| Field | |
|---|---|
| **Date** | 2026-12-15 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **Separate entities.** The catalogue is static JSON (`public/catalogue/cac-catalogue.json`, `schemaVersion` 1) with Hymn (text identity), Tune, HymnTuneAssociation (many-to-many; `primary` or `alternative`; verses; source and verification on every row), Edition, EditionEntry (edition-local number as a string, so `123a` is valid), Score, RightsRecord, VerificationRecord and Topic. CommunityRequest is a type only: requests are never part of the file. (2) **Numbers.** A hymn number is only meaningful inside one edition and is never an id. Every key is a lower-case slug; a purely numeric id is rejected. Numbers are unique per edition. (3) **Rights gate the data.** Every hymn has a hymn-text RightsRecord with four permitted uses (`listMetadata`, `showFirstLine`, `showFullLyrics`, `publishScore`). A first line, a printed first line or full lyrics may be stored only if the matching use is allowed; `unknown` and `restricted` allow listing only. `permission-granted` keeps its evidence privately and holds a reference id only; a file with an evidence field is rejected. A Score is `playable` only if its rights allow `publishScore`, its `libraryEntryId` names an existing library entry with the same `sha256`, and it has a passing score VerificationRecord. The search re-applies the same gates, so a snippet never shows text the rights do not allow. (4) **Loading.** `loadHymnCatalogue` runs a migration hook (`MIGRATIONS`, version 1 is current), then the validator. A bad, missing or too-new file gives a plain message and the rest of the app is unaffected. (5) **Requests.** Saved in `localStorage` (`solfa-studio.catalogue-requests`) only, with `submitted` / `not-reviewed`; copied text goes to the existing Tally form. No backend. (6) **Prototype data is honest.** No CAC edition, number, title or association is invented; no verified CAC source or permission exists yet. The file holds the 9 library hymns and scores, tune names only where a recorded source states them, and two demonstration editions ("not a real hymnbook") whose records all carry `demo: true`. The UI says "Demonstration data". (6a) **Basis shown, not hidden.** Tune pairings taken from a secondary source (Wikipedia) are `source-stated`, have `source.kind` "secondary", `partial` verification records ("Secondary source only; not checked against a hymnal"), and the card says "per a secondary source"; the one metre implied by that source shows "(not confirmed)". The four text rights that rest only on the score file's own statement carry `sourceStatedOnly` and are described as "as stated by the score file's source; not independently verified", with the same gating. A `licenceUrl` is shown with its notice. The validator also checks a score's format and hymn against its library entry, and limits `altTitles` to 80 characters and `notes` to 500 so hymn text cannot be stored there. (7) **Unchanged.** The Music Practice Library, saved scores (D-100) and practice links (D-101) are untouched; a catalogue result opens through the same `onImportFile(file, libraryId)` path. |
| **Rationale** | The owner asked for the catalogue foundation before any real CAC content, with rights as a hard gate and no invented data. Keeping hymn, tune, edition number and score apart is what lets the same hymn have different numbers in different books and several tunes, without a global "CAC number". |
| **Impact** | `src/catalogue/` (types, validate, loader, search, requests), `public/catalogue/cac-catalogue.json`, `src/components/ScoreImport/HymnCatalogue.tsx`, `FindMusicGuide.tsx`, `App.css`; `docs/architecture/cac-catalogue.md`, `docs/architecture/cac-catalogue-prototype-data.md`. Tests: `src/catalogue/__tests__/`, `src/components/ScoreImport/__tests__/hymnCatalogue.test.ts`. |
| **Source** | Owner instruction. |

### D-105 — Choir Voice prototype: in-house formant synthesis, vowel only (P7)

| Field | |
|---|---|
| **Date** | 2026-12-15 |
| **Status** | Accepted (owner instruction). A prototype: the sound has not been judged by a person. |
| **Decision** | (1) **Approach.** A third playback instrument, "Choir Voice (prototype)", built as in-house Web Audio formant synthesis (research option 1.4 of `docs/research/voice-feasibility.md`). No new dependency, no sample files, no service, nothing fetched at playback time. OddVoices, Cantor Digitalis, neural singers and the GeneralUser GS choir samples were re-checked against the code and not selected; the reasons and the measured and judged columns are in section 8 of that document. The sampled choir stays the fallback if listening rejects the formant sound. (2) **Vowels.** Ah, Oo and Mm, chosen in a "Choir vowel" select that is shown only while Choir Voice is selected; stored under `solfa-studio.choir-vowel`, default Ah; the instrument itself keeps `solfa-studio.instrument` with the new value `choir-voice`. No lyrics are sung. (3) **Synthesis.** Per note: a band-limited sawtooth with a small fixed pitch offset (at most 1.5 cents, deterministic from part, time and pitch), a vibrato of 6 cents at 5.0-5.5 Hz from one shared oscillator per part and starting 0.2 s into the note, a 50 ms raised-cosine attack and an 80 ms raised-cosine release that ends at the written end of the note. Per part, shared by its notes: one bank of five parallel band-pass filters behind an anti-resonance filter, feeding the part's existing gain node, so Solo, My part and the practice-link mix act unchanged. Voice type of a part: its identified SATB voice (D-043) when there is one, else the median sounding pitch (limits 160, 233 and 349 Hz). (4) **Data.** Frequencies, amplitudes and bandwidths of f1-f5 for bass, tenor, alto and soprano, vowels a (Ah) and u (Oo), are copied from the Csound manual, Appendix D (https://csound.com/docs/manual/MiscFormants.html, fetched 2026-12-15; the page states no licence, the values are measurements, attribution kept in the source). **Mm is not in that table.** It is an own design (f1 270 Hz, damped wide upper formants, a -18 dB anti-resonance at 1.2 kHz) and is unvalidated. (5) **Loudness.** Each note is scaled so that its predicted RMS is 0.15 whatever its pitch (capped at 8 times); measured in headless Chromium this is within 1-3 dB below Synth. (6) **Legato join.** Where a note starts exactly at the written end of the previous note of its part, the previous note fades over the new note's attack instead of before it, and may sound up to 50 ms past its written end. Without this every join dipped 30 dB (measured). A rest or a repeated-note gap (D-094) keeps the release ending at the written end. (7) **Limits.** Notes shorter than 6 ms are not sounded; at most 48 notes sound or wait in the lookahead at once, and further ones are skipped and counted (four parts need about 24 at 240 BPM). (8) **Loading.** The voice is the separate chunk `choirVoice-*.js`, fetched when Choir Voice is chosen (and by the engine when the choice is applied); the service worker precaches it like every other built file. If the fetch fails the engine keeps the previous instrument and a message says so. (9) Synth and Pipe Organ are unchanged: the engine adds a branch, no shared code changed, and the vowel is sent to the engine only while Choir Voice is selected. |
| **Rationale** | The owner asked for a research update and a prototype so that rehearsal playback could carry a choir-like vowel sound. The formant route is the only researched option that gives Ah, Oo and Mm, SATB voice types, exact pitch, per-part mixing, tempo and loop changes, offline use and a few kilobytes of code under an MIT licence. The code (a per-note sink fed 0.25 s ahead, one gain node per part) fits a per-part filter bank with no change to the scheduler. |
| **Impact** | `src/audio/choirVoice.ts` (new), `engine.ts` (branch, lazy import, `setVowel`, optional voices argument to `load`), `types.ts` (`InstrumentId`, `ChoirVowel`, `PartVoice`), `src/state/instrumentPreference.ts`, `src/components/PlaybackControls/PlaybackControls.tsx`. Docs: `docs/research/voice-feasibility.md` (sections 8 and 9), `docs/TESTING.md`, `docs/ROADMAP.md`, `README.md`. Tests: `src/audio/__tests__/choirVoice.test.ts`, `choirVoiceEvents.test.ts` (with `fakeAudio.ts`), `src/state/__tests__/choirVowelPreference.test.ts`, `src/components/PlaybackControls/__tests__/choirVowelControl.test.ts`; the Synth and Pipe Organ tests are unchanged except for the instrument list that now has a third entry. Open: listening tests by choir members (U-014 stays open for the final sound), validation of Mm, a lyric-singing path. |
| **Source** | Owner instruction. |

---

### D-106 — Site structure and routing: five hash-route pages

| Field | |
|---|---|
| **Date** | 2026-12-16 |
| **Status** | Accepted (owner instruction). |
| **Decision** | (1) **Pages.** Home, Practise, Find a Score, Hymns and Help, reached from one `<nav aria-label="Main">`. Home is short: purpose, a Start practising action, the accepted formats (MusicXML `.musicxml` `.xml`, MXL `.mxl`; "PDF and photo reading is planned"), and links to the other pages. The Music Practice Library and the Hymn Catalogue are no longer on Practise. (2) **Routing.** Hash routes without a router library and without any hosting change: `#/`, `#/practise`, `#/find`, `#/hymns`, `#/help`. The practice links of D-039 and D-101 (`#sample=...`, `#library=...`, no slash) keep their format and open Practise; a route with a slash wins over a practice-link key; an unknown hash is Home. Back and Forward work through `hashchange`. Each page sets `document.title`, moves focus to its `<h1>` on a route change (not on the first page), and the page has a skip link. (3) **Practise keeps its state.** The loaded score, playback state, transposition, view mode, My part and saved scores live in `App`; once shown, Practise stays mounted and is hidden, so leaving and returning does not import again and keeps the scroll position. Leaving Practise pauses playback (a Play that is still waiting for the engine is cancelled); the transport and the floating toolbar show only on Practise. (4) **Loading.** "Load into Clef2Do" (Find a Score) and "Practise SATB" or "Open score" (Hymns) are the user action. They load through the existing non-saving library path, and Practise opens only when the import succeeded and the user is still on that page. A refused or failed load stays on the page, shows the file name, the reason and the score still loaded, offers Try again, keeps the previous score and is counted as a failed import. Opening either page loads nothing. (5) **Find a Score cards** show the title and the Load button only; source, licence and attribution of every score are in one collapsed "Sources and licences" section at the bottom. (6) **SATB fact.** `public/library/catalogue.json` records `satb` for each entry: true only when the importer identifies exactly one Soprano, Alto, Tenor and Bass part (D-043), four parts in all. The generator computes it, the drift test enforces it, and the validator refuses `satb` without four parts. Hymns shows "SATB score (4 parts)" and "Practise SATB" only for those; "Playable score — piano/other arrangement, not SATB" and "Open score" for other playable scores; "No score available" and no action otherwise. Only Lift Every Voice and Sing is SATB today. The rights gates of the hymn catalogue are unchanged. (7) **Quick start.** A three-step, non-modal card for a first visit; dismissed state under `solfa-studio.onboarding`; reopened from Help and from the navigation. On Practise and Help it shows in the page; on Home it sits behind a "Quick start" button (collapsed) so the front page stays short. (8) **Footer.** Theme control, feedback link (its heading and text are kept for screen readers; the button says the same), offline status, import statistics (a collapsed disclosure) and the build marker are in a compact footer of every page. (9) **Practice link in an open tab.** A `hashchange` to a practice-link hash (never a `#/` route hash, so never the app's own writes) is applied like a first-load link: with no score on screen it loads at once, with one on screen a non-blocking inline "Load / Cancel" line asks first and nothing changes until Load. A failed load keeps the previous score. Back to a link hash re-applies it the same way (asking if a score is loaded). (10) **Print.** The site navigation, skip link, page heading, guide, footer and notices are not printed; only the score is. The Practise page's score prints from any page, because Practise stays mounted; if Practise was never shown, nothing prints. (11) **Replacing a score.** A user import that is still loading counts as a score on screen for the practice-link confirm in (9). The microphone-melody confirm applies to every route that replaces the score on screen: file picker, drop and folder chooser, Try this file again, saved score, built-in sample, a new microphone recording, a practice link pasted into an open tab, Find a Score and Hymns. If the score on screen, or the one still loading, came from the microphone, a single Load / Cancel question (one component and one piece of state) asks first. Cancel changes nothing: no import starts, nothing is saved or counted, and a load already being fetched is not superseded by the question. A melody still being imported counts as unrecoverable work; a recording still being processed inside the recorder does not, because the recorder keeps its result for Use melody. A first-load practice link needs no question, because a fresh page has no score. For a link into an open tab the existing link Load / Cancel line is the only question and its text also names the melody. The question moves focus to itself, is a labelled group with a status line, has 44 px buttons and is not printed. It belongs to the ticket current when it was asked: any newer load removes it, and a retained Load does nothing. On Find and Hymns a superseded press does not clear the current press's Loading state. Every load takes its sequence ticket when it starts, and a Find a Score or Hymns load takes it when the button is pressed, before the file is fetched. Anything newer (a pasted link, sample, saved score or file) supersedes the press: when its fetch ends it does nothing, does not open Practise and shows no error over the newer state. A failed fetch that is not superseded stays on the page, on its card. Starting any load also withdraws a waiting practice-link Load / Cancel line. (12) **Not changed.** Import, notation, sol-fa, audio, saved scores (D-100), analytics (build-time beacon), service worker. |
| **Rationale** | The owner asked for a simpler site: a short home page and separate pages with clear links, with the practice experience preserved. Hash routes need no Worker or assets change, and U-017's alternative (a router library) needs a dependency. |
| **Impact** | New: `src/routing/`, `src/pages/`, `src/components/SiteNav.tsx`, `OnboardingCard.tsx`, `src/state/onboardingPreference.ts`, `src/site.css`. Changed: `src/App.tsx`, `MusicLibrary.tsx`, `HymnCatalogue.tsx`, `ImportPanel.tsx`, `ImportErrorBox.tsx` (Try this file again, link to Help), `PlaybackControls.tsx` (`suspended`), `BackToTop.tsx`, `FindMusicGuide.tsx` renamed `MusicSourcesHelp.tsx` (Help page), `libraryTypes.ts`, `catalogue.json`. Cloudflare Web Analytics sees one page for every route (see `docs/DEPLOYMENT.md`). A path router would need an SPA fallback in the assets configuration, which is deliberately not changed. Home refinement (measured at 360×740 and 1280×800, see `docs/TESTING.md`): Quick start collapsed on Home, one-line formats and privacy text, compact footer. `App.tsx` handles `hashchange` for practice links (new `link-confirm` line); `printStyles.css` hides the skip link and page heading. |
| **Source** | Owner instruction. |

---

### U-002 — Lowered chromatic syllable set

| Field | |
|---|---|
| **Status** | Unresolved for the standard style. **Note (2026-11-18): for the compact style the owner approved the vocabulary in D-054 (de ri fi se le / moh loh toh).** The standard style still shows letter names and this question stays open for it. **Note (2026-11-28): the standard style was removed by D-089; the question no longer has a display to apply to.** |
| **Question** | Which lowered chromatic syllables does the target choir community use? (Me vs Ma, Te vs Ta, Se vs Sa, Le vs Lo.) |
| **Options** | Multiple competing traditions; see `solfa-rules.md` §3 for the full table. |
| **Blocked feature** | `src/music/solfa/chromatic.ts` — do not ship chromatic display until resolved. |
| **Source** | `solfa-rules.md` §3 |

---

### U-003 — Minor key convention: La-based vs Do-based

| Field | |
|---|---|
| **Status** | Unresolved for the standard style. **Note (2026-11-18): for the compact style the owner approved Do-based minor on the minor tonic (natural minor `d r moh f s loh toh d`) in D-054.** The standard style still shows letter names for minor keys and this question stays open for it. **Note (2026-11-28): the standard style was removed by D-089; the question no longer has a display to apply to.** |
| **Question** | In minor keys, does Do remain on the relative major tonic (La-based/relative-do), or does Do shift to the minor tonic (Do-based/tonic-do)? |
| **Options** | Option A: La-based (A minor → La = A, Do = C). Option B: Do-based (A minor → Do = A, Me = C). Both are used in English-speaking traditions. |
| **Blocked feature** | `src/music/solfa/minorKey.ts` — do not implement until resolved. |
| **Source** | `solfa-rules.md` §4 |

---

### U-004 — Octave dot notation

| Field | |
|---|---|
| **Status** | Resolved by D-058 (was Unresolved) |
| **Question** | Should Solfa Studio display superscript/subscript dots to mark notes above or below the central octave (e.g. ṡ, ḍ)? |
| **Options** | Show dots; do not show dots (octave-neutral display). |
| **Blocked feature** | Display layer for multi-octave passages. |
| **Source** | `solfa-rules.md` §5 |
| **Note (2026-11-18)** | **Resolved by D-058.** The owner's instruction chose marks written after the syllable (`d'` up, `d,` down), not superscript or subscript dots. |

---

### U-005 — Tied-note display

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | How is a tied continuation note displayed in the beat grid? |
| **Options** | (A) Dash `—`; (B) Repeated syllable in parentheses; (C) Blank cell. |
| **Blocked feature** | Tie rendering in `BeatCell.tsx`; tie handling in `src/music/rhythm/beatGrid.ts`. |
| **Source** | `solfa-rules.md` §6 |

---

### U-006 — Rest display symbol

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | What symbol is used to display a rest cell — `—`, `z`, or something else? |
| **Blocked feature** | Rest rendering in `BeatCell.tsx`. |
| **Source** | `solfa-rules.md` §6 |

---

### U-007 — Fermata (hold) audio extension factor

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | By what factor should a held note (fermata) extend during audio playback? |
| **Blocked feature** | Fermata handling in the audio scheduler (`src/audio/scheduler.ts`). |
| **Source** | `solfa-rules.md` §6 |

---

### U-008 — Beat-cell sub-beat separator

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | When multiple notes fall within one beat cell, what character separates them? (e.g. space, `·`, `/`) |
| **Blocked feature** | Sub-beat rendering in `BeatCell.tsx`. |
| **Source** | `solfa-rules.md` §7 |

---

### U-010 — Melisma display

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | When multiple notes carry the same lyric syllable (melisma), how is this shown — extend line, dash, or blank for continuation notes? |
| **Blocked feature** | Lyric rendering in `BeatCell.tsx`; melisma handling in `src/music/lyrics.ts`. |
| **Source** | `solfa-rules.md` §9 |

---

### U-011 — Multi-verse display

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | Are multiple lyric verses shown simultaneously (stacked rows) or is one verse selected at a time? |
| **Blocked feature** | Multi-verse layout in `ScoreGrid.tsx` and `PartRow.tsx`. |
| **Source** | `solfa-rules.md` §9 |

---

### U-012 — Key-change display notation

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | What marker appears at a mid-score key change? Options: bracketed label `[G]` or `[Do = G]`; a "Do =" insertion line; no marker. |
| **Blocked feature** | Key-change rendering in `ScoreGrid.tsx`. |
| **Source** | `solfa-rules.md` §10 |

---

### U-014 — Audio synthesis approach

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | How should SATB parts be synthesised for playback — oscillator-based, sampled instruments, or a lightweight soundfont? |
| **Options** | (A) Oscillator (simplest, lowest fidelity). (B) Sampled instruments (higher fidelity, larger assets). (C) Lightweight soundfont via a small library (balance of fidelity and size). |
| **Blocked feature** | `src/audio/synthesiser.ts` — placeholder only until resolved. |
| **Source** | `tech.md` §5 |

---

### U-017 — Routing: React Router vs single-view state navigation

| Field | |
|---|---|
| **Status** | Resolved by D-106 (hash routes, no router library). The text below is kept as history. |
| **Question** | Does Solfa Studio need a client-side router (e.g. React Router), or is a single-view approach using React state to switch between the import screen and the score view sufficient? |
| **Options** | (A) Single-view state navigation — `App.tsx` holds a state flag (e.g. `scoreLoaded`) and conditionally renders `HomePage` or `ScorePage`. No router dependency required. (B) React Router — adds a dependency, enables URL-based navigation, back-button support, and deep linking to a loaded score view. |
| **Blocked feature** | `App.tsx` navigation logic; `src/pages/` wiring; potential installation of a routing library. Do not install a router or implement navigation logic until this is resolved. |
| **Source** | `tech.md` §8 ("Routing — Not installed — assess need"); `structure.md` §pages routing note |

---

### U-020 — SATB roles for voices separated from a shared staff

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | How does the user assign Soprano, Alto, Tenor and Bass to parts the file does not name (D-043 item 1), including the two voices of a shared staff (D-042)? MusicXML has no per-voice role names. Options: (A) keep them unassigned, as now; (B) ask the user once after import, for example "Staff 1 holds two voices. Which is the Soprano?" with a swap; (C) accept an explicit rule from the source, such as a part name that names exactly two roles ("Soprano Alto") combined with consistent stem directions (stems up = first-named role). |
| **Blocked feature** | SATB labels, voice colours and practice links that name "my part" for split parts. Split parts work for display, playback, mute, solo, My Part and printing without a role. |
| **Source** | D-042 item 4. |

---

### U-021 — Compact sol-fa notation details

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | The owner's rules define six durations (`.` one quaver, `:` one crotchet, `:.` one and a half crotchets, `:-` two crotchets, and, approved 2026-11-18, `:-:` three and `:-:-` four crotchets). Open: (1) durations other than 1/2, 1, 3/2, 2, 3 and 4 crotchets (5 crotchets and longer, 5/2, semiquavers, triplets) are currently the bracket fallback, such as `s(5)`, `s(5/2)`, `s(1/4)`, `s(1/3)`. (2) The rest glyph: `_` is a placeholder, and classical practice leaves rests blank. (3) How unresolved time (D-044) should look; `?` is shown. (4) Whether a bar-line glyph should be drawn between measures; none is drawn. (5) Octave marks (`,` and `'`, or sub/superscript digits; see D-019 and U-004). (6) Chromatic and minor-key syllables (U-002, U-003); letter names are shown meanwhile. (7) How a tie differs from a long note across a bar line; the "tied" label is kept for a tie and the tie-stop note has its own duration. (8) Chord notation; tones are joined by `/` with one duration. (9) How a pickup measure should be displayed; it shows its own events with no padding. |
| **Blocked feature** | None. The compact style works with the choices recorded in D-053. |
| **Source** | D-053. |

---

### U-022 — Open points of the compact markings (D-055)

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | (1) Barlines inside a measure (`location="middle"`) are kept and named in the label row but not drawn at their place: should the compact row draw them, and how without moving tokens? (2) ~~Should playback follow repeats, endings, D.S./D.C./coda/Fine~~ (resolved by D-062: it does), and hold fermatas? That needs an expanded performance order with a beat → written-measure map (highlight, loop, My Part) and, for fermatas, a per-beat tempo shared by all parts; and a hold length, which is a musical choice (solfa-rules §6 item 7). (3) Order of combined navigation: a D.S. into a section with endings (which ending is taken on the way back?) and whether repeats are taken after a D.S. or D.C. (4) Fermatas on grace and cue notes are counted, not shown: should they be shown on the following note? (5) Wording and look of the labels ("→ segno at measure 5", "destination not identified", "bar inside the measure", `N×`) and of the glyphs. (6) A D.C. written only as words (no `dacapo="yes"`) is shown as "destination not identified" even though D.C. conventionally means the start: should the words alone be enough? |
| **Blocked feature** | None for display. Fermata playback is not implemented; repeat and navigation playback is (D-062). |
| **Source** | D-055. |

---

### U-023 — Open points of the "Find music to practise" guide (D-056)

| Field | |
|---|---|
| **Status** | Unresolved |
| **Question** | (1) Check fourscoreandmore.org/openscore/, the musicxml.com example set and musescore.org from a networked machine: which downloads (MusicXML, XML, MXL, PDF, MIDI) each offers and under which licences, then update `musicSources.ts`. (2) Find a verified CC0 or public-domain SATB or hymn starter set that imports. (3) Whether to bundle a few starter files for offline first use, instead of links only. |
| **Update (D-088, 2026-11-27)** | point (3) is done: 24 CC0 OpenScore Lieder scores are bundled and searchable. Point (2) is still open: the bundled scores are voice and piano art songs, and no clearly licensed SATB or hymn set was found. Status unchanged. |
| **Blocked feature** | None. The guide works with the bundled library and built-in samples. |
| **Source** | D-056. |

### U-024 — Open points of octave-aware sol-fa (D-058)

| Field | |
|---|---|
| **Status** | Partly resolved: the reference-register and men's-voices questions are resolved by Option B (D-058 amendment, 2026-11-19); point 6 (nearest Do or containing octave) is resolved by the owner's clarification of 2026-11-19 (the nearest tonic, ties to the lower); points 2 to 5 are still open |
| **Question** | (1) ~~Confirm the reference register (tonic octave beginning on the tonic letter in octave 4); printed hymnals may place the unmarked octave differently, for example for men's voices, or per piece.~~ **Resolved 2026-11-19 by Option B:** each part has its own reference, the tonic octave that contains the median sounding pitch of that part (D-058 amendment); the choice of which tonic is unmarked was then refined by point 6 (the tonic nearest the median). (2) Should two or more octaves be shown as repeated marks (`d''`, `d,,`) as now, or in another style? (3) Should there be an option to hide the marks, or to override the reference octave per score or per part? (4) Real hymnals may print the lower mark as a subscript dot or comma; only the owner's `d,` form is implemented. (5) A tritone `<transpose>` with no `<diatonic>` is read as an augmented fourth. (6) ~~"Nearest" in Option B is implemented as the tonic octave that CONTAINS the median (Do <= median < Do + 12), or the Do pitch nearest the median.~~ **Resolved 2026-11-19 by the owner: the Do pitch nearest the median; an exact tie picks the lower tonic (D-058, clarified amendment).** The Alleluia bass (G major, median D3) now reads its tonic G3 as an unmarked `d`. |
| **Blocked feature** | None. The rule in D-058 is applied everywhere and documented. |
| **Source** | D-058. |

---


---

### D-107 — ACAPELLA replaces Recorded Choir (Baseline); the production selector offers three instruments

| Field | Value |
|---|---|
| **Decision** | (1) The approved recorded-choir baseline (PR #27, "Phrase (recorded transitions)") is released as **ACAPELLA**. Internal id `recorded-choir-baseline`, the bank, its cache name and the sound are unchanged. (2) The instrument selector offers exactly ACAPELLA, Pipe Organ and Synth (triangle), in that order. The default stays Synth. Choir Voice stays in the code and tests (`INSTRUMENT_IDS`) but is not selectable; a stored instrument that is not selectable opens on Synth. Choir Voice 2 and Choir Samples are not part of production. (3) Preparing the voices ends with a clear error and a Try again button after 20 s without progress, and a download after 20 s without data; a wait replaced by a newer one ends quietly. (4) The bank is fetched when ACAPELLA is chosen, transferred to a worker and decoded once per visit. |
| **Rationale** | The owner approved the baseline sound and asked for three instruments. The status line could stay at "Preparing the choir: n%": a preparation replaced by a newer plan was never ended, and its timer rewrote the status every 100 ms from the dead plan (reproduced in a unit test on the PR #27 code). |
| **Impact** | `src/audio/recordedChoir/*`, `engine.ts`, `src/state/instrumentPreference.ts`, `PlaybackControls.tsx`, `build/serviceWorkerPlugin.ts`. Docs: `docs/audio/ACAPELLA.md`. Legal review of the VocalSet singers' voice rights is pending. |

### D-108 — Playback follows by system, not by note

| Field | Value |
|---|---|
| **Decision** | The page follows playback by the whole system the sounding measure is in (all four parts of that line), in the staff view and the sol-fa view. It scrolls only when that system, together with the next one if both fit, is not within the safe part of the viewport (above the fixed transport bar or floating toolbar), then once, to put the system at the top. Wheel, touch drag and scrolling keys pause following for 4 s; keys count only when the page itself has them (the target is the body or the document: arrows, Space, PageUp, PageDown, Home, End), so a widget's own arrow keys (the floating toolbar) do not pause it. A press on the page scrollbar or the middle button (autoscroll) also pauses, and the scroll events that follow it keep the pause until the next press or key, or until the page has been still for 1.5 s. When a pause ends, the view that is following checks the current system once (it scrolls only if that system is out of view). Limits: a scrollbar drag or autoscroll is recognised only from its first press, and scrolls that start with no input of ours or the singer's (layout changes, focus moves, an overlay scrollbar that has no width, browser find) are not guessed at, so they never pause following; a nested scroll container is not followed (the page is the only scroller). Reduced motion uses an instant scroll. With "Staff and sol-fa" shown, the staff view follows (it replaces the rule that left both views still). It amends D-063 (the follow rule); "Back to top" still pauses following until a sounding system is in view again. |
| **Rationale** | Following the lowest sounding note with `scrollIntoView({block:'nearest'})` put the active system at the bottom edge, cut off its lower parts, and in the combined view never scrolled. |
| **Impact** | `src/components/ScoreView/followScroll.ts`, `MeasureBlock.tsx`, `StaffView.tsx`, `src/App.tsx`. |

### D-109 — ACAPELLA prepares once; "Preparing the choir" only before a Play's first sound

| Field | Value |
|---|---|
| **Decision** | (1) A plan (the notes of the pass for one score, tempo, loop on or off, loop region and part types) is made once and kept. Pause, Resume, Stop then Play, Replay, Solo, My Part and a loop wrap reuse it and its units; none starts a new plan or a build job, touches the loader, or sets "Preparing". Reuse is decided from the request alone (no planning). Only a new score, a tempo change, a loop change (including loop on or off), a seek outside the built part or leaving ACAPELLA plans again. A tempo or loop change while paused or stopped frees the old plan at once. A Resume before the beat where a mid-region seek began uses the plan of the next passes when it is built far enough. (2) A plan whose units fit `FULL_BUILD_BYTES` (48 MB of 16-bit samples at the context rate; Lift Every Voice and Sing, 52 s, 4 parts, is about 41 MB at 48 kHz) is built whole and kept, muted parts included. A larger plan (Where You Lead, 267 s, 76 MB estimated) is rolling: built 40 s ahead of the playing note, units that have played are let go, and its Replay plans again before the first sound. A loop over a rolling region (and a loop where the plan from a seek and the plan of the next passes together exceed the cap) is rolling too: the next pass is planned and built (20 s ahead) while the last 40 s of this one play, becomes the plan at the wrap, and the pass that played is released, so at most two plans exist and memory stays within about two windows. A loop that fits the cap keeps its units for all passes. (3) "Preparing the choir" shows only while a Play waits for its first sound (also after Choosing ACAPELLA while another instrument plays, since no ACAPELLA sound has started). That wait is `START_LEAD` (3 s of every voice) plus the part of the hymn that a builder slower than 1.5 times playback cannot make up, from the speed measured over the last seconds of units arriving. A Resume or Replay of a plan that has already sounded needs only the 3 s. It has a time budget of 25 s with a progress bar: if by then the builder is slower than about 0.25 times real time (mean of its voices over the wait), or its slowest voice has not moved, the wait ends with the error "this device is too slow to prepare the choir in time" and Try again; otherwise playback starts as soon as 3 s are ready (a late unit later is a visible catch-up). A builder that delivers nothing for 20 s ends it with "no progress". (4) Inside a hymn that has sounded, a wait for a late unit, or for new units after a tempo or loop change, is a catch-up: no "Preparing", a lead of 3 s plus at most 6 s (never the whole rest of the hymn), and after 1 s the live status "Waiting for the choir to catch up…" (role=status, polite, no percentage). It has a budget of 11 s: a builder slower than about 0.25 times real time over it, or with no progress, ends with the same error and Try again; a faster one resumes with 3 s ready; a catch-up still not done after 22 s ends with the error. More than 4 catch-ups in 15 s also ends with the error, and drops the plan (the next Play plans again, before its first sound). The instrument is never switched. The failure clears on the next Play that works. (5) Pause and Stop end a wait that is still going (the first-sound wait or a catch-up): its status clears, `play()` resolves false and the page returns to stopped; the plan and its build are kept. The builder stays on while a retained plan is not finished (and while anything waits or plays), so Resume and Replay find it built (up to the memory cap); it is switched off by a finished plan, discard, dispose or an error. Choosing another instrument during the first-sound wait does the same. (6) `engine.play()` resolves true when playback started and false when the start was cancelled (Pause, Stop, a new score, another instrument, a tempo or loop change while it waited). (7) A tempo or loop change while the choir plays genuinely needs new units: the sound stops, the engine plans again 250 ms after the last change and resumes by itself from the same beat through the catch-up path (4), never "Preparing". (8) One AudioContext and one worker per visit; leaving ACAPELLA still releases the worker and the decoded bank (D-107). Plan ids are unique over the page, so a late unit of an old voice's plan cannot reach a new plan in the shared worker. |
| **Rationale** | Owner report: "Preparing the choir" returned on Play and two or three times during a hymn, each time pausing the music. Causes found: every Play set "Preparing" and re-planned, because played units were released after 20 s of look-ahead and a Stop then Play (or Replay) started before them; the builder only worked 20 s ahead, so a builder under 1 times real time ran out of units and the engine re-prepared mid-hymn, with the banner. Reproduced on the production build at 14 times slower worker CPU (2 appearances mid-hymn, 377 of 507 sources) and in a unit test with a builder at 0.3 and 0.5 times real time. |
| **Impact** | `src/audio/recordedChoir/voice.ts`, `loader.ts` (test seam `setRecordedBuilder`), `src/audio/engine.ts`. Unit contents unchanged (byte-identical hashes, 507 and 140 units). Memory: about +37 MB of units kept for a hymn the size of Lift (peak renderer RSS 325 MB against 294 MB; 172 MB for the page alone). Tests: `recordedChoirNoReprepare.test.ts`, `recordedChoirBounded.test.ts` (review findings: bounded waits, cancel on Pause/Stop, loop in the plan key, rolling plans and loops, builder after Pause, memory), `recordedPlayCancelled.test.ts`; fake builder `fakeRecordedBuilder.ts`; browser script `docs/audio/tools/acapella/noreprepare.mjs`. Limits: a builder between the floors and about 1 times real time plays with visible catch-ups (a slow phone is slow, not hidden); the speed floors are read from units that arrive in runs, so they are good to about ±0.1; not verified on a real phone. |

### D-110 — CAC hymn catalogue: index, per-hymn details and manifest; local submissions; import script

| Field | Value |
|---|---|
| **Decision** | (1) **Layout.** The authoring file `data/catalogue/catalogue.json` (the D-104 model, schema version 1, unchanged) is built by `scripts/catalogue-import.mjs` into `public/catalogue/`: `index.json` (one short record per hymn for search), `hymns/<id>.<hash16>.json` (one validated D-104 catalogue per hymn: first line, lyrics where the rights allow, notes, sources) and `manifest.json` (names the index by SHA-256). `public/catalogue/cac-catalogue.json` is removed. (2) **Demonstration data removed.** The two invented editions, their 17 numbers and the two invented rights-unknown and restricted hymns are gone from the shipped data (tests keep synthetic fixtures). The 9 library hymns and carols stay with their licences. No CAC number, title, tune, lyric or score is added: none has a verified source. The page says "N hymns available; more coming". (3) **Rights gate.** The build refuses unknown rights, with one exception: a hymn whose text rights are unknown but which has a playable score of known rights ships with code `unk` and shows no words (Amazing Grace and the four carols). The app drops an index record without a known code at load. The exception is the owner's to keep or remove (`shipErrors`). (4) **Offline and updates.** The index and manifest are precached; detail files are cached by the service worker in `solfa-catalogue-v1` when a hymn's Details are opened and are kept across app updates; a changed hymn has a new file name, and the page replaces only cached files whose hash changed. (5) **Search.** One ranking over number, title, tune, metre (normalised, CM/LM/SM) and topic, with topic and metre chips. (6) **Submissions.** Local only: `localStorage` key `clef2do.hymn-submissions`, separate from saved scores; export as a JSON file or a prefilled GitHub issue URL (no name or contact in the public text); nothing is called accepted; the old request list is copied in once. No score file is attached or uploaded. (7) **Outstanding.** "O Come All Ye Faithful" is not created: the owner's cross-staff file is not in the repository and importer defect D4 is outstanding. |
| **Rationale** | The owner needs a searchable catalogue that can reach 1,000+ hymns without a large download, with rights respected and an honest path for missing material. A small index keeps search instant on a phone (about 217 bytes per hymn, 32 KB gzipped for 1,000), and hash-named detail files give incremental updates with no server. |
| **Impact** | `src/catalogue/files.ts`, `client.ts`, `indexSearch.ts`, `importCsv.ts`, `submissions.ts`, `scripts/catalogue-import.mjs`, `build/serviceWorkerSource.ts`, `build/serviceWorkerPlugin.ts`, `src/components/ScoreImport/HymnCatalogue.tsx`, `SubmissionPanel.tsx`, `docs/architecture/CATALOGUE.md`. `src/catalogue/loader.ts` (the old whole-file loader) is no longer used by the app and is kept with its tests. |

### D-111 — Tempo map, written dynamics, slurs and articulations (playback only)

| Field | Value |
|---|---|
| **Decision** | (1) **Read.** `<sound tempo>` and `<metronome>` (any beat unit from maxima to 128th, dotted or not, converted to quarter notes per minute; the first number of "c. 72" or "60-66"), at their position in the measure (a `<offset sound="yes">` moves it). A tempo in any part applies to all parts; the first part to state a position wins. Words without a number are ignored; an unusable number (zero, above 1000, no digits, a metric modulation) is counted. Dynamics: ppp pp p mp mf f ff fff fp sf sfz sfp (and fz, rf, rfz, sffz), wedges (crescendo, diminuendo, stop, by number) and `<sound dynamics>` (percent of forte, used only when the direction names no mark). A direction that names a `<staff>` reaches only the voices of that staff; a direction that names none reaches every voice of its own part, and never another part. A direction's `<voice>` is not used (notation programs attach a mark to one voice while meaning the staff). Slurs (`start`, `stop`, `continue`, numbered) and articulations (staccato and staccatissimo, tenuto, accent and strong accent) are read from each note; fermatas stay as in D-055. Unbalanced slurs, unmatched wedges and unknown dynamics are counted in `Score.ignoredMarks` and never throw. (2) **Model.** `Measure.tempos` and `Measure.dynamics` (quarter-note positions in the measure), `NoteEvent.slurs` and `NoteEvent.articulations`. Nothing here changes a pitch, a duration, a tie, a lyric or the sol-fa. A slur is paired by number within the part (across barlines and across the staves of a voice, D4) and is kept apart from ties: it never creates or removes a tie, and a tie never makes a slur. (3) **Tempo semantics.** `Timeline.tempoMap` holds the tempo changes in play order (repeats and jumps repeat the tempo in force), in displayed beats per minute. `src/audio/tempoMap.ts` is the one place that turns beats into seconds: the scheduler, the position and highlighting, loops, seeks, tempo changes while playing and the ACAPELLA planner all use it, so they cannot drift apart. The score's first stated tempo (rounded, 30 to 240) is the control's starting value; a score that states none starts at 80 as before. With several tempos the control scales the whole map (the first tempo runs at the control, every other tempo keeps its ratio to it). A score with no map or one tempo has exactly the old constant arithmetic. In a compound meter the control counts displayed beats (a dotted quarter in 6/8), so a file that states quarter = 80 in 6/8 opens at 53 (the built-in Silent Night); the sound is the tempo the file states. The tempo is not stored with saved scores or practice links, so nothing stored changes meaning; a score that states a tempo now opens at it instead of 80 (a melody recorded in the app opens at its recorded tempo). (4) **ACAPELLA.** The plan converts beat positions to seconds with the same map before units are made, so unit construction is unchanged (pinned hashes `b8d35940ec24c59f79fc6c37` and `d96b85c333e2d4fdc497976d` pass) and highlighting follows the sound across a change. The plan key still holds the control's bpm; D-109 is untouched. ACAPELLA ignores slurs and staccato (they would change units). (5) **Dynamics.** Gain relative to the loudness every score had before (1.0 = that loudness): ppp 0.25, pp 0.35, p 0.5, mp 0.65, mf 0.8, f 1.0, ff 1.15, fff 1.15 (the cap), fp 0.5 after a forte attack, sf, sfz, sfp a short accent of 1.3 times the level in force (decays over 0.25 s), an accent sign 1.2 times. The level before the first mark of a part with marks is mf (0.8). A wedge goes linearly from the level where it starts to the mark that follows it (within a beat, in the right direction), else one step (x1.25) louder or softer. Gains are held between 0.2 and 1.15. The gain is a per-part node after the part's mix gain: Mixer, Solo and My Part multiply with it, and every instrument, ACAPELLA included, is shaped there and never inside a unit. A score or part with no marks has no such node and plays exactly as before. (6) **Setting.** "Follow written dynamics" (checkbox, shown only for a score that has dynamics), stored in `localStorage` key `solfa-studio.follow-dynamics`, default ON. Measured with an `OfflineAudioContext` in headless Chromium through the real note voices and the engine's gain wiring (four parts, unison-spread chord on every beat, master 0.8): Synth peak 0.737 with no markings, 0.848 at ff/fff with sfz and accents (cap 1.15 x 0.737); Pipe Organ 0.412 and 0.474. No sample reaches 1.0, so ON is safe; with the setting off the output is the same as with no markings. (7) **Slurs and articulations in playback.** A note slurred into the note that follows at once (no rest between) gets back the short gap that D-094 leaves before a repeated note (legato); its written length and the next attack are unchanged. Staccato sounds half the length (not under 0.08 s) on Synth and Pipe Organ; tenuto is read and has no effect; an accent sign is a short louder attack. Nothing is drawn: the staff view has no place for slur arcs that is not a layout change, so the data is kept and not shown. |
| **Rationale** | Choir singers practise from scores that state tempo and dynamics; a fixed 80 BPM and uniform loudness misrepresent them. All of it is playback-only, so the written pitch, duration and sol-fa stay exactly as imported. |
| **Impact** | `src/audio/tempoMap.ts`, `dynamics.ts`, `timeline.ts`, `scheduler.ts`, `engine.ts`, `recordedChoir/plan.ts`, `voice.ts`; `src/music/slurs.ts`, `buildScore.ts`, `types.ts`; `src/import/parseMusicXml.ts`, `splitVoices.ts`, `types.ts`; `src/state/dynamicsPreference.ts`, `playbackState.ts`; `PlaybackControls.tsx`; Help text. Tests: `tempoDynamics.test.ts`, `tempoDynamicsSlurs.test.ts`. Limits: slur pairing is per voice, so a slur that starts in one voice and stops in another, or starts on a skipped grace note, is ignored and counted in `Score.ignoredMarks` (not shown to the user: 623 of 1,376 importing corpus files have such marks, and a new notice would change every pinned notice list); tempo words ("rit.", "a tempo") and fermata lengthening are not played; a metric modulation is ignored; wedge targets are approximate; only the first part's position wins when parts disagree on a tempo. |

## Decision Count Summary

Counted from the entries actually present in this file.

| Category | Count |
|---|---|
| Accepted | 94 (D-001 – D-013, D-015, D-017, D-021 – D-052, D-054, D-055, D-058, D-060 – D-066, D-069 – D-078, D-080, D-083, D-087 – D-111) |
| Proposed (pending verification or review) | 15 (D-016, D-018, D-020, D-053, D-056, D-057, D-059, D-067, D-068, D-079, D-081, D-082, D-084, D-085, D-086) |
| Superseded | 2 (D-014, by D-038; D-019, by D-058) |
| Unresolved | 15 (U-002, U-003, U-005 – U-008, U-010 – U-012, U-014, U-020 – U-024) |
| Resolved | 2 (U-004, by D-058; U-017, by D-106) |
| **Total entries** | **128** |
