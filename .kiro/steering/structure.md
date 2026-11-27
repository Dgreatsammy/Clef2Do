# Solfa Studio — Proposed Folder and Module Structure

**Project:** Solfa Studio — Kiroween 2026  
**Date created:** 2026-11-11  
**Status:** Proposed — not yet implemented  
**Audience:** Developers building the application.

> **Legend**
> - ✅ **EXISTS** — already present in the scaffold.
> - 🔵 **PROPOSED** — suggested structure; create when the relevant feature is started.
> - The existing scaffold files (`main.tsx`, `App.tsx`, etc.) must not be reorganised or deleted without agreement.

---

## Guiding Principles

1. **Musical logic lives outside React.** All sol-fa conversion, rhythm interpretation, transposition and score parsing are TypeScript modules under `src/music/` and `src/import/`. Neither imports React. `src/music/` has no DOM dependencies; only `src/import/` may use browser-native APIs (DOMParser, DecompressionStream, File) in isolated stages (D-004 amended, D-026).
2. **Small, focused modules.** Each file has one clear responsibility. Avoid barrel files that obscure dependencies.
3. **Lazy load heavy modules.** The MusicXML parser and audio engine are not imported at startup. They are loaded via dynamic `import()` when the user triggers the relevant action.
4. **Co-locate tests.** Unit tests live alongside the modules they test, in `__tests__/` subdirectories or as `.test.ts` siblings.
5. **No premature abstractions.** Add a folder or layer only when it is needed. The structure below reflects features planned for Solfa Studio; unused folders should not be created in advance.

---

## Top-Level Layout

```
solfa-studio/
├── public/                   ✅ Static assets served as-is (favicon, icons, manifest)
│   ├── favicon.svg           ✅
│   ├── icons.svg             ✅
│   ├── manifest.json         🔵 Add when implementing PWA offline support
│   └── library/              ✅ Music library: catalogue.json and .mxl scores (D-088, D-091; currently empty)
├── src/                      ✅ All application source
│   ├── main.tsx              ✅ Vite entry point — mount React root, register service worker
│   ├── App.tsx               ✅ Root component — top-level layout and routing (if any)
│   ├── App.css               ✅ Root-level styles
│   ├── index.css             ✅ Global CSS reset / design tokens
│   ├── assets/               ✅ Images and static resources imported by components
│   │
│   ├── components/           🔵 Reusable UI components (no business logic)
│   ├── pages/                🔵 Top-level page/view components
│   ├── import/               🔵 MusicXML file reading, decompression, validation, parsing, folder listing (folderScan.ts, D-091)
│   ├── music/                🔵 Domain types and all musical logic
│   ├── audio/                🔵 Web Audio API playback engine
│   ├── state/                🔵 Application-level state (score, preferences, playback)
│   ├── presentation/         ✅ Pure display layer: sol-fa labels, display conventions, score view model (no React)
│   ├── library/              ✅ Music library catalogue types, local search and fetch client (D-088)
│   ├── print/                🔵 Print layout helpers and PDF export
│   ├── pwa/                  🔵 Service worker registration and offline cache logic
│   └── utils/                🔵 General-purpose utilities (no domain knowledge)
│
├── .kiro/                    ✅ Kiro steering and configuration
├── package.json              ✅
├── vite.config.ts            ✅
├── tsconfig.app.json         ✅
└── index.html                ✅
```

---

## Detailed Module Map

### `src/components/` — UI components
🔵 Reusable presentational components. No MusicXML parsing, no sol-fa logic.

```
src/components/
├── ScoreImport/
│   ├── DropZone.tsx          File picker and drag-and-drop target
│   └── ImportError.tsx       User-readable error display for bad files
├── ScoreView/
│   ├── ScoreGrid.tsx         Outer container: renders all parts and all bars
│   ├── PartRow.tsx           One SATB voice row
│   ├── BarCell.tsx           One bar within a part row
│   ├── BeatCell.tsx          One beat cell: sol-fa syllable + lyric + duration marker
│   └── PlaybackCursor.tsx    Animated highlight over the active beat
├── PlaybackControls/
│   ├── TransportBar.tsx      Play / pause / stop / loop controls
│   ├── TempoSlider.tsx       BPM adjustment
│   └── VoiceToggles.tsx      Solo / mute buttons per SATB part
├── KeySelector.tsx           Key transposition picker
├── PracticeMode/
│   └── MyPartView.tsx        Isolated single-voice practice layout
└── common/
    ├── Button.tsx
    ├── Slider.tsx
    └── Icon.tsx
```

---

### `src/pages/` — Views
🔵 Top-level views composed from components. If routing is added, each page maps to a route.

```
src/pages/
├── HomePage.tsx              Landing / import screen (shown before a score is loaded)
└── ScorePage.tsx             Main view after a score is loaded (score + controls)
```

> **Routing note:** Solfa Studio may not need a router at all — it could be a single view that changes state rather than route. Decide when implementing navigation. See `tech.md` §8 (routing is unresolved).

---

### `src/import/` — MusicXML Import Pipeline
🔵 All file I/O, decompression, and parsing. No React, no audio, no sol-fa conversion.

```
src/import/
├── types.ts                  Types for the raw parsed MusicXML structure (pre-domain-model)
├── readFile.ts               Read a File object → ArrayBuffer or string
├── decompressMxl.ts          Unzip .mxl → locate root XML via META-INF/container.xml
├── validateXml.ts            Check the document is MusicXML before full parsing
├── parseMusicXml.ts          Parse validated XML → raw MusicXML structure (types.ts)
├── splitVoices.ts            Rebuild each voice's timeline; separate 2-4 voices on one staff into one part each, with unwritten time as implied rests or unresolved time (D-042, D-044)
├── errors.ts                 ImportError (typed code) and InvalidTimeSignatureError, with user-readable messages
├── pipeline.ts               Orchestrates the stages; sole dynamic import('./parseMusicXml.ts') (D-029); loadSampleScore
├── samples/
│   ├── catalogue.ts          Tiny static list of sample names/display names (UI list)
│   ├── index.ts              Sample XML content (Vite ?raw imports); loaded only via dynamic import() (D-027)
│   └── SOURCES.md            Provenance and licence of each sample encoding
└── __tests__/
    ├── readFile.test.ts
    ├── decompressMxl.test.ts
    ├── validateXml.test.ts
    ├── parseMusicXml.test.ts
    └── pipeline.test.ts
```

Modules here that use browser APIs select `happy-dom` per test file (see Test Layout).

**Pipeline stages** (match `tech.md` §3):
1. `readFile` — `File → ArrayBuffer | string`
2. `decompressMxl` — `.mxl ArrayBuffer → XML string` (skipped for `.musicxml`/`.xml`)
3. `validateXml` — `string → boolean | ImportError`
4. `parseMusicXml` — `string → RawScore`
5. *(Musical interpretation is handled in `src/music/`, not here)*

---

### `src/music/` — Musical Domain and Conversion Logic
🔵 The core of the application. Pure TypeScript. No React, no DOM, no audio.

```
src/music/
├── types.ts                  Domain model: Score, Part, Measure, Beat, Note, Rest, etc.
├── buildScore.ts             Transform RawScore (from import/) → Score domain model
├── solfa/
│   ├── syllables.ts          Syllable constants and lookup tables (Do Re Mi …)
│   ├── majorKey.ts           Pitch → sol-fa syllable for major keys (confirmed logic)
│   ├── minorKey.ts           ⚠️ BLOCKED — do not create or implement until minor key convention is confirmed (solfa-rules.md §4, decisions.md U-003)
│   ├── chromatic.ts          ⚠️ BLOCKED — do not create or implement until lowered chromatic syllable set is confirmed (solfa-rules.md §3, decisions.md U-002)
│   └── convert.ts            Entry point: Note → SolfaSyllable given an active key
├── rhythm/
│   ├── duration.ts           MusicXML <type> + <dot> → beat fraction; inferDurationType (ticks authoritative, D-023)
│   ├── beatGrid.ts           Distribute notes/rests across a beat grid per measure
│   └── timeSignature.ts      Parse <time> elements; classifyTimeSignature (exactly simple or compound, D-024)
├── satb/
│   └── identifyParts.ts      Match <part-name> → SatbVoice (S/A/T/B); SatbVoice is a string-literal union + const object, not an enum (D-028). Split voices are never identified (D-042)
├── transpose.ts              Shift a Score to a new key (preserves movable-do relationships)
├── lyrics.ts                 Extract and align lyric syllables with beat cells
├── ties.ts                   When a tie-stop note continues the previous note; shared by playback and the "tied" label (D-036 item 3)
└── __tests__/
    ├── majorKey.test.ts       Test all 12 major keys × 7 diatonic notes
    ├── duration.test.ts
    ├── durationInference.pbt.test.ts   Property: duration-inference round trip
    ├── measureAcceptance.pbt.test.ts   Property: measure acceptance rule (implicit vs non-implicit)
    ├── timeSignature.test.ts
    ├── beatGrid.test.ts
    ├── buildScore.test.ts
    ├── lyrics.test.ts
    ├── identifyParts.test.ts
    └── transpose.test.ts
```

**Key invariants:**
- `convert.ts` is the only entry point for sol-fa assignment; components never call lower-level syllable functions directly.
- All functions in `music/` are pure and synchronous (no side effects, no async).
- Unresolved conventions (chromatic, minor) must not be implemented. The corresponding files (`chromatic.ts`, `minorKey.ts`) are blocked until the decisions in `decisions.md` (U-002, U-003) are confirmed. Do not create these files as stubs that could be mistaken for provisional implementations. Shared-staff voices are separated in `src/import/splitVoices.ts` (D-042), not in the planned `music/satb/splitSharedPart.ts`, because the voice start positions exist only while parsing.

---

### `src/presentation/` — Display Layer (pure)
✅ Added for the score-presentation spec. Pure TypeScript, no React or DOM. Turns a `Score` plus the sol-fa engine output into display data.

```
src/presentation/
├── conventions.ts            SolfaConventions: every display convention, decided (decision ID) or unresolved (U-number) with its neutral fallback
├── formatNote.ts             Note label from the engine result (Sol per D-035; letter-name fallback for undecided conventions)
├── scoreViewModel.ts         Score summary, notices and the measure-by-measure grid with accessible labels
└── __tests__/
```

Components render this output and contain no musical logic (D-004). Unresolved conventions are changed only in `conventions.ts`.

---

### `src/audio/` — Web Audio API Playback Engine
🔵 Encapsulates all Web Audio API usage. Loaded lazily — not imported at startup.

```
src/audio/
├── types.ts                  PlaybackEvent, PartChannel, ScheduledNote, etc.
├── engine.ts                 AudioContext wrapper; initialise/suspend/resume
├── scheduler.ts              Lookahead scheduler — queues notes ahead of playback position
├── synthesiser.ts            🔵 STUB — synthesis approach unresolved (tech.md §5); oscillator placeholder only
├── partMixer.ts              GainNode per SATB part; solo/mute/volume control
├── playbackClock.ts          Emits beat-tick events for UI cursor synchronisation
└── __tests__/
    └── scheduler.test.ts
```

**Constraints:**
- Load `src/audio/engine.ts` via `import()` only after the user starts playback.
- The scheduler uses the Web Audio API lookahead pattern — no `setInterval` for note timing.
- Synthesis approach (oscillator vs samples vs soundfont) is not yet decided; `synthesiser.ts` is a placeholder.

---

### `src/state/` — Application State
🔵 Manages score, playback and preferences. Keeps state out of individual components.

```
src/state/
├── scoreStore.ts             Loaded Score domain object + import status
├── playbackStore.ts          Playback position, BPM, loop range, voice solo/mute flags
├── preferencesStore.ts       User settings: selected voice (My Part), key override, theme
└── types.ts                  Shared state shape types
```

> **State library:** No state management library is installed. Use React context + `useReducer` initially. Evaluate whether a library (e.g. Zustand) is needed only if state complexity grows. See `tech.md` §8 (state management unresolved).

---

### `src/print/` — Printing and PDF Export
🔵 Print layout logic. Uses browser `window.print()` and CSS `@media print`.

```
src/print/
├── PrintView.tsx             React component rendered only during print (hidden otherwise)
├── printStyles.css           @media print stylesheet — page breaks, font sizes, etc.
└── triggerPrint.ts           Wrapper around window.print() with before/after hooks
```

> No PDF generation library. If `window.print()` is insufficient, revisit this decision and document the reason in `tech.md`.

---

### `src/pwa/` — Offline / PWA Support
🔵 Service worker registration and cache management. Add when implementing offline support.

```
src/pwa/
└── registerSW.ts             Register the Vite-generated service worker; handle update prompts
```

> `vite-plugin-pwa` generates the service worker from `vite.config.ts`. `registerSW.ts` calls the generated registration helper and shows an "update available" prompt. Do not add this until the PWA feature is being implemented.

---

### `src/utils/` — General Utilities
🔵 Helpers with no domain knowledge. Keep small.

```
src/utils/
├── arrayUtils.ts             groupBy, chunk, zip, etc.
├── fileUtils.ts              MIME type checks, extension extraction
└── mathUtils.ts              gcd, lcm, clamp — used by rhythm and beat-grid logic
```

---

## Test Layout

Tests co-locate with the modules they cover.

```
src/music/__tests__/          Unit tests for all musical conversion logic
src/import/__tests__/         Unit tests for MusicXML parsing pipeline
src/audio/__tests__/          Unit tests for audio scheduler logic
```

> The test runner is decided: Vitest 5.1.0, exact pin (D-031). Vitest 5.1.0 and happy-dom 21.0.4 were installed and configured in Task 1.1 on 2026-11-12. See `tech.md` §7.
>
> Environment: the default is `node`. Test files for modules that use browser APIs (`src/import/`) start with `// @vitest-environment happy-dom`. Tests import vitest APIs explicitly (D-026).

---

## What to Build First

The recommended implementation order respects dependencies (no layer is built before the layer it depends on):

1. **`src/music/types.ts`** — define the domain model; everything else depends on it.
2. **`src/import/`** — file reading → decompression → validation → parsing.
3. **`src/music/buildScore.ts`** — convert raw parsed MusicXML to the domain model.
4. **`src/music/solfa/majorKey.ts`** + tests — sol-fa conversion for major keys (confirmed logic).
5. **`src/music/rhythm/`** — duration and beat grid.
6. **`src/components/ScoreImport/`** + **`src/components/ScoreView/`** — first visible output.
7. **`src/audio/`** (lazy-loaded) — playback.
8. **`src/state/`** — wire playback state to components.
9. **`src/print/`** — print layout.
10. **`src/pwa/`** — offline support.

Minor key handling, chromatic syllables and shared-part splitting are **not in this order** because their conventions are unresolved. Add them after the relevant decisions in `solfa-rules.md` are confirmed.
