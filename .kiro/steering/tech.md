# Solfa Studio — Technical Steering Document

**Hackathon:** Kiroween 2026  
**Date created:** 2026-11-11  
**Status:** Active development

---

## Current Scaffold (as of project start)

Confirmed from `package.json` and `src/`:

| Item | Value |
|---|---|
| Runtime dependencies | `react ^19.3.1`, `react-dom ^19.3.1` |
| Build tool | `vite ^8.3.6` |
| Language | `typescript ~6.0.3` |
| Linting | `eslint ^10.14.0`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` |
| Vite plugin | `@vitejs/plugin-react ^6.1.2` |
| `tsconfig.app.json` options (inspected) | `erasableSyntaxOnly: true`, `verbatimModuleSyntax: true`, `allowImportingTsExtensions: true`, `noUnusedParameters: true`, `noUnusedLocals: true`, `moduleResolution: "bundler"`, `types: ["vite/client"]` |
| `strict` | `"strict": true` added to `tsconfig.app.json` by task 1.1 on 2026-11-12; `tsc -b` passes (see `decisions.md` D-003) |
| Test runner | **Installed (task 1.1, 2026-11-12):** Vitest `5.1.0` and `happy-dom` `21.0.4`, exact pins (D-031) |
| State management | **None installed yet** |
| Routing | **None installed yet** |
| Audio library | **None installed yet** |
| Source files | `main.tsx`, `App.tsx`, `App.css`, `index.css`, `assets/` |

No application logic has been written yet. The scaffold is clean.

---

## 1. Application Architecture

- **Framework:** React 19 with TypeScript, built and served by Vite.
- **SPA:** Single-page, client-side application. No server-side rendering.
- **No backend:** No database, no authentication, no API server, no server-side score processing.
- **Local processing only:** All imported score files are read and processed entirely in the browser. No score content is sent to any external service.
- **Module format:** ES modules throughout (`"type": "module"` in `package.json`).

---

## 2. Lightweight Development

- **Hardware constraint:** The primary development machine has 8 GB RAM and limited CPU headroom. This is a hard constraint, not a preference.
- **Memory and CPU:** Prefer solutions with low baseline memory usage and minimal background CPU activity. Measure before optimising, but design with this limit in mind from the start.
- **Dependencies:** Do not add a dependency without a clear justification. Prefer browser-native APIs over third-party libraries where the native API is sufficient.
- **Abstractions:** Avoid unnecessary indirection. Add abstraction layers only when they reduce complexity, not to follow patterns for their own sake.
- **Lazy loading:** Keep large or specialised modules (e.g. MusicXML parser, audio engine) separate and load them only when the user triggers the relevant feature. Do not load them at startup.
- **Background work:** Avoid timers, observers or background tasks that run when not needed.

---

## 3. MusicXML Processing

- **Supported formats:** `.mxl` (ZIP-compressed MusicXML), `.musicxml` (plain XML), `.xml` (plain XML).
- **Import cases treated separately:**
  - `.mxl` — decompress the ZIP, locate the root MusicXML file from `META-INF/container.xml`, then parse.
  - `.musicxml` / `.xml` — parse the XML directly.
- **Processing pipeline — keep these stages separate:**
  1. File reading (FileReader / ArrayBuffer)
  2. Decompression (`.mxl` only)
  3. XML validation (is this a MusicXML document?)
  4. Structural parsing (extract parts, measures, notes, attributes)
  5. Musical interpretation (assign pitches, durations, dynamics, lyrics to a domain model)
- **Data preservation:** Retain all musical information needed for SATB sol-fa display and playback. Do not silently discard notes, rests, ties, lyrics, key signatures or time signatures.
- **Error handling:** Unsupported or malformed files must produce a clear, user-readable error message. Silent failures are not acceptable.
- **One voice per part:** Every part of the score model holds one musical voice. A `<chord/>` tone is kept on the note event of its voice (D-048); only a chord tone that has no pitched note before it in the same measure, is in a different voice, has a different duration, carries a lyric or is unpitched is rejected with `UNSUPPORTED_CHORD`. A MusicXML `<part>` with two to four voices on one staff is separated into one part per voice (D-042, D-044); time a voice does not write becomes an implied rest (`RestEvent.implied`) only where the rest of the staff rests, and otherwise unresolved time (`UnresolvedEvent`, `kind: 'unresolved'`: never a rest, not played, shown as "?", part flagged incomplete); each measure is as long as its furthest cursor position (D-044). More than four voices, `<backup>` or `<forward>` in a one-voice part, overlapping events in one voice and an unrepresentable unwritten span are rejected with `UNSUPPORTED_VOICE_STRUCTURE`, and hidden notes on a shared staff with `UNSUPPORTED_NOTATION`. The parser (stage 4) rejects these rather than skipping them, and `buildScore` repeats the chord and voice checks. The whole import fails with a message naming the part and first offending measure. No flattening or merging (D-022). Any note or rest lacking a `<duration>` is likewise rejected for the whole import with `UNSUPPORTED_NOTE_DURATION` (D-030); the parser detects them and `buildScore` repeats the check (duration must be a positive integer). The message names the part and first offending measure; such notes are never omitted, given an invented duration or mis-timed. Grace notes are skipped and counted, and cue notes become rests, each with a notice (D-046).
- **Implicit (pickup) measures:** `implicit="yes"` measures are accepted when 0 < duration sum ≤ nominal measure duration; other measures must match exactly, compared with integer arithmetic (D-021).
- **Ticks are authoritative:** `durationTicks` is the timing of every note and rest. `durationType` and `dotCount` are written-notation attributes; when `<type>` is absent it is inferred exactly from the ticks using integer rational arithmetic (D-023).
- **Divisions per part per measure:** There is no score-wide divisions value. `Measure.divisionsPerQuarter` is carried forward per part; a part with events but no divisions fails with `SCORE_BUILD_ERROR` (D-025).
- **Error model:** Import failures are `ImportError` with a typed code (e.g. `MXL_INVALID_ZIP`, `XML_MALFORMED`, `MEASURE_DURATION_MISMATCH`); `InvalidTimeSignatureError extends ImportError` is the only other named class.
- **ZIP safety (`.mxl`):** Reject if uncompressed output exceeds 50 MB, measured on bytes actually produced; only compression methods 0 (stored) and 8 (deflate); ZIP64 unsupported; bounds-check the end-of-central-directory record, entry count, central-directory offset/size, local-header offsets and name/extra lengths; reject encrypted entries and corrupt or truncated deflate data. All map to `MXL_INVALID_ZIP` with distinct messages.
- **Lazy loading:** `parseMusicXml.ts` is reachable only through the single dynamic `import('./parseMusicXml.ts')` in `pipeline.ts`. The `.ts` extension is used because `allowImportingTsExtensions` is on (D-029). Any parser library is imported only inside `parseMusicXml.ts`. The production build output is checked to confirm the parser is not in the entry chunk.
- **Sample scores:** A tiny static catalogue lists sample names; sample XML lives in a registry loaded only through a dynamic `import()` inside `loadSampleScore` (D-027).
- **MusicXML parser strategy: Accepted (D-032, 2026-11-13).** A custom, targeted TypeScript parser using the browser's native `DOMParser`, with targeted direct-child iteration only (no `getElementsByTagName` or other broad descendant searches). No third-party parser dependency is adopted and none is installed. The parser stays isolated from React and is loaded only through the existing lazy-loading pipeline. Real-browser smoke testing is required in addition to automated tests before the parser is accepted. The parser rules for attribute ordering, string measure numbers, traditional keys only, unpitched and multi-staff rejection, lyric joining, error precedence and the title source are fixed by D-033 (formerly U-019).

---

## 4. Musical Logic

- **Separation of concerns:** Pitch interpretation, movable-do sol-fa conversion, rhythm interpretation and key transposition are pure functions or modules — they must not be embedded in React components.
- **Domain model:** Define a typed internal representation of a score (parts, measures, beats, notes, rests) that is independent of both MusicXML structure and UI.
- **DOM rule:** Modules in `src/music/` are free of React and DOM. Only `src/import/` modules may use browser-native APIs (DOMParser, DecompressionStream, File), and they stay free of React (D-004 amended, D-026).
- **Domain enumerations:** `SatbVoice` is not a TypeScript `enum` because `erasableSyntaxOnly` is on. It is a string-literal union `'Soprano' | 'Alto' | 'Tenor' | 'Bass'` with a same-named `as const` object (D-028).
- **Time signatures:** A time signature is exactly one of simple or compound; both or neither throws `InvalidTimeSignatureError` (D-024).
- **Testability:** Musical rules must be testable in isolation without rendering or audio.
- **Movable-do system:** Sol-fa syllables are relative to the tonic: Do Re Mi Fa Sol La Ti. Chromatic syllable conventions are defined in `.kiro/steering/solfa-rules.md` §3. The raised chromatic syllables (Di, Ri, Fi, Si, Li) are a proposed default; the lowered chromatic syllables are **unresolved (U-002)** and must not be treated as confirmed. Do not implement chromatic display until U-002 is resolved. See `decisions.md` D-018 and U-002.
- **Unresolved sol-fa conventions:**
  - Display notation for a key change (U-012). How syllables are assigned after a key change is already decided: they are re-calculated from the point of change (D-011).
  - Display convention for tied notes across bar lines (dash, repeated syllable, or both?).
  - Treatment of voices that share a staff (e.g. S/A on a treble clef grand staff).

---

## 5. Audio

- **Preferred approach:** Use the browser's native Web Audio API. Do not install an audio library until it is clear the Web Audio API cannot meet the requirements without unreasonable complexity.
- **No audio library is installed yet.** This is an explicit decision to defer, not an oversight.
- **Playback requirements the audio engine must satisfy:**
  - Play individual SATB parts independently.
  - Tempo control (variable BPM).
  - Solo and mute per part.
  - Loop a selected range of bars.
  - Emit beat/note events for synchronised score highlighting.
- **Performance:** Audio scheduling must not cause frame drops or excessive CPU usage. Use the Web Audio API's lookahead scheduling pattern rather than `setInterval`-based note triggering.
- **Synthesis approach:** Unresolved — options include oscillator-based synthesis, sampled instrument playback, or a lightweight soundfont approach. Decide when implementing the playback feature.

---

## 6. Offline and Sharing

- **PWA offline support:** Implemented with a dependency-free service worker generated at build time by `build/serviceWorkerPlugin.ts` (D-038, superseding the proposed `vite-plugin-pwa`).
- **Score data locality:** Imported scores stay in the browser (memory or `localStorage`/`IndexedDB`). They are never uploaded.
- **Printing and PDF:** Use `window.print()` with a print-specific CSS stylesheet. Avoid a PDF generation library unless browser print-to-PDF proves insufficient.
- **Sharing:** Implemented per D-039: the user's own score file is shared through the system share sheet or downloaded; links exist only for bundled samples with view settings; user score content never goes into a URL.

---

## 7. Quality and Testing

- **TypeScript strictness:** Use strict mode (`"strict": true` in `tsconfig`). Avoid `any`; use `unknown` with type guards where the type is genuinely uncertain.
- **Test runner:** Vitest `5.1.0`, pinned exactly (D-031). Installed by task 1.1 on 2026-11-12 and configured in `vite.config.ts` (`environment: 'node'`, `include: ['src/**/*.test.ts']`); scripts `test` (`vitest --run`) and `test:watch` (`vitest`).
- **Test coverage priorities:**
  1. Movable-do sol-fa conversion (pitch → syllable mapping for all 12 keys).
  2. Rhythm interpretation (note duration → beat grid mapping).
  3. MusicXML parsing (round-trip fidelity for representative SATB scores).
  4. Key transposition (pitch relationships preserved under transposition).
- **Test environment (D-026):** Default environment is `node`. Tests of modules that use browser APIs select `happy-dom` per file with a `// @vitest-environment happy-dom` header comment. `happy-dom` is an approved devDependency, pinned exactly at `21.0.4` (D-031). Tests import vitest APIs explicitly (no globals are configured).
- **Vitest version decision (D-031):** Vitest `5.1.0`, exact pin; `happy-dom` `21.0.4`, exact pin. Evidence (npm registry metadata for vitest@5.1.0, checked 2026-11-12): `peerDependencies.vite` = "^6.4.0 || ^7.0.0 || ^8.0.0" (installed Vite 8.3.7); `engines.node` = "^22.12.0 || ^24.0.0 || >=26.0.0" (installed Node v24.21.0); optional peer `@types/node` "^22.0.0 || >=24.0.0" (project ^24.19.2); `happy-dom` is an optional peer. happy-dom 21.0.4 has `engines.node` >=20.0.0. Installed by task 1.1 on 2026-11-12 after re-verifying the registry metadata and the installed Node and Vite versions, using `pnpm add -D --save-exact vitest@5.1.0 happy-dom@21.0.4`. The installation record is in D-031.
- **UI tests:** Lower priority. Focus automated testing on musical logic and data transformations.
- **Correctness over decoration:** A musically correct sol-fa rendering with minimal UI is more valuable than a polished UI with incorrect sol-fa.

---

- **Release gate:** the real toolchain must pass `pnpm exec tsc -b`, `pnpm run lint`, `pnpm test` and `pnpm run build` with installed dependencies (`implementation-manifesto.md` §6). Passed on 2026-11-14.
- **Property tests:** fast-check 4.10.2, exact pin (D-040); files named `*.pbt.test.ts`.
- **DOM helpers:** import stages find XML elements with `src/import/xmlDom.ts` (walk by `localName`), not `getElementsByTagNameNS('*', …)`, which happy-dom 21 does not support.

---

## 8. Technical Decision Discipline

- **Dependency rule:** No package is added without a written justification recorded here or in a companion ADR (Architecture Decision Record) note.
- **Decision log:** Record significant choices and their rationale in this document or in `.kiro/steering/decisions.md` as the project grows.
- **Unresolved choices:** Explicitly flag unresolved decisions rather than making arbitrary guesses. The current open items are:
  - Movable-do chromatic convention.
  - Key-change display notation (U-012).
  - Tied-note display convention.
  - SATB roles for voices separated from one staff (D-042/D-044 separate them; roles open as U-020).
  - Audio synthesis approach.

---

## What Is Not Decided Yet

The following are **not installed**. Unless a row says otherwise they are also not chosen and not assumed:

| Concern | Status |
|---|---|
| MusicXML parser | Not installed, by decision — approach accepted (D-032): custom targeted parser on native `DOMParser`, no third-party parser dependency; rules in D-033 |
| Audio engine | Not installed — Web Audio API preferred, library deferred |
| State management | Not installed — assess need when feature complexity justifies it |
| Routing | Not installed — assess need; may not be required for a single-view app |
| PWA plugin | Not used — offline support is a dependency-free build-time service worker (D-038) |
| PDF generation | Not installed — browser print preferred |
