# Design Document

## Feature: score-model-import

---

## Overview

The `score-model-import` feature builds the five-stage client-side pipeline that converts a `.mxl`, `.musicxml`, or `.xml` file (or a bundled sample score) into a typed, framework-independent `Score` domain model. The pipeline implements decision D-017 exactly: stages 1-4 live in `src/import/`, stage 5 (musical interpretation) lives in `src/music/buildScore.ts`. No sol-fa conversion, chromatic syllables or minor-key handling is included; the last two are blocked on unresolved decisions U-002 and U-003. Shared-part splitting was outside this feature's original scope and was added later in `src/import/splitVoices.ts` (D-042, which resolved U-009).

**Scope: one voice per part.** Every `RawPart` and `Part` holds exactly one musical voice (C5; Req 6.10-6.12, 8.12, 14.6-14.7). There is no flattening or merging of voices; chord tones stay on the note event of their voice (D-048). A MusicXML `<part>` with two to four voices on one staff is separated into one part per voice by `src/import/splitVoices.ts` (D-042, which resolves the former U-009, and D-044); the separated parts have no SATB role (U-020), and time a voice does not write is an implied rest only where every other voice of the staff that writes anything there rests; anywhere else it is unresolved time (`kind: 'unresolved'`), which is never a rest, plays nothing, is shown as "?" and makes the part's playback "incomplete" (D-044). Scores with more than four voices in one part, `<backup>` or `<forward>` in a one-voice part, overlapping events in one voice, hidden notes on a shared staff, or chords outside the layouts D-048 lists are rejected for the whole import with a typed `ImportError` (no partial `Score`).

**Scope: no duration-less notes (D-030).** Any note or rest lacking a MusicXML `<duration>` is unsupported in the first implementation. Grace notes are no longer rejected: they are skipped and counted, and cue notes become rests, each with a notice (D-046). Duration-less notes are rejected for the whole import (no partial `Score`) with `ImportError` code `UNSUPPORTED_NOTE_DURATION`. They are never silently omitted, never given an invented duration and never mis-timed. Future grace-note support is out of scope for the current implementation.

The pipeline is entirely client-side (D-001). No file content is transmitted to any server. The XML parser module is lazy-loaded via dynamic `import()` to keep the initial bundle small on mobile devices (D-013). Only `src/import/` modules may use browser-native APIs (`DOMParser`, `DecompressionStream`, `File`); `src/music/` is free of React and DOM.

### Note on TypeScript configuration (D-003)

`tsconfig.app.json` did not contain `"strict": true` when first inspected (2026-11-11). Task 1.1 added it on 2026-11-12, `tsc -b` passes, and D-003 is `Accepted`. Other relevant facts (inspected): `verbatimModuleSyntax: true` (use `import type` for type-only imports), `noUnusedParameters: true`, `allowImportingTsExtensions: true`, `moduleResolution: "bundler"`, and `erasableSyntaxOnly: true`. The last one forbids TypeScript `enum`, `namespace` and constructor parameter properties, so the design uses string-literal unions with `as const` objects, and error classes declare their fields explicitly.

---

## Architecture

### Pipeline Data-Flow

```
User File / Sample Score
        |
        v
+-----------------------------------------------------------------+
|  Pipeline Coordinator  (src/import/pipeline.ts)                  |
|  Returns: PipelineResult<Score>                                  |
|  { ok: true; value: Score } | { ok: false; error: ImportError }  |
+-----------------------------------------------------------------+
        |
        |  Stage 1
        v
+------------------------+
|  readFile.ts           |  File -> ArrayBuffer (.mxl)
|                        |       | string (.musicxml / .xml)
|  Input:  File          |
|  Output: FileContent   |
+------------------------+
        |
        |  Stage 2 (skipped for .musicxml / .xml)
        v
+------------------------+
|  decompressMxl.ts      |  ArrayBuffer -> XML string
|  (ZIP safety limits)   |
|  Input:  ArrayBuffer   |
|  Output: string        |
+------------------------+
        |
        |  Stage 3
        v
+------------------------+
|  validateXml.ts        |  string -> string (passthrough) | ImportError
+------------------------+
        |
        |  Stage 4  (single dynamic import('./parseMusicXml.ts'))
        v
+------------------------+
|  parseMusicXml.ts      |  string -> RawScore
|                        |  Separates 2-4 voices on one staff (D-042, D-044);
|                        |  rejects chords / a fifth voice / backup or forward in a
|                        |  one-voice part / unseparable voices /
|                        |  notes without <duration> (grace notes skipped, D-046)
|                        |  Strategy D-032; rules D-033
+------------------------+
        |
        |  Stage 5
        v
+------------------------+
|  buildScore.ts         |  RawScore -> Score
|  (src/music/)          |  Per-part divisions, duration inference,
|                        |  measure-duration check, defence-in-depth
+------------------------+
        |
        v
   Score (domain model)
```

### Mermaid Pipeline Diagram

```mermaid
flowchart TD
    A([User File / Sample Score]) --> B[readFile.ts<br/>Stage 1]
    B -- ArrayBuffer for .mxl --> C[decompressMxl.ts<br/>Stage 2]
    B -- string for .musicxml/.xml --> D
    C -- XML string --> D[validateXml.ts<br/>Stage 3]
    D -- validated string --> E["parseMusicXml.ts<br/>Stage 4<br/>lazy import()"]
    E -- RawScore --> F[buildScore.ts<br/>Stage 5<br/>src/music/]
    F --> G([Score domain model])
    G --> OK(["{ ok: true; value: Score }"])

    B -- ImportError --> ERR
    C -- ImportError --> ERR
    D -- ImportError --> ERR
    E -- ImportError incl. UNSUPPORTED_CHORD / UNSUPPORTED_VOICE_STRUCTURE / UNSUPPORTED_NOTE_DURATION --> ERR
    F -- ImportError incl. SCORE_BUILD_ERROR / MEASURE_DURATION_MISMATCH / DURATION_* --> ERR
    ERR(["{ ok: false; error: ImportError }"])
```

Any stage failure halts the pipeline and yields `{ ok: false; error }`; no partial `Score` is ever returned (Req 14.2, 14.6).

### Module Boundaries

```
src/
+-- import/                   Stages 1-4; pure TS, no React, no audio. Only place browser APIs are allowed.
|   +-- pipeline.ts           Pipeline coordinator (exists in design; not in structure.md)
|   +-- types.ts              RawScore and all raw MusicXML types
|   +-- readFile.ts           Stage 1
|   +-- decompressMxl.ts      Stage 2
|   +-- validateXml.ts        Stage 3
|   +-- parseMusicXml.ts      Stage 4 (D-032, D-033)
|   +-- errors.ts             ImportError, InvalidTimeSignatureError, ImportErrorCode
|   +-- samples/
|   |   +-- catalogue.ts      Tiny static list of names/display names (UI list; no XML)
|   |   +-- index.ts          XML content via Vite ?raw imports (dynamic import only)
|   |   +-- SOURCES.md        Provenance and licence of each bundled sample
|   |   +-- *.musicxml        Bundled sample scores
|   +-- __tests__/
|       +-- readFile.test.ts
|       +-- decompressMxl.test.ts
|       +-- validateXml.test.ts
|       +-- parseMusicXml.test.ts
|       +-- pipeline.test.ts
|       +-- rawScore.pbt.test.ts
+-- music/                    Stage 5 + domain model; pure TS, no DOM
    +-- types.ts              Score domain types
    +-- buildScore.ts         Stage 5
    +-- rhythm/
    |   +-- duration.ts       interpretDuration, inferDurationType
    |   +-- beatGrid.ts
    |   +-- timeSignature.ts  parseTimeSignature, classifyTimeSignature, resolveClassification
    +-- satb/
    |   +-- identifyParts.ts
    +-- lyrics.ts
    +-- __tests__/
        +-- identifyParts.test.ts
        +-- duration.test.ts
        +-- lyrics.test.ts
        +-- timeSignature.test.ts
        +-- beatGrid.test.ts
        +-- buildScore.test.ts
        +-- *.pbt.test.ts     (see Testing Strategy)
```

---

## Components and Interfaces

### 1. Pipeline Result Type and Coordinator (`src/import/pipeline.ts`)

The coordinator returns a discriminated union and never throws to the caller (Req 14.2, 14.3). The success field is named `value` everywhere.

```typescript
// src/import/pipeline.ts
import type { Score } from '../music/types.ts';
import { ImportError } from './errors.ts';

export type PipelineResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ImportError };

export async function runImportPipeline(file: File): Promise<PipelineResult<Score>>;
export async function loadSampleScore(name: string): Promise<PipelineResult<Score>>;
```

Internal modules throw typed `ImportError` instances. The coordinator wraps every stage in try/catch and converts thrown errors to `{ ok: false; error }`:

```typescript
async function runStage<T>(fn: () => Promise<T> | T): Promise<PipelineResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    if (err instanceof ImportError) return { ok: false, error: err };
    return { ok: false, error: new ImportError('INTERNAL_ERROR', String(err).slice(0, 200)) };
  }
}
```

**Lazy loading (C11; Req 15.1, 15.6-15.7).** `parseMusicXml.ts` is reachable only through this single dynamic import. The specifier uses the `.ts` extension because `allowImportingTsExtensions` is true and `moduleResolution` is `bundler` (this replaces any earlier `.js` specifier):

```typescript
// The ONLY place parseMusicXml is imported (static string specifier so Vite splits a chunk).
const { parseMusicXml } = await import('./parseMusicXml.ts').catch(() => {
  throw new ImportError(
    'PARSER_LOAD_FAILED',
    'Could not load the parser module. Check your connection and reload the page.'
  );
});
```

**Samples dynamic import (C12).** The sample XML registry is also loaded lazily so sample XML is not in the initial bundle:

```typescript
const { SAMPLE_SCORES } = await import('./samples/index.ts');
```

Verification of chunk splitting is performed in task 8 by inspecting the production build output (`dist/assets`): neither the parser nor any parser library may appear in the entry chunk.

---

### 2. Error Types (`src/import/errors.ts`)

```typescript
// src/import/errors.ts

export type ImportErrorCode =
  | 'FILE_UNSUPPORTED_EXTENSION'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'MXL_INVALID_ZIP'
  | 'MXL_MISSING_CONTAINER'
  | 'MXL_NO_ROOTFILE'
  | 'MXL_ROOTFILE_NOT_FOUND'
  | 'XML_MALFORMED'
  | 'XML_NOT_MUSICXML'
  | 'XML_TIMEWISE_UNSUPPORTED'
  | 'DURATION_UNKNOWN_TYPE'
  | 'DURATION_INVALID_DOT_COUNT'
  | 'TIME_SIG_INVALID'
  | 'SAMPLE_NOT_FOUND'
  | 'SCORE_BUILD_ERROR'
  | 'MEASURE_DURATION_MISMATCH'
  | 'PARSER_NOT_IMPLEMENTED'
  | 'PARSER_LOAD_FAILED'
  | 'UNSUPPORTED_CHORD'
  | 'UNSUPPORTED_VOICE_STRUCTURE'
  | 'UNSUPPORTED_NOTE_DURATION'
  | 'UNSUPPORTED_NOTATION'
  | 'INTERNAL_ERROR';
// 23 codes in total (D-033 added UNSUPPORTED_NOTATION).

export class ImportError extends Error {
  // Declared explicitly: erasableSyntaxOnly forbids constructor parameter properties.
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}

/** The only other named error class. Always carries code TIME_SIG_INVALID. */
export class InvalidTimeSignatureError extends ImportError {
  constructor(message: string) {
    super('TIME_SIG_INVALID', message);
    this.name = 'InvalidTimeSignatureError';
  }
}
```

The only named error classes are `ImportError` and `InvalidTimeSignatureError`. Former names `MeasureDurationMismatchError` and `ScoreBuildError` are not classes: they are expressed as `ImportError` with code `MEASURE_DURATION_MISMATCH` / `SCORE_BUILD_ERROR`.

Message discipline: every `message` is a human-readable English sentence of at most 200 characters naming the specific problem and, where a user action exists, what to do (Req 14.1). Messages for chord/voice rejections name the part id/name and the first offending measure number (Req 14.6).

---

### 3. File Reader (`src/import/readFile.ts`)

Reads a browser `File` into the form required by the next stage. No file content is sent to a server (Req 1.4, 1.5).

```typescript
// src/import/readFile.ts

export type SupportedExtension = 'mxl' | 'musicxml' | 'xml';

export type FileContent =
  | { kind: 'binary'; data: ArrayBuffer; extension: 'mxl' }
  | { kind: 'text'; data: string; extension: 'musicxml' | 'xml' };

/** Maximum accepted file size in bytes (20 MB, Req 1.7) */
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

export async function readFile(file: File): Promise<FileContent>;
```

Checks, in order: (1) extension in `{mxl, musicxml, xml}` else `FILE_UNSUPPORTED_EXTENSION`; (2) `file.size === 0` else `FILE_EMPTY`; (3) `file.size > MAX_FILE_SIZE_BYTES` else `FILE_TOO_LARGE`; (4) `.mxl` -> `file.arrayBuffer()`; (5) `.musicxml`/`.xml` -> `file.text()`.

---

### 4. MXL Decompressor (`src/import/decompressMxl.ts`)

Decompresses a `.mxl` ZIP archive using the browser-native `DecompressionStream('deflate-raw')` and a small hand-written ZIP directory reader. No third-party ZIP library is used.

```typescript
// src/import/decompressMxl.ts

/**
 * Returns the root MusicXML document as a UTF-8 string.
 * Throws ImportError: MXL_INVALID_ZIP, MXL_MISSING_CONTAINER,
 * MXL_NO_ROOTFILE, MXL_ROOTFILE_NOT_FOUND.
 */
export async function decompressMxl(data: ArrayBuffer): Promise<string>;
```

**Algorithm:**
1. Locate and bounds-check the end-of-central-directory record and read the central directory (see ZIP safety). Failure -> `MXL_INVALID_ZIP`.
2. Locate `META-INF/container.xml`. Absent -> `MXL_MISSING_CONTAINER`.
3. Extract and decode it as UTF-8; parse with `DOMParser` (allowed: `src/import/` may use browser APIs). Read the first `<rootfile full-path="...">` in document order (Req 3.7).
4. No `<rootfile>` (or empty `full-path`) -> `MXL_NO_ROOTFILE`.
5. Path not in archive -> `MXL_ROOTFILE_NOT_FOUND`.
6. Decompress the entry, re-encode to UTF-8 if the XML declaration names another encoding, and return the string.

#### ZIP safety (C10; Req 3.10-3.14)

Archives are untrusted input. All of the following map to `MXL_INVALID_ZIP`, each with a distinct user-readable message; no new error codes are introduced.

- **Output limit.** Reject if the total uncompressed output exceeds **50 MB**. The limit is enforced on the bytes actually produced while decompressing (counted as the `DecompressionStream` output is read, aborting as soon as the limit is crossed), not only on header-declared sizes, which an attacker controls.
- **Supported methods.** Only compression method 0 (stored) and 8 (deflate). Any other method is rejected.
- **ZIP64.** Unsupported and explicitly out of scope. A ZIP64 archive (ZIP64 EOCD locator/records or `0xFFFFFFFF` sentinel sizes/offsets) is rejected with a message saying the archive format is not supported.
- **Bounds checks.** Every read is checked against the buffer length: the end-of-central-directory record, the entry count, the central-directory offset and size, each local-header offset, and the file-name and extra-field lengths. Any value pointing outside the buffer is rejected.
- **Encryption.** Entries with general-purpose bit 0 set (encrypted) are rejected.
- **Corrupt data.** Truncated or corrupt deflate streams (the stream throws or ends early) are rejected rather than returning partial text.

---

### 5. XML Validator (`src/import/validateXml.ts`)

Validates that a string is well-formed XML with a `<score-partwise>` root. No network access (Req 4.6).

```typescript
// src/import/validateXml.ts

/** Returns xml unchanged on success. Throws ImportError:
 *  XML_MALFORMED, XML_NOT_MUSICXML, XML_TIMEWISE_UNSUPPORTED */
export function validateXml(xml: string): string;
```

Algorithm: empty/whitespace -> `XML_MALFORMED`; `DOMParser.parseFromString(xml, 'text/xml')`; a `parsererror` element -> `XML_MALFORMED`; root `score-timewise` -> `XML_TIMEWISE_UNSUPPORTED`; root other than `score-partwise` -> `XML_NOT_MUSICXML`; otherwise return `xml` unchanged. It must finish within 2000 ms for documents up to 10 MB (Req 4.5). The module uses `DOMParser`, so its tests select the `happy-dom` environment (see Testing Strategy).

---

### 6. MusicXML Parser (`src/import/parseMusicXml.ts`) (strategy D-032; rules D-033)

**The parser strategy is decided: Option B, a custom targeted parser on the native `DOMParser` (D-032, formerly U-013).** The specification issues formerly recorded as U-019 are resolved by D-033 (see "Specification Rules (D-033)" below), so task 7.1 replaces the stub (Req 5).

**Current stub (Req 5.4).** The parameter is named `_xml` because `noUnusedParameters` is on:

```typescript
// src/import/parseMusicXml.ts
// STUB (task 4.1) - replaced by the full parser in task 7.1 (D-032, D-033).

import type { RawScore } from './types.ts';
import { ImportError } from './errors.ts';

export function parseMusicXml(_xml: string): RawScore {
  throw new ImportError(
    'PARSER_NOT_IMPLEMENTED',
    'The MusicXML parser has not been implemented yet.'
  );
}
```

This module is loaded only via the single dynamic import in `pipeline.ts` (section 1). No third-party parser library is used (D-032).

#### Rejection rules (C5; Req 6.10-6.12, 14.6-14.7)

Under D-032 the parser is the first line of defence for the one-voice-per-part scope (as amended by D-042). It must **reject**, not skip, the following, failing the whole import with a typed `ImportError` whose message (<= 200 characters) names the part id/name and the first offending measure number:

- any `<chord/>` on a note -> `UNSUPPORTED_CHORD`;
- more than four distinct `<voice>` values among a part's notes and rests, any `<backup>` or `<forward>` in a part with one voice, and a shared staff that cannot be separated exactly (overlapping events in one voice, a cursor move before the measure start or without a valid duration, unwritten time that is not made of ordinary note values) -> `UNSUPPORTED_VOICE_STRUCTURE` (D-042, D-044); gaps, a voice missing from a measure and unequal voice lengths are not errors: the unwritten time becomes implied rests where the rest of the staff rests and unresolved time elsewhere (D-044); each measure is as long as the furthest cursor position (`TimedMeasure.extent`), so a trailing `<forward>` counts;
- a hidden note (`print-object="no"`) in a part with two or more voices -> `UNSUPPORTED_NOTATION` (D-042, D-044); a hidden rest there is unwritten time, classified in the same way (D-044);
- any `<note>` without a `<duration>` element (rests included) -> `UNSUPPORTED_NOTE_DURATION` (D-030). A `<note>` carrying `<grace/>` is no longer rejected: it is left out and counted (D-046).

This is a deliberate carve-out from the rule that unrecognised child elements are skipped (Req 6.8): `<chord/>`, `<backup>`, `<forward>`, `<grace/>` and a missing `<duration>` change timing or voice structure, so skipping them would silently corrupt the score. `<backup>` and `<forward>` move the measure cursor; each note, rest, `<key>` and `<time>` records the cursor tick where it is written (D-042). A `<voice>` element that is absent is normalised to the string `"1"`.

**Duration-less notes (D-030, Accepted; grace-note part amended by D-046).** A note or rest without `<duration>` is never silently omitted, never given an invented duration and never mis-timed; the whole import fails with no partial `Score`. A grace note is left out and counted, and a cue note is read as a rest (D-046). The message (<= 200 characters) names the part id/name and the first offending measure number. Future grace-note support is out of scope for the current implementation. Task 7.1's gates are satisfied: D-032 and D-033.

#### Accepted Design: Option B, Custom Targeted Parser (D-032)

Option B was accepted on 2026-11-13 (D-032, formerly U-013). Option A (a third-party library) was considered and not adopted; its rationale is recorded in D-032. No parser library is added.

| Concern | Accepted design |
|---|---|
| Approach | A custom parser inside `parseMusicXml.ts`, built on the browser's native `DOMParser` |
| Traversal | Targeted, direct-child iteration of known parent elements, filtered by `localName`. Broad descendant searches (`getElementsByTagName`, `getElementsByTagNameNS`, `querySelector`, `querySelectorAll`) are not used to locate musical content |
| Dependency | None |
| Bundle impact | None on the initial bundle; the code lives only in the lazy chunk, which task 8 verifies in `dist/assets` |
| Isolation | No React. Browser APIs are permitted in `src/import/` only. Reachable only through the single dynamic `import('./parseMusicXml.ts')` in `pipeline.ts` (D-013, D-029) |
| Control | Unrecognised, non-timing child elements are skipped child by child (Req 6.8); `<chord/>` (in the cases D-048 rejects), extra voices, `<backup>`, `<forward>` and a missing `<duration>` are rejected under the C5 and D-030 rules above; `<grace/>` is left out and counted (D-046) |
| Elements handled | `<score-partwise>`, `<part-list>`, `<score-part>` (`<part-name>`, `<part-abbreviation>`), `<part>`, `<measure>` (including `implicit`), `<attributes>` (`<divisions>`, `<key>`, `<time>`), `<note>` (`<pitch>`, `<rest>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<voice>`, `<lyric>`, `<chord>`, `<grace>`), and `<backup>` / `<forward>` (move the cursor; rejected in one-voice parts, D-042) |
| Known costs | More code and tests to maintain; a second parse of the document (stages 3 and 4 each parse the string); edge-case risk against real-world exports |
| Acceptance | Automated tests (Req 17.13) plus real-browser smoke testing: the two bundled samples and at least one real-world export imported in an actual browser engine, not only in happy-dom |

#### Specification Rules (D-033)

The nine gaps formerly recorded as U-019 are resolved by D-033, which is authoritative where it differs from this document. In summary: `RawKey` and `RawTime` carry `eventIndex` (events of the part that start before their cursor position in the measure; D-042); positions come from the MusicXML cursor, so a `<key>` at tick 0 (including one written after a `<backup>`) applies from the start of its measure and a `<key>` at a later tick from the next measure; a `<time>` or `<divisions>` positioned after tick 0 is rejected, and a `<divisions>` at tick 0 after a `<backup>` is accepted only when it repeats the value already in force; measure numbers are strings (`"#n"` when the attribute is missing); only keys with an integer `<fifths>` in −7..+7 are accepted; unpitched notes and more than one staff per part are rejected; lyric `<text>` segments are joined with the elision text (or `‿`), `syllabic` comes from the last `<syllabic>`, and text-less lyrics are not recorded; validation reports the first offending element in document order, with parts in `<part-list>` order; `title` is the work title, else the movement title, else `null`. New rejections use `UNSUPPORTED_NOTATION`.

---

### 7. Raw MusicXML Types (`src/import/types.ts`)

`RawScore` mirrors the parsed MusicXML before musical interpretation. All fields are plain JSON-serialisable values with no `undefined` (Req 6.9).

```typescript
// src/import/types.ts

export interface RawLyric {
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  text: string;
  verse: number; // 1-based
}

export interface RawPitch {
  step: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  alter: number;  // semitone offset: -2.0 to +2.0
  octave: number; // 0-9
}

export interface RawNote {
  kind: 'note';
  pitch: RawPitch;
  /** <duration> integer (divisions-relative). AUTHORITATIVE timing (Req 7.14, 8.13). */
  duration: number;
  /** <type> text or null if absent. Written-notation label only. */
  durationType: string | null;
  /** Count of <dot/> elements. Written-notation only; ignored when durationType is null. */
  dotCount: number;
  tieStart: boolean;
  tieStop: boolean;
  /** True when the note carries <chord/>. The parser rejects chords; kept for defence in depth (Req 6.10, 8.12). */
  isChord: boolean;
  /** <voice> text, normalised to "1" when <voice> is absent. */
  voice: string;
  lyrics: RawLyric[];
}

export interface RawRest {
  kind: 'rest';
  /** <duration> integer. AUTHORITATIVE timing. */
  duration: number;
  durationType: string | null;
  dotCount: number;
  /** <voice> text, normalised to "1" when absent. */
  voice: string;
}

export type RawEvent = RawNote | RawRest;

export interface RawKey {
  fifths: number;        // integer -7..+7 (D-033)
  mode: string;          // 'major' | 'minor' | other raw value | 'unknown' when absent
  measureNumber: string;
  /** Number of this part's notes and rests that start before this <key>'s cursor position (D-033, D-042). */
  eventIndex: number;
}

export interface RawTime {
  /** null when <beats> is absent or not numeric; validated by parseTimeSignature. */
  beats: number | null;
  /** null when <beat-type> is absent or not numeric. */
  beatType: number | null;
  measureNumber: string;
  /** Number of this part's notes and rests that start before this <time>'s cursor position (D-033, D-042). */
  eventIndex: number;
}

export interface RawMeasure {
  /** Original MusicXML number attribute, verbatim; "#n" (1-based position) when missing (D-033). */
  number: string;
  /** True for <measure implicit="yes"> (Req 6.11). */
  implicit: boolean;
  divisions: number | null; // null if not declared in this measure
  keys: RawKey[];
  times: RawTime[];
  events: RawEvent[];
}

export interface RawPart {
  id: string;
  name: string;
  abbreviation: string;
  /** null for an ordinary part; provenance when separated from a shared staff (D-042) */
  voiceSplit: { sourceId: string; sourceIndex: number; voice: string; order: 1 | 2 } | null;
  measures: RawMeasure[];
}

export interface RawScore {
  title: string | null;
  parts: RawPart[];
}
```

Because the parser rejects notes without `<duration>` (D-030, `UNSUPPORTED_NOTE_DURATION`) and leaves out grace notes (D-046), `RawNote.duration` and `RawRest.duration` are always present in a `RawScore` it produces; `buildScore` still validates this as defence in depth.

`RawScore.title` is added so `buildScore` has a defined source for `Score.title` (previously the algorithm referred to a field that did not exist in the type).

---

### 8. Sample Score Loading (`src/import/samples/`, `pipeline.ts`)

Samples are bundled at build time, so no network request and no file picker is required (Req 2.1-2.3, 2.8-2.9). The registry is split in two so the sample XML stays out of the initial bundle (C12):

```typescript
// src/import/samples/catalogue.ts  - tiny, static, safe to import at startup
export interface SampleCatalogueEntry {
  name: string;
  displayName: string;
}
export const SAMPLE_CATALOGUE: readonly SampleCatalogueEntry[] = [
  { name: 'alleluia', displayName: 'Alleluia (sample)' },
  { name: 'evening-song', displayName: 'Evening Song (sample)' },
];
```

```typescript
// src/import/samples/index.ts  - holds the XML; loaded ONLY via dynamic import()
import alleluiaMusicXml from './alleluia.musicxml?raw';
import eveningMusicXml from './evening-song.musicxml?raw';

export const SAMPLE_SCORES: Readonly<Record<string, string>> = {
  'alleluia': alleluiaMusicXml,
  'evening-song': eveningMusicXml,
};
```

`loadSampleScore(name)`:
1. Look the name up in `SAMPLE_CATALOGUE`; unknown -> `{ ok: false, error: SAMPLE_NOT_FOUND }` without touching any loaded score.
2. Dynamically import `./samples/index.ts` and fetch the XML string.
3. Run stages 3-5 (validate, parse, build) exactly as for a user file; stages 1-2 are not needed.
4. Return `PipelineResult<Score>`.

**Sample content constraints (C12; Req 19.6).** Each sample is simple SATB: four separate parts, one voice per part, no chords, no `<backup>`/`<forward>`, no implicit/pickup measures, at least 8 measures, at least one key and one time signature, lyrics present, and `<type>` present on notes.

**Provenance.** `src/import/samples/SOURCES.md` records for each sample: title, composer/author, arranger/encoder, source URL if any, the licence or public-domain basis for the specific encoding, and the retrieval date. A summary is recorded in `decisions.md`. Only public-domain, permissively licensed, or hand-encoded original encodings may be bundled.

---

## Data Models

### Domain Types (`src/music/types.ts`)

These types are the stable contract for downstream features. They contain no React or DOM imports (Req 7.2).

```typescript
// src/music/types.ts

/**
 * SatbVoice is a string-literal union plus a same-named const object, NOT a TypeScript enum,
 * because tsconfig.app.json sets erasableSyntaxOnly: true. SatbVoice.Soprano still works.
 */
export const SatbVoice = {
  Soprano: 'Soprano',
  Alto: 'Alto',
  Tenor: 'Tenor',
  Bass: 'Bass',
} as const;
export type SatbVoice = (typeof SatbVoice)[keyof typeof SatbVoice];

export interface Pitch {
  step: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  /** Semitone offset: -2.0 (double-flat) to +2.0 (double-sharp) */
  alter: number;
  /** Scientific octave number (0-9; middle C = C4) */
  octave: number;
}

export interface KeySignature {
  /** Sharps (positive) or flats (negative); -7 to +7 */
  fifths: number;
  mode: 'major' | 'minor' | 'unknown';
}

export interface TimeSignature {
  /** Numerator: positive integer 1-32 */
  beats: number;
  /** Denominator: one of 1, 2, 4, 8, 16, 32 */
  beatType: number;
}

export interface LyricSyllable {
  /** Syllable text (hyphen appended by Lyric_Extractor for begin/middle) */
  text: string;
  syllabic: 'begin' | 'middle' | 'end' | 'single';
  /** 1-based verse number */
  verse: number;
}

export type DurationType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd';

/**
 * durationTicks is the MusicXML <duration> integer (> 0) and is the AUTHORITATIVE
 * actual timing of the event, including rests and tuplets (Req 7.14, 8.13).
 * durationType and dotCount are written-notation attributes only; they are never
 * used to recompute timing, sums or beat placement.
 */
export interface NoteEvent {
  kind: 'note';
  pitch: Pitch;
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
  tieStart: boolean;
  tieStop: boolean;
  /** Empty array when no lyric is attached (never null/undefined) */
  lyrics: LyricSyllable[];
}

export interface RestEvent {
  kind: 'rest';
  durationTicks: number;
  durationType: DurationType;
  dotCount: 0 | 1 | 2;
}

/**
 * One beat position within a measure. An event is stored ONCE, in the cell where it starts.
 *
 * `events` is empty ONLY in two cases:
 *   1. continuation cells (isContinuation true): the cell is covered by an event that
 *      started in an earlier cell (originBeatIndex); the event is never duplicated here.
 *   2. unoccupied trailing cells of an implicit (short) measure.
 * Otherwise `events` has length >= 1.
 */
export interface BeatCell {
  /** Zero-based beat index within the measure */
  beatIndex: number;
  events: (NoteEvent | RestEvent)[];
  isContinuation: boolean;
  /** Index of the cell where the covering event started; null unless isContinuation */
  originBeatIndex: number | null;
  /** True when a NoteEvent in this cell has tieStop: true (display deferred to U-005) */
  isTieContinuation: boolean;
  /** True when this cell contains only rest events (display deferred to U-006) */
  isRest: boolean;
}

export interface Measure {
  /** Measure number as declared in MusicXML, verbatim (D-033) */
  number: string;
  /** True for <measure implicit="yes"> (pickup / short final bar) */
  isImplicit: boolean;
  /**
   * Divisions per quarter note in force for THIS part at the start of this measure.
   * Carried forward per part; never shared between parts. There is no score-wide value.
   */
  divisionsPerQuarter: number;
  activeKey: KeySignature;
  timeSignature: TimeSignature;
  beatCells: BeatCell[];
}

export interface MeasureWarning {
  kind: 'duration_mismatch';
  actualTicks: number;
  expectedTicks: number;
}

export interface Part {
  id: string;
  name: string;
  /** null when voice could not be identified; always null for a split part (D-042) */
  voice: SatbVoice | null;
  /** null for an ordinary part; provenance when separated from a shared staff (D-042) */
  split: { sourceId: string; sourceIndex: number; voice: string; order: 1 | 2 } | null;
  measures: Measure[];
}

/**
 * Top-level domain model. There is NO score-wide `divisions` field (Req 7.12):
 * divisions may differ between parts and change mid-part, so it lives on Measure.
 */
export interface Score {
  title: string | null;
  parts: Part[];
}
```

---

### Score Builder (`src/music/buildScore.ts`)

Stage 5 of the pipeline (D-017, Req 8).

```typescript
// src/music/buildScore.ts
export function buildScore(raw: RawScore): Score;
```

**Algorithm:**

1. **Guard.** If `raw` is `null`/`undefined` or lacks `raw.parts`, throw `ImportError('SCORE_BUILD_ERROR', ...)` naming the missing field. No partial `Score` is returned.
2. **Voice identification.** Call `identifyParts` once with all parts (names and abbreviations); each part is identified only by its own name or abbreviation, with no positional fallback (Req 8.2, 12.4; D-043 item 1).
3. **Per part**, carry independent state: `activeDivisions` (initially unset), `activeKey` (default `{ fifths: 0, mode: 'major' }`), `activeTime` (default `{ beats: 4, beatType: 4 }`). Nothing is shared between parts (C1).
4. **Defence in depth (C5; Req 8.12).** Before interpreting a part's events: any `RawNote.isChord === true` -> `ImportError('UNSUPPORTED_CHORD', ...)`; more than one distinct `voice` string among the part's notes and rests -> `ImportError('UNSUPPORTED_VOICE_STRUCTURE', ...)`; any `RawNote`/`RawRest` whose `duration` is not a positive integer -> `ImportError('UNSUPPORTED_NOTE_DURATION', ...)` (D-030). Messages name the part id/name and the first offending measure number.
5. **Per measure:**
   a. If `measure.divisions !== null`, update this part's `activeDivisions` immediately.
   b. If `activeDivisions` is still unset and the measure contains events, throw `ImportError('SCORE_BUILD_ERROR', ...)` naming part and measure. Divisions are never guessed (C1).
   c. Key and time changes: apply the first `<key>`/`<time>` in the measure's attributes at the start of that measure; a key element that appears after notes in the measure takes effect from the next measure boundary (Req 8.3). Time values go through `parseTimeSignature` (absent vs partial rules below).
   d. Snapshot `activeKey`, `activeTime` and `activeDivisions` for the `Measure`.
   e. **Duration handling (C2, C3; Req 8.11, 9.10-9.12).** For each raw event: use `duration` as `durationTicks` unchanged. Resolve the written `durationType`/`dotCount`:
      - raw `dotCount > 2` -> `ImportError('DURATION_INVALID_DOT_COUNT', ...)`;
      - raw type is a recognised `DurationType` -> use it as written together with the raw `dotCount`;
      - raw type is `null` -> call `inferDurationType(durationTicks, divisionsPerQuarter)` (the raw `dotCount` is ignored); a `null` result -> `ImportError('DURATION_UNKNOWN_TYPE', ...)` naming part id and measure number. This applies to notes **and rests**: rests are never defaulted to `'whole'`;
      - raw type is a non-null but unrecognised string -> `ImportError('DURATION_UNKNOWN_TYPE', ...)`.
      Inference never changes `durationTicks`. Known limitation: a typeless rest without `measure="yes"` whose length is not a single supported duration (for example 5/4) is rejected. A `<rest measure="yes"/>` of exactly its measure's length is accepted (D-069).
   f. Build the beat grid with `buildBeatGrid(events, activeTime, divisionsPerQuarter, { isImplicit })`.
   g. **Measure-duration check (C4; Req 8.9).** Let `E = beats x divisionsPerQuarter x 4 / beatType` and `S` the sum of event `durationTicks`. Compare by integer cross-multiplication (`S x beatType` against `beats x divisionsPerQuarter x 4`), never floating point. Non-implicit measure: `S` must equal `E`. Implicit measure: `0 < S <= E` is accepted with no error and no warning; `S > E` or `S = 0` is an error. `buildBeatGrid` only reports; if it returns a `duration_mismatch` warning, or `S = 0` for an implicit measure, `buildScore` throws `ImportError('MEASURE_DURATION_MISMATCH', ...)` naming part id and measure number. A short final bar that is not marked implicit is rejected (documented limitation).
6. **Collect.** Return `{ title: raw.title, parts }`. There is no score-wide divisions value.

---

### SATB Part Identifier (`src/music/satb/identifyParts.ts`)

```typescript
// src/music/satb/identifyParts.ts
export interface PartNameInput {
  partName: string;
  partAbbreviation: string;
}

/**
 * name > abbreviation priority (D-009, Req 12.7).
 * Positional fallback only when exactly 4 parts are ALL unmatched (Req 12.4).
 */
export function identifyParts(parts: PartNameInput[]): (SatbVoice | null)[];
```

Matching table (case-insensitive): `soprano|s|sop` -> Soprano; `alto|a|alt` -> Alto; `tenor|t|ten` -> Tenor; `bass|b|bas` -> Bass.

Algorithm: try `partName`; if unmatched try `partAbbreviation`; else `null`. There is no positional fallback (D-043 item 1): four unmatched parts all stay `null`. Mixed results are returned as is (Req 12.6). Parts separated from a shared staff (D-042) are never identified.

---

### Duration Interpreter (`src/music/rhythm/duration.ts`)

```typescript
// src/music/rhythm/duration.ts
import type { DurationType } from '../types.ts';

export interface BeatFraction {
  numerator: number;
  denominator: number;
}

/**
 * Table lookup: written type + dotCount -> reduced fraction of a quarter-note beat.
 * This describes WRITTEN notation. It is NOT a source of timing: actual timing is
 * always durationTicks (C2). Throws ImportError DURATION_UNKNOWN_TYPE /
 * DURATION_INVALID_DOT_COUNT.
 */
export function interpretDuration(type: DurationType, dotCount: 0 | 1 | 2): BeatFraction;

/**
 * Infers the written type and dot count from the authoritative tick length.
 * Exact integer rational arithmetic, no floating point (Req 9.10-9.12):
 *   reduce durationTicks / divisionsPerQuarter by gcd and compare against the
 *   18 reduced fractions (6 types x dots 0..2). These 18 fractions are all distinct,
 *   so a match is unambiguous.
 * Returns null for non-integer or non-positive input, or when there is no exact match.
 * Never alters durationTicks.
 */
export function inferDurationType(
  durationTicks: number,
  divisionsPerQuarter: number
): { durationType: DurationType; dotCount: 0 | 1 | 2 } | null;
```

Base fraction table (Req 9.2): whole 4/1, half 2/1, quarter 1/1, eighth 1/2, 16th 1/4, 32nd 1/8. Dot multipliers: 0 -> unchanged; 1 -> x3/2; 2 -> x7/4. Results are reduced with `gcd` from `src/utils/mathUtils.ts`.

---

### Time Signature Parser and Classifier (`src/music/rhythm/timeSignature.ts`)

```typescript
// src/music/rhythm/timeSignature.ts

/**
 * Absent vs partial:
 *  - BOTH beats and beatType absent (null/undefined)  -> default 4/4, no error (Req 11.4).
 *  - exactly one absent, or either present but invalid -> InvalidTimeSignatureError
 *    (code TIME_SIG_INVALID) naming the offending field.
 * beats must be an integer in 1..32; beatType must be one of {1,2,4,8,16,32}.
 */
export function parseTimeSignature(beats: unknown, beatType: unknown): TimeSignature;
export function defaultTimeSignature(): TimeSignature; // { beats: 4, beatType: 4 }

export type TimeClassification = 'simple' | 'compound';

/**
 * A time signature is exactly one of simple or compound (C7). Evaluates independent predicates:
 *   isSimple   = beatType < 8 || beats % 3 !== 0
 *   isCompound = beatType >= 8 && beats % 3 === 0
 * then delegates to resolveClassification.
 */
export function classifyTimeSignature(ts: TimeSignature): TimeClassification;

/**
 * Exported pure helper (so the "both true" branch is directly testable).
 * Throws InvalidTimeSignatureError when both are true, and when neither is true.
 */
export function resolveClassification(isSimple: boolean, isCompound: boolean): TimeClassification;
```

With these predicates the two are mutually exclusive for every valid input; `resolveClassification` exists so the defensive branches can be tested directly with synthetic inputs (Req 10.1, 17.9).

---

### Beat Grid Builder (`src/music/rhythm/beatGrid.ts`)

Distributes the events of one measure into beat-indexed cells (Req 10). It is pure and **reports** problems; it does not throw for duration mismatches.

```typescript
// src/music/rhythm/beatGrid.ts
export interface BeatGridResult {
  cells: BeatCell[];
  warning: MeasureWarning | null;
}

export function buildBeatGrid(
  events: (NoteEvent | RestEvent)[],
  timeSig: TimeSignature,
  divisionsPerQuarter: number,
  options?: { isImplicit: boolean }
): BeatGridResult;
```

**Definitions:**
- Classification comes from `classifyTimeSignature` (C7). Beat count: simple -> `beats`; compound -> `beats / 3`.
- Measure length `E = beats x divisionsPerQuarter x 4 / beatType` ticks. Beat length `ticksPerBeat = E / beatCount`, which can be **fractional** (for example 6/8 with `divisionsPerQuarter` 1 gives 1.5). All boundary logic therefore uses integer cross-multiplication and never floating point (Req 10.10).
- An event's start tick is the cumulative `durationTicks` of the preceding events. Timing comes only from `durationTicks` (C2).

**Algorithm:**
1. Throw `InvalidTimeSignatureError` if `beats < 1` or `beatType` is not a power of two in 1..64 (Req 10.8); `classifyTimeSignature` may also throw it (C7).
2. Create `beatCount` empty cells (`events: []`, `isContinuation: false`, `originBeatIndex: null`, `isTieContinuation: false`, `isRest: false`).
3. Walk events in order tracking the start tick. The origin cell index is the largest `i` with `i x E <= startTick x beatCount` (integer comparison). Push the event into that cell **once**.
4. For every later cell the event covers fully or partially (event end tick compared by cross-multiplication), set `isContinuation: true` and `originBeatIndex` = the origin cell; do **not** duplicate the event. Cells are never created beyond `beatCount`; an event running past the measure end produces a warning.
5. Set `isTieContinuation` on cells containing a note with `tieStop`, and `isRest` on cells whose events are all rests.
6. Duration totals are summed from events in originating cells only.
7. Warning rules (C4): return a `duration_mismatch` `MeasureWarning` (actual and expected ticks) when `S != E` for a non-implicit measure, or `S > E` for an implicit one (`options.isImplicit`). No event is truncated or padded.
8. An implicit measure still has `beatCount` cells. Cells after the last occupied beat stay unoccupied (`events: []`, `isContinuation: false`, `isRest: false`, `isTieContinuation: false`) (Req 10.9).
9. Return `{ cells, warning }`. `buildScore` converts any warning into a thrown `MEASURE_DURATION_MISMATCH`.

---

### Lyric Extractor (`src/music/lyrics.ts`)

```typescript
// src/music/lyrics.ts
export function extractLyrics(note: NoteEvent): LyricSyllable[];
```

Pure function (Req 13): `begin`/`middle` -> append `-` to `text`; `end`/`single` -> verbatim; returns exactly `note.lyrics.length` entries in input order (verse ordering is established by `buildScore`, Req 8.7). Multi-verse display (U-011) and melisma display (U-010) are not implemented.

---

## Error Handling

The pipeline is fail-fast with a discriminated-union result. No stage throws an unhandled exception to the pipeline's caller.

```
Stage throws ImportError
        |
Pipeline coordinator catches
        |
Returns { ok: false; error: ImportError }
        |
Caller checks .ok before accessing .value
```

**Stage-specific error codes:**

| Stage | Module | Codes |
|---|---|---|
| Stage 1 - File reading | `readFile.ts` | `FILE_UNSUPPORTED_EXTENSION`, `FILE_EMPTY`, `FILE_TOO_LARGE` |
| Stage 2 - Decompression | `decompressMxl.ts` | `MXL_INVALID_ZIP` (including size limit, unsupported method/ZIP64, encryption, bounds, corrupt deflate), `MXL_MISSING_CONTAINER`, `MXL_NO_ROOTFILE`, `MXL_ROOTFILE_NOT_FOUND` |
| Stage 3 - Validation | `validateXml.ts` | `XML_MALFORMED`, `XML_NOT_MUSICXML`, `XML_TIMEWISE_UNSUPPORTED` |
| Stage 4 - Parsing | `parseMusicXml.ts` | `PARSER_NOT_IMPLEMENTED` (until task 7.1 is implemented), `PARSER_LOAD_FAILED` (raised by `pipeline.ts`), `UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE`, `UNSUPPORTED_NOTE_DURATION` |
| Stage 5 - Building | `buildScore.ts` | `SCORE_BUILD_ERROR`, `MEASURE_DURATION_MISMATCH`, `DURATION_UNKNOWN_TYPE`, `DURATION_INVALID_DOT_COUNT`, `UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE`, `UNSUPPORTED_NOTE_DURATION` (defence in depth) |
| Rhythm | `duration.ts` | `DURATION_UNKNOWN_TYPE`, `DURATION_INVALID_DOT_COUNT` |
| Rhythm | `timeSignature.ts`, `beatGrid.ts` | `TIME_SIG_INVALID` (via `InvalidTimeSignatureError`) |
| Sample loading | `pipeline.ts` | `SAMPLE_NOT_FOUND` |
| Any | `pipeline.ts` | `INTERNAL_ERROR` (unexpected non-`ImportError` throw) |

Unrecognised XML elements that carry no information needed by the domain model (editorial markings, articulations, fingerings) are silently skipped (Req 14.5). Chords (in the cases D-048 rejects), extra voices, `<backup>`, `<forward>` and notes without `<duration>` are not in that category; they are rejected (Req 14.6, D-030). Grace notes are left out and counted (D-046). The `ImportErrorCode` set has 23 codes, listed in section 2.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system - essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

> **Note:** All property-based tests depend on the PBT library decision (Req 18.7); Vitest is installed (D-031, Task 1.1). There are nine properties.

### Property 1: RawScore serialisation round-trip

*For any* valid `RawScore` object produced by the parser, `JSON.parse(JSON.stringify(rawScore))` SHALL produce a structurally equivalent object: same set of keys at every nesting level, every leaf value equal under strict equality, no `undefined` fields, no class instances, no circular references.

**Validates: Requirements 6.9, 18.1**

---

### Property 2: Measure duration invariant

*For any* measure with its own `divisionsPerQuarter` and `TimeSignature` whose events' `durationTicks` sum to `E = beats x divisionsPerQuarter x 4 / beatType` (non-implicit), or to a sum `S` with `0 < S <= E` (implicit), `buildScore` SHALL produce a `Measure` whose total `durationTicks`, summed **only from events in originating cells** (continuation cells hold no events), equals the input sum `S`. `divisionsPerQuarter` is a per-measure, per-part value; there is no score-wide divisions.

**Validates: Requirements 8.9, 8.13, 10.9, 18.2**

---

### Property 3: Duration interpreter positivity invariant

*For any* recognised `DurationType` value and `dotCount` in `{0, 1, 2}`, `interpretDuration` SHALL return a fraction whose `numerator` and `denominator` are both integers greater than zero.

**Validates: Requirements 9.8, 18.3**

---

### Property 4: Part identifier name-abbreviation equivalence

*For any* of the 12 canonical SATB tokens (Soprano, S, Sop, Alto, A, Alt, Tenor, T, Ten, Bass, B, Bas) and any case permutation of that token, `identifyParts` SHALL return the same `SatbVoice` whether the token is supplied as `partName` or, with a non-matching `partName`, as `partAbbreviation`.

**Validates: Requirements 12.1, 12.2, 18.4**

---

### Property 5: Lyric extractor count invariant

*For any* `NoteEvent` with a `lyrics` array of length N (N >= 0), `extractLyrics` SHALL return exactly N `LyricSyllable` objects in the same order as the input.

**Validates: Requirements 13.5, 18.5**

---

### Property 6: Beat grid cell count invariant

*For any* measure whose total `durationTicks` equals the expected measure length, `buildBeatGrid` SHALL return exactly `beatCount` `BeatCell` entries, where `beatCount` is `timeSig.beats` for simple time and `timeSig.beats / 3` for compound time, using integer cross-multiplication for all boundary decisions.

**Validates: Requirements 10.1, 10.10, 18.6**

---

### Property 7: Duration halving invariant

*For any* adjacent pair in the ordered sequence `["whole", "half", "quarter", "eighth", "16th", "32nd"]`, `interpretDuration` with `dotCount = 0` applied to the longer type SHALL return a fraction whose value is exactly twice the fraction returned for the shorter type.

**Validates: Requirements 9.9, 18.3**

---

### Property 8: Duration inference round trip

*For any* `DurationType`, any `dotCount` in `{0, 1, 2}`, and any `divisionsPerQuarter` in a generated range for which `interpretDuration(type, dots) x divisionsPerQuarter` is an integer number of ticks, `inferDurationType(ticks, divisionsPerQuarter)` SHALL return exactly that `{ durationType, dotCount }` pair. *For any* tick count that matches none of the 18 fractions at the given `divisionsPerQuarter`, `inferDurationType` SHALL return `null`.

**Validates: Requirements 9.10, 9.11, 9.12, 18.8**

---

### Property 9: Measure acceptance rule

*For any* generated measure with time signature, `divisionsPerQuarter` and event tick sum `S`, with expected length `E = beats x divisionsPerQuarter x 4 / beatType`: a non-implicit measure SHALL be accepted if and only if `S == E`; an implicit measure SHALL be accepted if and only if `0 < S <= E`. Any other case SHALL yield `ImportError` code `MEASURE_DURATION_MISMATCH`.

**Validates: Requirements 8.9, 10.7, 10.9, 18.9**

---

## Testing Strategy

> The test runner is decided (D-031, Accepted): Vitest 5.1.0. Installed in Task 1.1 on 2026-11-12 (installation record on D-031). Test files can now be written.

### Test Runner and Environment (C8; Req 16.3, 16.5-16.6)

- **Vitest version (D-031, Accepted).** The runner is Vitest `5.1.0`, pinned exactly (no `^` or `~`). Evidence from npm registry metadata for vitest@5.1.0, checked 2026-11-12: `peerDependencies.vite` is `^6.4.0 || ^7.0.0 || ^8.0.0` (installed Vite is 8.3.7); `engines.node` is `^22.12.0 || ^24.0.0 || >=26.0.0` (installed Node is v24.21.0); optional peer `@types/node` is `^22.0.0 || >=24.0.0` (the project has `^24.19.2`); `happy-dom` is an optional peer. `happy-dom` is pinned exactly at `21.0.4` (`engines.node >=20.0.0`). Earlier statements of Vitest `^3.0.0` or "Vitest 4.x" are superseded. Task 1.1 installed both with `pnpm add -D --save-exact vitest@5.1.0 happy-dom@21.0.4` on 2026-11-12, after re-checking the registry metadata and the installed Node and Vite versions (installation record on D-031).
- **Default environment is `node`.** Tests of modules that use browser APIs (`DOMParser` etc.) select `happy-dom` per file using a header comment: `// @vitest-environment happy-dom`. This applies to `validateXml`, `decompressMxl` and pipeline-through-stages tests. Only `src/import/` modules may use browser-native APIs; `src/music/` tests run in plain `node`.
- **happy-dom** is a devDependency installed with an exact pin (`--save-exact`, version `21.0.4`) and justified in `decisions.md` (Req 16.5).
- Tests import Vitest APIs explicitly (`import { describe, it, expect } from 'vitest'`) because `tsconfig.app.json` has `types: ["vite/client"]` and no globals (Req 16.6).
- `package.json` gains `"test": "vitest --run"` and `"test:watch": "vitest"`.

### PBT Library

Before writing property tests (Req 18.7) a PBT library must be chosen and recorded in `decisions.md`. fast-check is the likely candidate (native TypeScript, Vitest integration) but is not confirmed here. Tests report a reproducible failure seed.

### Unit Test Files

**`src/import/__tests__/readFile.test.ts`** (Req 17.6): unsupported extension, empty file, file over 20 MB, `.mxl` read as `ArrayBuffer`, `.musicxml`/`.xml` read as string.

**`src/import/__tests__/decompressMxl.test.ts`** (Req 17.1, 17.7; `happy-dom`): valid archive; `MXL_MISSING_CONTAINER`; `MXL_NO_ROOTFILE`; `MXL_ROOTFILE_NOT_FOUND`; `MXL_INVALID_ZIP`; plus ZIP-safety cases: oversized output measured on produced bytes, unsupported method, ZIP64, encrypted entry, out-of-bounds offsets/lengths, truncated deflate. Inputs are in-memory `ArrayBuffer`s.

**`src/import/__tests__/validateXml.test.ts`** (Req 17.2; `happy-dom`): valid `score-partwise` passthrough; non-MusicXML root; malformed; `score-timewise`; empty string.

**`src/import/__tests__/parseMusicXml.test.ts`** (Req 17.8): stub throws `PARSER_NOT_IMPLEMENTED`; once task 7.1 is implemented (D-033), chord / multiple voices / `<backup>` / `<forward>` rejections with the correct codes and messages naming part and measure, plus `UNSUPPORTED_NOTE_DURATION` for a `<note>` carrying `<grace/>` and for a `<note>` (and a rest) without `<duration>`, with the message naming part and first offending measure.

**Real-browser smoke test (D-032):** in addition to the automated tests above, the parser is not accepted until the two bundled samples and at least one real-world export have been imported in an actual browser engine, because happy-dom may differ in namespace, `DOCTYPE` and `parsererror` handling.

**`src/import/__tests__/pipeline.test.ts`** (Req 17.10; `happy-dom`): `{ ok: false }` result for each stage failure; `SAMPLE_NOT_FOUND` leaves state unchanged; `PARSER_LOAD_FAILED` path; `value` field on success.

**`src/music/__tests__/identifyParts.test.ts`** (Req 17.3): 12 name variants, abbreviation fallback, name-wins conflict, 4 unmatched parts stay `null` (no positional fallback, D-043), other counts all `null`, mixed no-fallback.

**`src/music/__tests__/duration.test.ts`** (Req 17.4, 17.11): 6 types x 3 dot counts = 18 fraction cases; unknown type; invalid dot count; `inferDurationType` exact matches, `null` for non-integer/non-positive/no-match, and divisions other than 1.

**`src/music/__tests__/lyrics.test.ts`** (Req 17.5): empty lyrics, the four `syllabic` values, two verses.

**`src/music/__tests__/timeSignature.test.ts`** (Req 17.9): valid values, both-absent default, one-absent error, out-of-range values, `classifyTimeSignature` for 4/4, 3/4, 6/8, 9/8, 12/8, and `resolveClassification(true, true)` and `(false, false)` throwing `InvalidTimeSignatureError`.

**`src/music/__tests__/beatGrid.test.ts`** (Req 17.12): simple and compound counts; fractional `ticksPerBeat` (6/8 with divisions 1); event stored once with continuation cells; implicit measure trailing cells; `duration_mismatch` warnings; invalid time signature throws.

**`src/music/__tests__/buildScore.test.ts`** (Req 17.13): per-part divisions carried forward and not shared; missing divisions -> `SCORE_BUILD_ERROR`; inference for typeless notes and rests; `DURATION_UNKNOWN_TYPE` and `DURATION_INVALID_DOT_COUNT`; chord and multi-voice defence; `UNSUPPORTED_NOTE_DURATION` defence for a `RawNote`/`RawRest` whose `duration` is zero, negative, fractional or missing; implicit and non-implicit acceptance; `MEASURE_DURATION_MISMATCH`.

### Property-Based Test Files

Each file carries the tag comment `// Feature: score-model-import, Property N: <property text>` and runs at least 100 iterations.

- `src/import/__tests__/rawScore.pbt.test.ts` - Property 1.
- `src/music/__tests__/buildScore.pbt.test.ts` - Property 2.
- `src/music/__tests__/duration.pbt.test.ts` - Properties 3 and 7.
- `src/music/__tests__/identifyParts.pbt.test.ts` - Property 4 (12 tokens).
- `src/music/__tests__/lyrics.pbt.test.ts` - Property 5.
- `src/music/__tests__/beatGrid.pbt.test.ts` - Property 6.
- `src/music/__tests__/durationInference.pbt.test.ts` - Property 8.
- `src/music/__tests__/measureAcceptance.pbt.test.ts` - Property 9.

---

## Open Issues

| Decision / Item | Impact on Design |
|---|---|
| D-032 (parsing strategy, formerly U-013) | Accepted: Option B, a custom targeted parser on the native `DOMParser`, no third-party dependency. `parseMusicXml.ts` remains a stub until task 7.1 is authorised; the C5 and D-030 rejection rules apply |
| D-033 (parser and `RawScore` rules, formerly U-019) | Accepted. Amends the `RawScore` and `Measure` types (string measure numbers, `eventIndex`), adds `UNSUPPORTED_NOTATION`, and fixes parser and builder behaviour |
| D-031 (Vitest 5.1.0, happy-dom 21.0.4) | Decided and installed in Task 1.1 (2026-11-12); compatibility was re-verified from registry metadata before installing. Test files can now be written (Tasks 9.x, 10.x), subject to their other prerequisites |
| PBT library (Req 18.7) | No property tests until the library is chosen and recorded |
| D-003 (strict mode) | `"strict": true` was added to `tsconfig.app.json` by Task 1.1 (2026-11-12); `tsc -b` passes; D-003 is Accepted |
| Typeless rests that are not a single supported duration | A rest with no `<type>`, and no `measure="yes"`, whose length is not one supported duration (for example 5/4) is rejected with `DURATION_UNKNOWN_TYPE`. A `<rest measure="yes"/>` of exactly its measure's length is accepted (D-069) |
| Short final bar not marked `implicit` | Rejected with `MEASURE_DURATION_MISMATCH` (documented limitation) |
| ZIP64 archives | Unsupported and out of scope; rejected as `MXL_INVALID_ZIP` |
| Shared S/A or T/B parts (former U-009) | Separated into two parts by `src/import/splitVoices.ts` when they can be rebuilt exactly, otherwise rejected (D-042); SATB roles for them open (U-020) |
| Sample licensing | Each bundled sample must be documented in `samples/SOURCES.md` and summarised in `decisions.md` before it ships |
