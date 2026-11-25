# Requirements Document

## Introduction

The `score-model-import` feature builds the client-side pipeline that takes a `.mxl`, `.musicxml`, or `.xml` file (or a bundled sample score) and produces a typed, framework-independent internal score model. The pipeline covers all five stages defined in D-017: file reading, decompression, XML validation, structural parsing, and musical interpretation. The resulting model captures parts, measures, notes, rests, pitches, durations, ties, lyrics, time signatures, key signatures, and SATB voice assignments. Tonic sol-fa conversion, chromatic syllables, minor-key handling, and shared-part splitting are explicitly out of scope and must not be implemented. Grace notes, and any note or rest lacking a MusicXML `<duration>` element, are also out of scope for the first implementation (decision D-030): they are rejected on import with the code `UNSUPPORTED_NOTE_DURATION`, and future support for them is out of scope for the current implementation.

---

## Glossary

- **Import_Pipeline**: The five-stage processing chain defined in D-017 — file reading → decompression → XML validation → structural parsing → musical interpretation. Lives in `src/import/`.
- **Score_Model**: The typed, framework-independent internal representation of a parsed score. Defined in `src/music/types.ts` and produced by `src/music/buildScore.ts`.
- **RawScore**: The intermediate representation output by `src/import/parseMusicXml.ts` — a direct structural mapping of MusicXML elements before musical interpretation.
- **Score_Builder**: The module `src/music/buildScore.ts` that transforms a `RawScore` into a `Score_Model`.
- **File_Reader**: The module `src/import/readFile.ts` that reads a browser `File` object into an `ArrayBuffer` or string.
- **Decompressor**: The module `src/import/decompressMxl.ts` that decompresses a `.mxl` ZIP archive and locates the root MusicXML document via `META-INF/container.xml`.
- **Xml_Validator**: The module `src/import/validateXml.ts` that checks whether a document is a valid MusicXML file before full parsing.
- **Xml_Parser**: The module `src/import/parseMusicXml.ts` that parses a validated MusicXML string into a `RawScore`.
- **Part_Identifier**: The module `src/music/satb/identifyParts.ts` that maps MusicXML `<part>` elements to `SatbVoice` values (Soprano, Alto, Tenor, Bass).
- **Beat_Grid_Builder**: The module `src/music/rhythm/beatGrid.ts` that distributes notes and rests across a per-measure beat grid.
- **Duration_Interpreter**: The module `src/music/rhythm/duration.ts` that maps MusicXML `<type>` and `<dot>` elements to beat fractions.
- **Lyric_Extractor**: The module `src/music/lyrics.ts` that extracts and aligns `<lyric>` elements with their corresponding beat cells.
- **SatbVoice**: A string-literal union `'Soprano' | 'Alto' | 'Tenor' | 'Bass'` paired with a same-named `as const` object so that `SatbVoice.Soprano` is usable. It is not a TypeScript `enum` because `tsconfig.app.json` sets `erasableSyntaxOnly: true`.
- **divisionsPerQuarter**: The `Measure` field holding the MusicXML divisions value in force for a given part at a given measure, carried forward per part and never shared between parts.
- **durationTicks**: The MusicXML `<duration>` integer (greater than 0) of a note or rest; the authoritative timing of that event.
- **Implicit_Measure**: A measure marked `<measure implicit="yes">` (for example a pickup bar), recorded as `RawMeasure.implicit` and `Measure.isImplicit`.
- **Inference_Function**: The function `inferDurationType(durationTicks, divisionsPerQuarter)` in `src/music/rhythm/duration.ts`.
- **Time_Signature_Classifier**: The function `classifyTimeSignature` and helper `resolveClassification` in `src/music/rhythm/timeSignature.ts`.
- **InvalidTimeSignatureError**: An `ImportError` subclass with code `TIME_SIG_INVALID`.
- **Sample_Catalogue**: The static module `src/import/samples/catalogue.ts` exposing sample names and display names; the sample XML content lives in `src/import/samples/index.ts`.
- **ImportError**: A typed error class from `src/import/errors.ts` with a user-readable `message` and a machine-readable `code`.
- **Measure**: One bar of music within a part, containing an ordered sequence of beat cells.
- **BeatCell**: One beat position within a measure, holding one or more notes/rests and an optional lyric.
- **Tie**: A MusicXML `<tie>` connecting two notes of the same pitch; the continuation note is not re-articulated.
- **ActiveKey**: The key signature in force at a given point in the score, derived from the most recent MusicXML `<key>` element.
- **Divisions**: The MusicXML `<divisions>` value from measure attributes, used to interpret `<duration>` integers.
- **MXL**: A ZIP-compressed MusicXML file with the `.mxl` extension.
- **Sample_Score**: A bundled MusicXML file shipped with the application and loaded without a file-picker interaction.
- **Vitest**: The test runner chosen by decision D-031 (formerly U-016, Accepted): version `5.1.0`, pinned exactly, installed in Task 1.1 on 2026-11-12 (installation record on D-031). Its peer range for Vite is `^6.4.0 || ^7.0.0 || ^8.0.0`, which includes the installed Vite 8.3.7.
- **UNSUPPORTED_NOTE_DURATION**: The `ImportError` code (decision D-030) signalling any note or rest lacking a positive-integer MusicXML `<duration>`. A grace note no longer raises it (D-046).
- **D-032**: The Accepted decision (2026-11-13; formerly U-013) that `parseMusicXml.ts` is a custom targeted TypeScript parser using the native `DOMParser` with direct-child iteration, and that no third-party parser library is added.
- **D-033**: The Accepted decision (2026-11-13; formerly U-019) that fixes the parser and `RawScore` rules for attribute ordering, string measure numbers, traditional key signatures only, unpitched notes, multiple staves, lyric text joining, error precedence and the title source, and adds the error code `UNSUPPORTED_NOTATION`. Where this document conflicts with D-033, D-033 takes precedence.

---

## Requirements

### Requirement 1: File Acceptance

**User Story:** As a choir member, I want to import score files from my device using a file picker or drag-and-drop, so that I can load any MusicXML score I already own.

#### Acceptance Criteria

1. WHEN a user selects a file with the extension `.mxl`, `.musicxml`, or `.xml` using the file picker, THE Import_Pipeline SHALL accept the file and begin processing.
2. WHEN a user selects or drops a file whose extension is not `.mxl`, `.musicxml`, or `.xml`, THE Import_Pipeline SHALL reject the file without beginning processing, and return an ImportError containing a user-readable message that identifies the unsupported extension.
3. WHEN a user selects or drops a file that is empty (zero bytes), THE Import_Pipeline SHALL reject the file without beginning processing, and return an ImportError containing a user-readable message indicating the file is empty.
4. WHEN a user selects or drops an `.mxl` file, THE File_Reader SHALL read the file content into an `ArrayBuffer` without sending any file content to a remote server.
5. WHEN a user selects or drops a `.musicxml` or `.xml` file, THE File_Reader SHALL read the file content into a UTF-8 decoded string without sending any file content to a remote server.
6. WHEN a user drops a file with the extension `.mxl`, `.musicxml`, or `.xml` onto the designated drop zone, THE Import_Pipeline SHALL accept the file and begin processing.
7. WHEN a user selects or drops a file whose size exceeds 20 MB, THE Import_Pipeline SHALL reject the file without beginning processing, and return an ImportError containing a user-readable message indicating the file is too large.

---

### Requirement 2: Sample Score Loading

**User Story:** As a choir member, I want to load a bundled sample score without uploading a file, so that I can explore the application before importing my own scores.

#### Acceptance Criteria

1. WHEN a user requests a Sample_Score by name, THE Import_Pipeline SHALL load the sample from the application bundle without making any network request and process it through the same five pipeline stages (file reading, decompression if `.mxl`, XML validation, structural parsing, musical interpretation) as a user-uploaded file.
2. WHEN a Sample_Score is requested, THE Import_Pipeline SHALL NOT require a file-picker interaction, and the sample data SHALL be resolvable while the application is fully offline (no network connection available).
3. THE Import_Pipeline SHALL include at least two Sample_Score entries, where each sample is a MusicXML score containing all four SATB voices (Soprano, Alto, Tenor, Bass), a minimum of eight measures, at least one key signature, and at least one time signature.
4. WHEN a Sample_Score is requested by name and no sample with that name exists in the bundle, THEN THE Import_Pipeline SHALL reject the request and emit an ImportError with a user-readable message identifying the unrecognised name, without altering any currently loaded Score_Model.
5. WHEN a Sample_Score is loaded and the source MusicXML provides distinct named SATB parts (D-043: there is no positional identification), THE Score_Builder SHALL produce a Score_Model with exactly four parts labelled Soprano, Alto, Tenor, and Bass.
6. IF a Sample_Score's source MusicXML does not provide distinct named SATB parts, THEN THE Score_Builder SHALL reject the sample and emit an ImportError with a user-readable message indicating the parts could not be identified, without altering any currently loaded Score_Model.
7. THE Application SHALL present the available Sample_Score entries to the user as a named list before any score is loaded, such that each entry is selectable without requiring a file-picker interaction.
8. THE bundled Sample_Score files SHALL each be a simple SATB arrangement with four separate parts, one voice per part, no `<chord/>` notes, no `<backup>` or `<forward>` elements, no implicit or pickup measures, at least eight measures, at least one key signature, at least one time signature, lyrics present, and a `<type>` element on every note; THE file `src/import/samples/SOURCES.md` SHALL record for each sample the title, composer or author, arranger or encoder, source URL if any, the licence or public-domain basis for that specific encoding, and the retrieval date, and `.kiro/steering/decisions.md` SHALL summarise that provenance; only public-domain, permissively licensed, or hand-encoded original encodings SHALL be bundled.
9. THE Sample_Catalogue SHALL be a static module exposing sample names and display names for the UI list, and WHEN a Sample_Score is requested, THE Import_Pipeline SHALL load the sample XML content only through a dynamic `import()` of `src/import/samples/index.ts` inside `loadSampleScore`, so that sample XML is absent from the initial bundle.

---

### Requirement 3: MXL Decompression

**User Story:** As a choir member, I want to import compressed `.mxl` files, so that I can use scores exported directly from notation software such as Sibelius, Finale, or MuseScore.

#### Acceptance Criteria

1. WHEN the Import_Pipeline receives an `.mxl` file, THE Decompressor SHALL decompress the ZIP archive and locate the root MusicXML file path by reading `META-INF/container.xml` within the archive.
2. WHEN `META-INF/container.xml` is present and contains a `<rootfile>` element whose `full-path` attribute is a non-empty string, THE Decompressor SHALL extract the file at the path specified by that `full-path` attribute.
3. WHEN `META-INF/container.xml` is absent from the archive, THE Decompressor SHALL return an ImportError with code `MXL_MISSING_CONTAINER` and a user-readable message.
4. WHEN `META-INF/container.xml` is present but contains no `<rootfile>` element, THE Decompressor SHALL return an ImportError with code `MXL_NO_ROOTFILE` and a user-readable message.
5. WHEN the path referenced by the `<rootfile>` element does not exist within the archive, THE Decompressor SHALL return an ImportError with code `MXL_ROOTFILE_NOT_FOUND` and a user-readable message.
6. WHEN the input data is not a valid ZIP archive, THE Decompressor SHALL return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message indicating the file is corrupt or not a valid `.mxl` file.
7. WHEN `META-INF/container.xml` contains more than one `<rootfile>` element, THE Decompressor SHALL use the first `<rootfile>` element in document order and ignore subsequent entries.
8. WHEN decompression succeeds, THE Decompressor SHALL return the root MusicXML document as a UTF-8 string, re-encoding from the source character encoding declared in the XML declaration if it differs from UTF-8, and pass it to the Xml_Validator stage.
9. WHEN a `.musicxml` or `.xml` file is provided, THE Import_Pipeline SHALL skip the decompression stage entirely and pass the string content directly to the Xml_Validator.
10. IF the total uncompressed output of an `.mxl` archive exceeds 50 MB, measured on the bytes actually produced while decompressing and not only on sizes declared in ZIP headers, THEN THE Decompressor SHALL abort decompression and return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message stating the archive expands beyond the size limit.
11. IF a ZIP entry uses a compression method other than 0 (stored) or 8 (deflate), THEN THE Decompressor SHALL return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message naming unsupported compression.
12. IF the archive contains ZIP64 structures (0xFFFFFFFF sentinel sizes or offsets, or ZIP64 end-of-central-directory records), THEN THE Decompressor SHALL return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message stating that ZIP64 is not supported; ZIP64 is out of scope.
13. IF the end-of-central-directory signature, entry count, central-directory offset or size, any local-header offset, or any name or extra-field length lies outside the bounds of the input buffer, THEN THE Decompressor SHALL return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message.
14. IF an archive entry is encrypted (general-purpose flag bit 0 set) or its deflate data is corrupt or truncated, THEN THE Decompressor SHALL return an ImportError with code `MXL_INVALID_ZIP` and a user-readable message distinct from the messages of criteria 10 to 13.

---

### Requirement 4: XML Validation

**User Story:** As a user, I want to receive a clear error when I import a file that is not a valid MusicXML document, so that I am not left wondering why the score failed to load.

#### Acceptance Criteria

1. WHEN the Xml_Validator receives a string that is not well-formed XML, THE Xml_Validator SHALL return an ImportError with code `XML_MALFORMED` and a user-readable message indicating the document could not be parsed as XML.
2. WHEN the Xml_Validator receives a well-formed XML document that does not have a `<score-partwise>` or `<score-timewise>` root element, THE Xml_Validator SHALL return an ImportError with code `XML_NOT_MUSICXML` and a user-readable message indicating the file is not a MusicXML document.
3. WHEN the Xml_Validator receives a well-formed XML document with a `<score-partwise>` root element, THE Xml_Validator SHALL return the document string unchanged to the caller without modification.
4. WHEN the Xml_Validator receives a well-formed XML document with a `<score-timewise>` root element, THE Xml_Validator SHALL return an ImportError with code `XML_TIMEWISE_UNSUPPORTED` and a user-readable message indicating the timewise format is not supported and the user should convert to partwise format.
5. THE Xml_Validator SHALL complete validation within 2000 milliseconds for documents up to 10 MB in size.
6. THE Xml_Validator SHALL perform all validation using only the in-memory string it receives, without making any network request, reading from the filesystem, or accessing any external resource.
7. IF the input string is empty (zero characters), THE Xml_Validator SHALL return an ImportError with code `XML_MALFORMED` and a user-readable message indicating the document is empty.

---

### Requirement 5: MusicXML Parsing Strategy Decision (D-032, formerly U-013)

**User Story:** As a developer, I want a documented decision on whether to use a third-party MusicXML parser library or write a custom targeted parser, so that implementation of `parseMusicXml.ts` can begin without ambiguity. The decision has been made and recorded as D-032 (Accepted, 2026-11-13); the related specification rules are recorded as D-033.

#### Acceptance Criteria

1. THE parsing strategy SHALL be recorded as an `Accepted` entry in `.kiro/steering/decisions.md`; this is D-032 (formerly U-013), which includes: (a) the chosen approach (a custom targeted parser), (b) the rationale, (c) the dependency addition (none), and (d) a written statement that the approach does not increase the initial bundle. THE development team SHALL NOT begin implementation of `src/import/parseMusicXml.ts` beyond the stub defined in criterion 4 until the specification rules of D-033 (formerly U-019) are recorded; they are.
2. THE Xml_Parser SHALL NOT use a third-party parser library (D-032). Adding one would require a new `Accepted` decision superseding D-032 that names the library, its pinned version and its licence and confirms the library is imported only via a dynamic `import()` call inside `src/import/parseMusicXml.ts` so that it is excluded from the initial application bundle (per D-013).
3. D-032 enumerates the MusicXML elements the parser handles — at minimum: `<part-list>`, `<score-part>`, `<part>`, `<measure>`, `<attributes>` (including `<divisions>`, `<key>`, `<time>`), `<note>` (including `<pitch>`, `<rest>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<voice>`, `<lyric>`), and `<backup>` / `<forward>` — and states that the parser output is a `RawScore` as defined in `src/import/types.ts`; the `RawScore` shape includes the D-033 amendments. THE Xml_Parser SHALL use the native `DOMParser` with targeted direct-child traversal and SHALL NOT locate musical content with broad descendant searches such as `getElementsByTagName`.
4. UNTIL task 7.1 is authorised and implemented, THE `src/import/parseMusicXml.ts` file SHALL contain only: (a) the function signature `parseMusicXml(_xml: string): RawScore` (the parameter is prefixed with an underscore because `noUnusedParameters` is enabled) exported as a named export, and (b) a function body that throws an `ImportError` (from `src/import/errors.ts`) with a message indicating the parser is not yet implemented; no parsing logic, no XML traversal, and no additional exports SHALL be present in that file.
5. BEFORE the Xml_Parser is accepted, real-browser smoke testing SHALL be performed in addition to the automated tests of Requirement 17 (D-032).

---

### Requirement 6: Structural Parsing

**User Story:** As a developer, I want a typed `RawScore` produced from a valid MusicXML document, so that the Score_Builder has a stable, well-understood structure to interpret.

#### Acceptance Criteria

1. WHEN the Xml_Parser receives a valid `<score-partwise>` document, THE Xml_Parser SHALL produce a `RawScore` in which every `<part>`, `<measure>`, `<note>`, `<pitch>`, `<duration>`, `<type>`, `<dot>`, `<tie>`, `<lyric>`, `<key>`, `<time>`, and `<divisions>` element present in the source document is represented as a typed field or array entry in the corresponding `RawScore` node, with no such element silently discarded; rejecting a document under criteria 12 and 13 is not discarding, because no partial `RawScore` is returned.
2. WHEN the Xml_Parser encounters a `<note>` element that contains a `<rest/>` child, THE Xml_Parser SHALL represent it as a rest node in the `RawScore`, preserving its `<duration>` value and its `<type>` value if present; IF the `<type>` element is absent, THE Xml_Parser SHALL record `durationType` as `null` on the rest node.
3. WHEN the Xml_Parser encounters a `<note>` element that contains one or more `<tie>` elements, THE Xml_Parser SHALL record each tie's `type` attribute value (`"start"` or `"stop"`) on the corresponding note in the `RawScore`; IF a single `<note>` contains both a `<tie type="start"/>` and a `<tie type="stop"/>`, THE Xml_Parser SHALL record both directions on that note as `tieStart: true` and `tieStop: true` simultaneously.
4. WHEN the Xml_Parser encounters a `<lyric>` element, THE Xml_Parser SHALL record the `<syllabic>`, `<text>`, and `<number>` (verse number) values on the corresponding note in the `RawScore`; IF two or more lyrics on one note resolve to the same verse number, THEN THE Xml_Parser SHALL reject the whole import with `UNSUPPORTED_NOTATION` (D-043 item 5).
5. WHEN the Xml_Parser encounters a `<key>` element within `<measure><attributes>`, THE Xml_Parser SHALL record the `<fifths>` value and the measure number at which the key takes effect; THE Xml_Parser SHALL record the `<mode>` value if present, and SHALL record `mode` as `"unknown"` if the `<mode>` element is absent.
6. WHEN the Xml_Parser encounters a `<time>` element within `<measure><attributes>`, THE Xml_Parser SHALL record the `<beats>` and `<beat-type>` values and the measure number at which the time signature takes effect, and SHALL record `beats` or `beatType` as `null` (never `undefined`) when the corresponding child element is missing or non-numeric, so that the `RawScore` stays JSON-serialisable.
7. WHEN the Xml_Parser encounters a `<divisions>` element within `<measure><attributes>`, THE Xml_Parser SHALL record the divisions value and associate it with the measure in which it appears, so that subsequent `<duration>` values in that part can be interpreted correctly.
8. WHEN the Xml_Parser encounters a child element within a supported parent element that the Xml_Parser does not recognise, THE Xml_Parser SHALL skip that unrecognised element only and continue processing the remaining children of the parent; it SHALL NOT skip the parent element, discard recognised sibling elements, or throw an unhandled error. The elements `<chord/>`, `<backup>`, and `<forward>`, and the presence of more than one distinct `<voice>` value in a part, are recognised and REJECTED under criterion 12, not skipped; `<grace/>` notes and notes lacking `<duration>` are recognised and REJECTED under criterion 13, not skipped.
9. FOR ALL valid `RawScore` objects produced by the Xml_Parser, `JSON.parse(JSON.stringify(rawScore))` SHALL produce an object that is deeply equal to the original `RawScore` — that is, every field at every nesting level has the same type and value, with no `undefined` fields, no class-instance methods, and no non-serialisable values such as `BigInt` or circular references.
10. WHEN the Xml_Parser parses a `<note>` element, THE Xml_Parser SHALL record `isChord: boolean` on the corresponding `RawNote` (true when `<chord/>` is present) and SHALL record `voice` on every `RawNote` and `RawRest` as a string normalised to `"1"` when the `<voice>` element is absent.
11. WHEN the Xml_Parser parses a `<measure>` element, THE Xml_Parser SHALL record `RawMeasure.implicit` as `true` when the attribute `implicit="yes"` is present and `false` otherwise.
12. IF a part contains a `<chord/>` note that has no pitched note before it in the same measure, is in a different voice, has a different duration, carries a lyric or is unpitched (D-048), THEN THE Xml_Parser SHALL reject the whole import with an ImportError of code `UNSUPPORTED_CHORD`; any other chord tone SHALL be kept on the note event of its voice; IF a part contains more than four distinct `<voice>` values among its notes and rests (D-044), or a part with one voice contains any `<backup>` or `<forward>` element, or a part with two to four voices cannot be separated exactly under D-042 and D-044 (an overlap in a voice, unwritten time that cannot be made of ordinary note values, or a `<backup>` / `<forward>` that moves before the start of the measure or has no positive whole-number duration), THEN THE Xml_Parser SHALL reject the whole import with an ImportError of code `UNSUPPORTED_VOICE_STRUCTURE`; IF a part with two or more voices contains a note marked `print-object="no"`, THEN THE Xml_Parser SHALL reject the whole import with an ImportError of code `UNSUPPORTED_NOTATION`; a part with two to four voices on one staff that passes these checks SHALL be returned as one single-voice part per voice, completed to the furthest cursor position of the measure (a trailing `<forward>` included), in which time a voice does not write (a gap, a hidden rest, or a measure without events for that voice) is an implied rest where every other voice of the staff that writes anything there writes a visible rest and none sounds a note, and is otherwise unresolved time, a separate event kind that SHALL NOT be treated as a rest, SHALL NOT be played, and SHALL be shown as unresolved with the part's playback reported as incomplete (D-042, D-044); each message SHALL be at most 200 characters and SHALL name the part id or name and the first offending measure number, and no partial `RawScore` SHALL be returned.
13. IF a part contains a `<note>` (pitched or rest) that lacks a `<duration>` element, THEN THE Xml_Parser SHALL reject the whole import with an ImportError of code `UNSUPPORTED_NOTE_DURATION` whose message is at most 200 characters and names the part id or name and the first offending measure number, and SHALL NOT skip, omit, or assign an invented duration to that note, and no partial `RawScore` SHALL be returned. A `<note>` that carries a `<grace/>` child is not rejected: it is left out, counted in `Score.skippedNotes` and announced in the notice (D-046).

---

### Requirement 7: Score Model — Domain Types

**User Story:** As a developer, I want a typed, framework-independent internal score model defined in `src/music/types.ts`, so that all downstream modules (sol-fa conversion, rhythm, audio, display) have a stable contract to depend on.

#### Acceptance Criteria

1. THE Score_Model SHALL be defined in `src/music/types.ts` and SHALL include at minimum the types: `Score`, `Part`, `Measure`, `BeatCell`, `NoteEvent`, `RestEvent`, `Pitch`, `KeySignature`, `TimeSignature`, `LyricSyllable`, and `SatbVoice`, where `SatbVoice` is a string-literal union `'Soprano' | 'Alto' | 'Tenor' | 'Bass'` with a same-named `as const` object and is not a TypeScript `enum`.
2. THE Score_Model types SHALL contain no imports from React, the DOM, or any browser API.
3. THE `Part` type SHALL include a `voice` field of type `SatbVoice | null`, where `null` indicates the voice could not be identified.
4. THE `Measure` type SHALL include an `activeKey` field of type `KeySignature`, recording the key signature in force at the start of that measure, and SHALL include a `timeSignature` field of type `TimeSignature`, recording the time signature in force at the start of that measure, and SHALL include a `divisionsPerQuarter` field (positive integer) recording the divisions value in force for that part at that measure, and an `isImplicit` field (boolean) that is true for an Implicit_Measure.
5. THE `NoteEvent` type SHALL include: `pitch` (`Pitch`), `durationTicks` (integer greater than 0), `durationType` (one of the MusicXML `<type>` string values: `"whole"`, `"half"`, `"quarter"`, `"eighth"`, `"16th"`, or `"32nd"`), `dotCount` (0, 1, or 2), `tieStart` (boolean), `tieStop` (boolean), `lyrics` (array of `LyricSyllable`).
6. THE `RestEvent` type SHALL include: `durationTicks` (integer greater than 0), `durationType` (one of the MusicXML `<type>` string values: `"whole"`, `"half"`, `"quarter"`, `"eighth"`, `"16th"`, or `"32nd"`), `dotCount` (0, 1, or 2).
7. THE `Pitch` type SHALL include: `step` (one of `"A"`, `"B"`, `"C"`, `"D"`, `"E"`, `"F"`, `"G"`), `alter` (semitone offset as a number, where `−2.0` to `+2.0` covers double-flat through double-sharp), `octave` (integer in the range 0–9, scientific notation).
8. THE `LyricSyllable` type SHALL include: `text` (string of length 1 or more), `syllabic` (`"begin" | "middle" | "end" | "single"`), `verse` (positive integer starting at 1).
9. THE `KeySignature` type SHALL include: `fifths` (integer in the range −7 to +7 inclusive), `mode` (`"major" | "minor" | "unknown"`).
10. THE `TimeSignature` type SHALL include: `beats` (positive integer), `beatType` (positive integer that is a power of 2: 1, 2, 4, 8, 16, or 32).
11. THE Score_Model types SHALL be exportable as plain TypeScript interfaces or type aliases, with no class instances required for construction.
12. THE `Score` type SHALL NOT include a score-wide divisions field; `Measure.divisionsPerQuarter` SHALL be the authoritative divisions value for interpreting the `durationTicks` of every event in that measure, carried forward per part and never shared between parts.
13. THE `BeatCell` type SHALL represent its contents as an ordered array `events` of `NoteEvent | RestEvent` entries, and `events` SHALL be empty only for continuation cells and for unoccupied trailing cells of an Implicit_Measure; every other cell SHALL contain at least one entry.
14. THE `durationTicks` field of every `NoteEvent` and `RestEvent` SHALL hold the MusicXML `<duration>` integer (greater than 0) and SHALL be the authoritative actual timing of that event, including rests and tuplets; `durationType` and `dotCount` SHALL be written-notation attributes only.

---

### Requirement 8: Score Building — Musical Interpretation

**User Story:** As a developer, I want `src/music/buildScore.ts` to convert a `RawScore` into a `Score_Model`, so that all downstream features can operate on a consistent, musically-interpreted structure.

#### Acceptance Criteria

1. WHEN the Score_Builder receives a `RawScore`, THE Score_Builder SHALL return a `Score_Model` containing one `Part` per `<part>` element in the source, with parts ordered in the same sequence as the source.
2. WHEN the Score_Builder processes a `Part`, THE Score_Builder SHALL assign the `voice` field by calling the Part_Identifier; IF the Part_Identifier returns no match for all candidate name strings, THEN THE Score_Builder SHALL set `voice` to `null`.
3. WHEN the Score_Builder processes a `Measure`, THE Score_Builder SHALL record the `ActiveKey` in force at the start of that measure, deriving it from the most recent `<key>` element encountered in that part up to and including the opening `<attributes>` block of that measure; IF a `<key>` element is positioned after the start of a measure and any of the part's notes or rests start at or after it, THEN THE Score_Builder SHALL reject the whole import with `UNSUPPORTED_NOTATION`, unless the `<key>` restates the key in force (same fifths and mode); a `<key>` after the last event of a measure SHALL apply from the next measure boundary (D-043 item 2).
4. WHEN no `<key>` element has been encountered before the first measure, THE Score_Builder SHALL default `activeKey` to `{ fifths: 0, mode: "major" }` (C major).
5. WHEN the Score_Builder encounters a note with `<tie type="stop"/>`, THE Score_Builder SHALL set `tieStop: true` on the corresponding `NoteEvent` and preserve the note in the beat grid at its original beat position; THE Score_Builder SHALL NOT remove, merge, or combine tied continuation notes with their predecessors.
6. WHEN the Score_Builder encounters a `<rest/>` note, THE Score_Builder SHALL create a `RestEvent` in the beat grid at the beat position determined by the accumulated `durationTicks` of preceding events in that measure; THE Score_Builder SHALL NOT omit the rest or leave its beat position empty.
7. WHEN the Score_Builder processes `<lyric>` elements on a note, THE Score_Builder SHALL attach all verse lyrics to the corresponding `NoteEvent` in the `lyrics` array, ordered by ascending verse number; IF a note carries no `<lyric>` elements, THEN THE Score_Builder SHALL set the `lyrics` array to empty (`[]`), not `null` or `undefined`.
8. WHEN the Score_Builder encounters a `<divisions>` value in a measure's `<attributes>` block, THE Score_Builder SHALL update its per-part divisions counter immediately and record the value in force as `divisionsPerQuarter` on every `Measure` of that part from that measure onward; the divisions counter is per-part and SHALL NOT affect other parts. IF a part reaches its first measure containing events with no divisions declared, THEN THE Score_Builder SHALL fail the import with an ImportError of code `SCORE_BUILD_ERROR` and a user-readable message, without guessing a divisions value.
9. WHEN the Score_Builder produces a `Score_Model` from a valid `RawScore`, THE Score_Builder SHALL ensure that the sum of `durationTicks` across all events in each measure equals `(beatsPerMeasure / beatType) × divisionsPerQuarter × 4`, where `beatsPerMeasure` and `beatType` are read from the most recent `<time>` element in that part and `divisionsPerQuarter` is the active divisions value at the start of that measure. Let S be the sum of event `durationTicks` in a measure and E the expected value above, compared by integer cross-multiplication without floating point. IF a non-implicit measure has S not equal to E, THEN THE Score_Builder SHALL throw an ImportError with code `MEASURE_DURATION_MISMATCH` identifying the part ID and measure number. WHEN a measure is an Implicit_Measure and 0 < S <= E, THE Score_Builder SHALL accept it with no error and no warning; IF an Implicit_Measure has S > E or S = 0, THEN THE Score_Builder SHALL throw an ImportError with code `MEASURE_DURATION_MISMATCH`. A short bar is accepted only when it completes an explicit pickup (`implicit="yes"`) in the same section as exactly one bar and the next measure is another pickup, states a time signature, or is absent (D-045); every other short or long bar is rejected with `MEASURE_DURATION_MISMATCH`. WHEN the Beat_Grid_Builder returns a `duration_mismatch` warning for a measure, THE Score_Builder SHALL convert it into a thrown ImportError with code `MEASURE_DURATION_MISMATCH`. A `Score_Model` in which every measure satisfies this duration-sum check is necessary but not sufficient for overall validity; a `Score_Model` is valid only when all requirements in this document are collectively satisfied.
10. IF the Score_Builder receives a `RawScore` whose top-level structure is `null`, `undefined`, or missing the `parts` array, THEN THE Score_Builder SHALL throw an ImportError with code `SCORE_BUILD_ERROR` and a message indicating which field is absent, and SHALL NOT return a partially constructed `Score_Model`.
11. WHEN the Score_Builder converts a raw note or rest, THE Score_Builder SHALL use a recognised raw `<type>` as written; WHEN the raw type is `null`, THE Score_Builder SHALL obtain `{ durationType, dotCount }` from the Inference_Function (ignoring the raw `dotCount`); IF the Inference_Function returns `null`, THEN THE Score_Builder SHALL throw an ImportError with code `DURATION_UNKNOWN_TYPE` naming the part id and measure number, for notes and for rests alike (rests are not defaulted to `whole`); IF the raw type is a non-null unrecognised string, THEN THE Score_Builder SHALL throw `DURATION_UNKNOWN_TYPE`; IF a raw `dotCount` exceeds 2, THEN THE Score_Builder SHALL throw an ImportError with code `DURATION_INVALID_DOT_COUNT`. Exception (D-069): IF the rest is written `<rest measure="yes"/>`, has no type, and the Inference_Function returns `null`, THEN THE Score_Builder SHALL accept it when its `durationTicks` equals the length its measure is required to have (a full bar, or the written length of a short pickup measure) and mark it `wholeMeasure`, and SHALL otherwise throw `MEASURE_DURATION_MISMATCH`. Known limitation: a typeless rest without `measure="yes"` whose length is not a single supported duration (for example 5/4) is still rejected.
12. IF the Score_Builder receives a part containing a `RawNote` with `isChord` true, THEN THE Score_Builder SHALL throw an ImportError with code `UNSUPPORTED_CHORD`; IF a part contains more than one distinct `voice` string among its raw notes and rests, THEN THE Score_Builder SHALL throw an ImportError with code `UNSUPPORTED_VOICE_STRUCTURE`; each message SHALL name the part id or name and the first offending measure number, and no partial `Score_Model` SHALL be returned. The parser separates a shared S/A or T/B part into two single-voice parts before this point (D-042), so every part the Score_Builder receives has one voice; these checks are defence in depth.
13. THE Score_Builder SHALL set `durationTicks` on each event to the raw MusicXML `<duration>` integer and SHALL use `durationTicks`, never `durationType` or `dotCount`, for all duration sums, beat placement, and the measure-duration check.
14. IF a RawNote or RawRest has a `duration` that is not a positive integer, THEN THE Score_Builder SHALL throw an ImportError with code `UNSUPPORTED_NOTE_DURATION` whose message names the part id or name and the measure number, and SHALL NOT return a partial `Score_Model`.

---

### Requirement 9: Duration Interpretation

**User Story:** As a developer, I want a pure function in `src/music/rhythm/duration.ts` that converts MusicXML duration elements to beat fractions, so that rhythm logic is isolated from the parsing and display layers.

#### Acceptance Criteria

1. THE Duration_Interpreter SHALL accept a `type` parameter constrained to the set `{ "whole" | "half" | "quarter" | "eighth" | "16th" | "32nd" }` and a `dotCount` parameter constrained to the integer set `{ 0, 1, 2 }`, and SHALL return a beat fraction expressed as `{ numerator: number; denominator: number }` where both fields are positive integers.
2. THE Duration_Interpreter SHALL map `type` values to base fractions using the following exact table: `whole` → `{ numerator: 4, denominator: 1 }`, `half` → `{ numerator: 2, denominator: 1 }`, `quarter` → `{ numerator: 1, denominator: 1 }`, `eighth` → `{ numerator: 1, denominator: 2 }`, `16th` → `{ numerator: 1, denominator: 4 }`, `32nd` → `{ numerator: 1, denominator: 8 }`.
3. WHEN `dotCount` is 1, THE Duration_Interpreter SHALL multiply the base fraction by 3/2, returning a result whose numerator and denominator are reduced to lowest terms using integer greatest-common-divisor reduction.
4. WHEN `dotCount` is 2, THE Duration_Interpreter SHALL multiply the base fraction by 7/4, returning a result whose numerator and denominator are reduced to lowest terms using integer greatest-common-divisor reduction.
5. WHEN `dotCount` is 0, THE Duration_Interpreter SHALL return the base fraction from criterion 2 unmodified.
6. WHEN given a `type` value not in the set `{ "whole", "half", "quarter", "eighth", "16th", "32nd" }`, THE Duration_Interpreter SHALL throw or return an `ImportError` with code `DURATION_UNKNOWN_TYPE` and an error message indicating which type string was unrecognised, without returning a beat fraction.
7. IF `dotCount` is a value outside `{ 0, 1, 2 }`, THEN THE Duration_Interpreter SHALL throw or return an `ImportError` with code `DURATION_INVALID_DOT_COUNT` and an error message indicating the received value, without returning a beat fraction.
8. FOR ALL recognised `type` values and `dotCount` values in `{ 0, 1, 2 }`, the returned beat fraction SHALL satisfy `numerator > 0` and `denominator > 0` (positivity invariant).
9. FOR ALL adjacent pairs in the ordered sequence `["whole", "half", "quarter", "eighth", "16th", "32nd"]`, applying the Duration_Interpreter with `dotCount = 0` to the longer type SHALL return a fraction whose value is exactly twice the fraction returned for the shorter type (halving invariant); the Duration_Interpreter SHALL not apply this rule to `"32nd"` as it has no shorter type in the supported set.
10. THE Inference_Function `inferDurationType(durationTicks, divisionsPerQuarter)` SHALL return `{ durationType, dotCount } | null` by reducing `durationTicks / divisionsPerQuarter` by the greatest common divisor and comparing the result with the 18 reduced fractions of the six types at dot counts 0 to 2, using exact integer rational arithmetic.
11. IF `durationTicks` or `divisionsPerQuarter` is non-integer or non-positive, or IF no one of the 18 fractions matches exactly, THEN THE Inference_Function SHALL return `null`; the 18 fractions are all distinct, so a match is unambiguous, and the Inference_Function SHALL NOT use floating-point arithmetic.
12. THE Inference_Function SHALL NOT alter, round, or return any `durationTicks` value; inference affects only `durationType` and `dotCount`.

---

### Requirement 10: Beat Grid Construction

**User Story:** As a developer, I want `src/music/rhythm/beatGrid.ts` to place every note and rest in a measure into a beat-indexed grid, so that the display layer can render beat cells without re-parsing the score.

#### Acceptance Criteria

1. WHEN the Beat_Grid_Builder receives a `Measure` and its `TimeSignature`, THE Beat_Grid_Builder SHALL return an array of `BeatCell` objects where the count of entries equals the `beats` numerator of the `TimeSignature` for simple time signatures (2/4, 3/4, 4/4), and equals `beats` divided by 3 for compound time signatures (6/8, 9/8, 12/8); a `TimeSignature` SHALL be classified as exactly one of simple or compound by the Time_Signature_Classifier, which evaluates independent predicates (simple: `beatType < 8` OR `beats % 3 != 0`; compound: `beatType >= 8` AND `beats % 3 == 0`) and passes them to `resolveClassification(isSimple, isCompound)`; IF `resolveClassification` receives both predicates true or both false, THEN it SHALL throw an `InvalidTimeSignatureError`, and THE Beat_Grid_Builder SHALL propagate that error rather than attempting to enforce both counting constraints.
2. WHEN a note or rest has a `startTick` (the cumulative `durationTicks` of the preceding events in the measure) that coincides exactly with a beat boundary (where beat boundaries are computed as `beatIndex × ticksPerBeat`, with `ticksPerBeat` derived from the measure's `divisionsPerQuarter` and the `beat-type` denominator of the `TimeSignature`), THE Beat_Grid_Builder SHALL place it in the `BeatCell` at that beat index.
3. WHEN a note or rest has a `startTick` that falls strictly between two beat boundaries, THE Beat_Grid_Builder SHALL place it in the `BeatCell` whose beat boundary is the largest beat boundary less than or equal to `startTick`, grouping it as a sub-beat event within that cell.
4. WHEN a note or rest has a `durationTicks` that causes it to extend past the boundary of the beat cell it starts in, THE Beat_Grid_Builder SHALL store the event exactly once in the `BeatCell` where it starts and SHALL mark each subsequent `BeatCell` it fully or partially covers as a continuation cell with `events` empty, `isContinuation: true`, and `originBeatIndex` equal to the index of the starting cell, without duplicating the event; a cell in which any event starts is an origin cell and is never marked as a continuation, even when an earlier event also extends into it; duration totals SHALL be computed only from events in originating cells, and THE Beat_Grid_Builder SHALL NOT create cells beyond `beatCount`.
5. WHEN a note with `tieStop: true` occupies a beat cell, THE Beat_Grid_Builder SHALL set `isTieContinuation: true` on that cell; the display symbol for tie-continuation cells is deferred to unresolved decision U-005 and SHALL NOT be rendered until U-005 is resolved.
6. WHEN a rest occupies a beat cell, THE Beat_Grid_Builder SHALL set `isRest: true` on that cell; the display symbol for rest cells is deferred to unresolved decision U-006 and SHALL NOT be rendered until U-006 is resolved.
7. THE Beat_Grid_Builder SHALL be a pure function with the signature `buildBeatGrid(events, timeSig, divisionsPerQuarter, options?: { isImplicit: boolean })` returning `{ cells, warning }`; WHEN the sum S of `durationTicks` differs from the expected duration E for a non-implicit measure, or S exceeds E for an implicit measure, or an event runs past the measure end, THE Beat_Grid_Builder SHALL return a `MeasureWarning` with a `kind` of `"duration_mismatch"`, the actual total tick count, and the expected tick count, together with all beat cells that could be constructed without truncating or padding any event; THE Beat_Grid_Builder SHALL NOT throw for a duration mismatch.
8. IF the `TimeSignature` received by the Beat_Grid_Builder has a `beats` value less than 1 or a `beat-type` value that is not a power of 2 between 1 and 64 inclusive, THEN THE Beat_Grid_Builder SHALL throw a typed `InvalidTimeSignatureError` with a message indicating the invalid field and its received value.
9. WHEN the Beat_Grid_Builder receives an Implicit_Measure (`options.isImplicit` true) with S not exceeding E, THE Beat_Grid_Builder SHALL return exactly `beatCount` cells, and each cell after the last occupied beat SHALL be unoccupied: `events` empty, `isContinuation` false, `isRest` false, and `isTieContinuation` false.
10. THE Beat_Grid_Builder SHALL compute beat boundaries and placement using integer arithmetic only, comparing positions by integer cross-multiplication, because `ticksPerBeat` can be fractional (for example 6/8 with `divisionsPerQuarter` 1); floating-point arithmetic SHALL NOT be used.

---

### Requirement 11: Time Signature Parsing

**User Story:** As a developer, I want `src/music/rhythm/timeSignature.ts` to parse MusicXML `<time>` elements into typed `TimeSignature` values, so that the beat grid and display layers have an unambiguous measure structure.

#### Acceptance Criteria

1. WHEN the Time_Signature_Parser receives a `<time>` element with valid `<beats>` and `<beat-type>` integer values, THE Time_Signature_Parser SHALL return a `TimeSignature` object with a `beats` field equal to the integer value of `<beats>` and a `beatType` field equal to the integer value of `<beat-type>`.
2. IF the `<beats>` value parsed from a `<time>` element is not a positive integer (i.e. is zero, negative, non-numeric, or absent), THEN THE Time_Signature_Parser SHALL return an `ImportError` with code `TIME_SIG_INVALID` and an error message indicating that `<beats>` is invalid, without returning a `TimeSignature` object.
3. IF the `<beat-type>` value parsed from a `<time>` element is not a positive integer (i.e. is zero, negative, non-numeric, or absent), THEN THE Time_Signature_Parser SHALL return an `ImportError` with code `TIME_SIG_INVALID` and an error message indicating that `<beat-type>` is invalid, without returning a `TimeSignature` object.
4. IF no `<time>` element at all has been encountered in the part before the first measure's notes are processed (the element is wholly absent), THEN THE Score_Builder SHALL supply a default `TimeSignature` of `{ beats: 4, beatType: 4 }` without calling the Time_Signature_Parser and SHALL NOT return an `ImportError`; a `<time>` element that is present with a missing or invalid `<beats>` or `<beat-type>` SHALL NOT use the default and SHALL be handled by criteria 2 and 3 as `TIME_SIG_INVALID`.
5. THE Time_Signature_Parser SHALL accept a `<beats>` value only in the range 1 to 32 inclusive; any value outside this range SHALL be treated as invalid and SHALL trigger criterion 2.
6. THE Time_Signature_Parser SHALL accept a `<beat-type>` value only from the set `{1, 2, 4, 8, 16, 32}` (standard MusicXML power-of-two denominators); any value outside this set SHALL be treated as invalid and SHALL trigger criterion 3.

---

### Requirement 12: SATB Part Identification

**User Story:** As a developer, I want `src/music/satb/identifyParts.ts` to assign a `SatbVoice` to each MusicXML `<part>`, so that the display and playback layers can address individual voices.

#### Acceptance Criteria

1. WHEN the Part_Identifier receives a part where `partName` matches one of the following case-insensitively — Soprano/S/Sop, Alto/A/Alt, Tenor/T/Ten, Bass/B/Bas — THE Part_Identifier SHALL return the corresponding `SatbVoice` value derived from `partName`, and SHALL NOT consult `partAbbreviation` for that part.
2. WHEN the Part_Identifier receives a part where `partName` does not match any known identifier but `partAbbreviation` matches one of the following case-insensitively — Soprano/S/Sop, Alto/A/Alt, Tenor/T/Ten, Bass/B/Bas — THE Part_Identifier SHALL return the `SatbVoice` value derived from `partAbbreviation`.
3. WHEN the Part_Identifier receives a part where neither `partName` nor `partAbbreviation` matches any known identifier, THE Part_Identifier SHALL return `null` for that part.
4. WHEN the Part_Identifier is given any list of parts, THE Part_Identifier SHALL return for each part only the `SatbVoice` matched from that part's own `partName` or `partAbbreviation`, and `null` otherwise; it SHALL NOT assign voices by position, including for a list of exactly four unmatched parts (D-043 item 1, superseding the former positional fallback). An unidentified part with an empty name SHALL be displayed as "Part n", where n is its part-list position, never with a blank label.
5. WHEN the Part_Identifier is given a list of parts that does not contain exactly four parts, and every part returns `null` from individual name/abbreviation matching, THE Part_Identifier SHALL return `null` for each part (unchanged by D-043).
6. WHEN the Part_Identifier is given a list of parts where at least one part matches by name or abbreviation and at least one does not, THE Part_Identifier SHALL return the matched `SatbVoice` for each matched part and `null` for each unmatched part, and SHALL NOT apply positional fallback to the unmatched parts.
7. THE Part_Identifier SHALL treat `partName` as having higher matching priority than `partAbbreviation`; IF `partName` and `partAbbreviation` match different `SatbVoice` values, THEN THE Part_Identifier SHALL return the `SatbVoice` derived from `partName` and SHALL ignore the conflicting `partAbbreviation`.

> **Note:** Shared-part splitting is done by the parser under D-042 (which resolved U-009). Parts separated from a shared staff are never identified as an SATB voice, and no part is identified by position (D-043). Assigning roles is open (U-020).

---

### Requirement 13: Lyric Extraction and Alignment

**User Story:** As a developer, I want `src/music/lyrics.ts` to extract and align lyric syllables from the score model, so that the display layer can render lyrics below the sol-fa syllables without re-traversing the raw MusicXML.

#### Acceptance Criteria

1. WHEN a `NoteEvent` has a non-empty `lyrics` array, THE Lyric_Extractor SHALL accept that `NoteEvent` and return a `LyricSyllable[]` containing one entry for each element in the `lyrics` array, with the `syllabic` and `verse` fields on each returned entry taken verbatim from the corresponding input `LyricSyllable`.
2. WHEN a note has `syllabic = "begin"` or `syllabic = "middle"`, THE Lyric_Extractor SHALL append a hyphen character (`-`) to the `text` field of that `LyricSyllable`, regardless of whether the source `text` value already ends with a hyphen.
3. WHEN a note has `syllabic = "end"` or `syllabic = "single"`, THE Lyric_Extractor SHALL return the `text` field set to the verbatim source text with no trailing hyphen appended.
4. WHEN a `NoteEvent` has no lyrics, THE Lyric_Extractor SHALL return an empty array for that note.
5. FOR ALL notes with `lyrics` arrays of length N (where N ≥ 1), the Lyric_Extractor SHALL return exactly N `LyricSyllable` objects; when two or more input entries share the same `verse` number, the Lyric_Extractor SHALL preserve all such entries in their original input order rather than collapsing them (count-and-order invariant).
6. THE Lyric_Extractor SHALL export a pure function with the signature `extractLyrics(note: NoteEvent): LyricSyllable[]` that has no side effects, makes no DOM or network calls, and returns the same output for the same input on every invocation.

> **Note:** Multi-verse display layout (U-011) and melisma display treatment (U-010) are unresolved and must not be implemented.

---

### Requirement 14: Import Error Handling

**User Story:** As a user, I want clear, specific error messages when a file fails to import, so that I know whether the problem is with the file format, the file content, or a limitation of the application.

#### Acceptance Criteria

1. THE Import_Pipeline SHALL represent every failure as an `ImportError` instance from `src/import/errors.ts` carrying at minimum: a `code` field (a string literal from the set defined in criterion 4) and a `message` field (a human-readable English sentence of no more than 200 characters that names the specific problem and, where a user action exists, states what the user can do to resolve it).
2. WHEN any stage of the Import_Pipeline returns an `ImportError`, THE Import_Pipeline SHALL halt processing, skip all subsequent stages, and return a discriminated-union result of the form `{ ok: false; error: ImportError }` to the caller without throwing a JavaScript exception.
3. WHEN a file passes all five pipeline stages successfully, THE Import_Pipeline SHALL return a discriminated-union result of the form `{ ok: true; value: Score_Model }` with no `ImportError` present.
4. THE Import_Pipeline SHALL define and export `ImportError` subclasses or typed codes for at minimum the following conditions: `FILE_UNSUPPORTED_EXTENSION`, `FILE_EMPTY`, `FILE_TOO_LARGE`, `MXL_INVALID_ZIP`, `MXL_MISSING_CONTAINER`, `MXL_NO_ROOTFILE`, `MXL_ROOTFILE_NOT_FOUND`, `XML_MALFORMED`, `XML_NOT_MUSICXML`, `XML_TIMEWISE_UNSUPPORTED`, `DURATION_UNKNOWN_TYPE`, `DURATION_INVALID_DOT_COUNT`, `TIME_SIG_INVALID`, `SAMPLE_NOT_FOUND`, `SCORE_BUILD_ERROR`, `MEASURE_DURATION_MISMATCH`, `PARSER_NOT_IMPLEMENTED`, `PARSER_LOAD_FAILED`, `UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE`, `UNSUPPORTED_NOTE_DURATION`, `UNSUPPORTED_NOTATION` (D-033), `INTERNAL_ERROR` (23 codes in total).
5. WHEN the Import_Pipeline encounters a MusicXML element that belongs to a feature category listed as unsupported (timewise format, secondary voices where shared-part splitting is unresolved, and any element type explicitly flagged in `src/import/errors.ts` as unsupported), THE Import_Pipeline SHALL return an `ImportError` with the most specific applicable code rather than throwing an uncaught JavaScript exception; MusicXML elements outside those categories that carry no information required by the domain model (such as editorial markings, articulations, or fingerings) SHALL be silently skipped without producing an error.
6. IF a part contains a `<chord/>` note that D-048 still rejects (no pitched note before it in the same measure, a different voice, a different duration, a lyric, or unpitched), THEN THE Import_Pipeline SHALL return an ImportError with code `UNSUPPORTED_CHORD`; IF a part contains more than four distinct `<voice>` values, a part with one voice contains any `<backup>` or `<forward>`, or a part with two to four voices cannot be separated exactly (D-042, D-044), THEN THE Import_Pipeline SHALL return an ImportError with code `UNSUPPORTED_VOICE_STRUCTURE`; each message SHALL be at most 200 characters, SHALL name the part id or name and the first offending measure number, and no partial `Score_Model` SHALL be returned. Each Score_Model part holds exactly one musical voice, with no flattening or merging of voices (chord tones stay on the note event, D-048); a MusicXML `<part>` with two to four voices on one staff becomes one Score_Model part per voice (D-042, D-044). IF a part contains any note or rest without a `<duration>` element (a grace note has none and is left out and counted instead, D-046), THEN THE Import_Pipeline SHALL return an ImportError with code `UNSUPPORTED_NOTE_DURATION` whose message is at most 200 characters and names the part id or name and the first offending measure number, and no partial `Score_Model` SHALL be returned; such notes are never silently omitted, given an invented duration, or mis-timed, and future grace-note support is out of scope for the current implementation (D-030).
7. THE named error classes SHALL be `ImportError` and `InvalidTimeSignatureError`, where `InvalidTimeSignatureError` extends `ImportError` and carries the code `TIME_SIG_INVALID`; failures with codes `MEASURE_DURATION_MISMATCH` and `SCORE_BUILD_ERROR` SHALL be instances of `ImportError` and not of separate named classes.
8. THE stage modules (File_Reader, Decompressor, Xml_Validator, Xml_Parser, Duration_Interpreter, Time_Signature_Parser, Beat_Grid_Builder, and Score_Builder) SHALL signal a failure by throwing an `ImportError` (or an `InvalidTimeSignatureError`), and ONLY the Import_Pipeline coordinator SHALL convert a thrown error into the `{ ok: false; error: ImportError }` result; wherever another requirement says a module "returns" an ImportError, it means the module signals it by throwing, and unit tests SHALL assert on the `code` of the thrown error.

---

### Requirement 15: Lazy Loading of the Parser Module

**User Story:** As a developer, I want the MusicXML parser module to be excluded from the initial application bundle, so that startup performance on mobile devices is not degraded.

#### Acceptance Criteria

1. THE Xml_Parser module (`src/import/parseMusicXml.ts`) SHALL be imported exclusively via dynamic `import()`, never via a static top-level import statement in any module that is part of the initial bundle.
2. WHEN the user has not yet triggered a file import, THE Import_Pipeline SHALL NOT have loaded `parseMusicXml.ts` into memory.
3. THE `src/import/readFile.ts`, `src/import/validateXml.ts`, and `src/import/errors.ts` modules MAY be statically imported, as they are small and format-agnostic.
4. WHEN the dynamic `import()` of `parseMusicXml.ts` fails to load (e.g. due to a network error or chunk fetch failure), THEN THE Import_Pipeline SHALL reject the import operation with an error message indicating the parser module could not be loaded, and SHALL NOT leave the application in a partially initialised state.
5. THE Xml_Parser module SHALL be emitted by the build tool as a separate chunk that is absent from the initial bundle entry point, verifiable by inspecting the production build output.
6. THE module `src/import/parseMusicXml.ts` SHALL be reachable only through the single dynamic `import('./parseMusicXml.ts')` in `src/import/pipeline.ts` (the `.ts` extension is used because `allowImportingTsExtensions` is true), and the production build output (`dist/assets`) SHALL show that neither the parser nor any third-party parser library is in the entry chunk; any third-party parser library SHALL be imported only inside `parseMusicXml.ts`.
7. THE sample content registry `src/import/samples/index.ts` SHALL be loaded only through a dynamic `import()` inside `loadSampleScore`, so that sample XML is excluded from the initial bundle.

---

### Requirement 16: Test Runner Installation (D-031, formerly U-016)

**User Story:** As a developer, I want a test runner confirmed and installed before writing any tests, so that all unit and property-based tests have a consistent execution environment.

#### Acceptance Criteria

1. THE test runner SHALL be Vitest version `5.1.0`, pinned exactly with no `^` or `~`, as decided and Accepted in D-031 (formerly U-016). The evidence is the npm registry metadata for vitest@5.1.0 checked on 2026-11-12: `peerDependencies.vite` is `^6.4.0 || ^7.0.0 || ^8.0.0` (installed Vite is 8.3.7), `engines.node` is `^22.12.0 || ^24.0.0 || >=26.0.0` (installed Node is v24.21.0), the optional peer `@types/node` is `^22.0.0 || >=24.0.0` (project has `^24.19.2`), and `happy-dom` is an optional peer (`*`). Status: Task 1.1 completed this installation on 2026-11-12 after the re-check passed (installation record on D-031). Requirement: before installing, Task 1.1 SHALL re-check that registry metadata and the installed Node and Vite versions, and SHALL install with `pnpm add -D --save-exact vitest@5.1.0 happy-dom@21.0.4`; IF the metadata no longer matches or that version cannot be installed, THEN Task 1.1 SHALL stop and report a blocker and SHALL NOT substitute another version without user approval. The installed version SHALL be recorded as an installation record on D-031 in `.kiro/steering/decisions.md`. The earlier statements "Vitest `^3.0.0`" and "Vitest 4.x, unverified" are superseded.
2. WHEN Vitest is installed, THE decisions.md entry for D-003 SHALL record whether `"strict": true` is present in `tsconfig.app.json`; IF `"strict": true` is absent from `tsconfig.app.json`, THEN it SHALL be added to `tsconfig.app.json` and D-003 status SHALL be updated from `Proposed` to `Accepted` with the date of that change recorded.
3. WHEN Vitest is installed, THE `package.json` `scripts` section SHALL include a `"test"` command that executes `vitest --run` for single-pass execution and a `"test:watch"` command that executes `vitest` for interactive development, and the Vitest default environment SHALL be `node`; test files for modules that use browser APIs (such as `DOMParser`) SHALL select `happy-dom` per file via a `// @vitest-environment happy-dom` header comment. Only `src/import/` modules may use browser-native APIs (`DOMParser`, `DecompressionStream`, `File`); `src/music/` SHALL be free of React and DOM.
4. THE test configuration SHALL co-locate test files with the modules they cover, using either `__tests__/` subdirectories or `.test.ts` sibling files under `src/import/` and `src/music/` as specified in `structure.md`, and all test files SHALL use the `.test.ts` extension.
5. WHEN a test file requires `DOMParser`, THE project SHALL install `happy-dom` as a devDependency with an exact pin (`--save-exact`) at version `21.0.4` (engines.node `>=20.0.0`), and `.kiro/steering/decisions.md` SHALL record its exact version and the justification that `DOMParser` is unavailable in the `node` environment.
6. THE test files SHALL import Vitest APIs explicitly (for example `import { describe, it, expect } from 'vitest'`), because `tsconfig.app.json` sets `types` to `["vite/client"]` and enables no test globals.

---

### Requirement 17: Import Pipeline Unit Tests

**User Story:** As a developer, I want unit tests covering each stage of the import pipeline, so that regressions in parsing, decompression, or error handling are caught automatically.

#### Acceptance Criteria

1. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Decompressor in `src/import/__tests__/decompressMxl.test.ts` covering the following cases, each with explicit assertions: (a) a valid `.mxl` archive — the test SHALL assert the Decompressor returns a UTF-8 string equal to the content of the file at the `full-path` referenced in `META-INF/container.xml`; (b) a `.mxl` archive missing `META-INF/container.xml` — the test SHALL assert an `ImportError` with `code === "MXL_MISSING_CONTAINER"` is returned; (c) a `.mxl` archive where `container.xml` contains no `<rootfile>` element — the test SHALL assert an `ImportError` with `code === "MXL_NO_ROOTFILE"` is returned; (d) a `.mxl` archive where the path referenced by `<rootfile>` does not exist in the archive — the test SHALL assert an `ImportError` with `code === "MXL_ROOTFILE_NOT_FOUND"` is returned; (e) an input that is not a valid ZIP archive — the test SHALL assert an `ImportError` with `code === "MXL_INVALID_ZIP"` is returned. Test inputs SHALL be constructed as in-memory `ArrayBuffer` values without reading from the filesystem.
2. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Xml_Validator in `src/import/__tests__/validateXml.test.ts` covering the following four cases, each with explicit assertions: (a) a well-formed XML string with `<score-partwise>` as the root element — the test SHALL assert no `ImportError` is returned and the document is passed through; (b) a well-formed XML string whose root element is not `<score-partwise>` — the test SHALL assert an `ImportError` with `code === "XML_NOT_MUSICXML"` is returned; (c) a string that is not well-formed XML — the test SHALL assert an `ImportError` with `code === "XML_MALFORMED"` is returned; (d) a well-formed XML string with `<score-timewise>` as the root element — the test SHALL assert an `ImportError` with `code === "XML_TIMEWISE_UNSUPPORTED"` is returned.
3. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Part_Identifier in `src/music/__tests__/identifyParts.test.ts` covering all cases in Requirement 12 acceptance criteria 1 through 7, with each test asserting the exact `SatbVoice` value or `null` returned for the given input. The test for criterion 1 SHALL cover all twelve name/abbreviation variants (Soprano, S, Sop, Alto, A, Alt, Tenor, T, Ten, Bass, B, Bas) for a minimum of 12 individual assertions.
4. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Duration_Interpreter in `src/music/__tests__/duration.test.ts` covering all six base `<type>` values (`whole`, `half`, `quarter`, `eighth`, `16th`, `32nd`) × three `dotCount` values (0, 1, 2) = 18 cases minimum, each asserting that the returned `{ numerator, denominator }` matches the exact rational fraction derived from Requirement 9 criteria 2–4 (e.g. `quarter` with `dotCount = 0` → `{ numerator: 1, denominator: 1 }`; `quarter` with `dotCount = 1` → `{ numerator: 3, denominator: 2 }`). THE test suite SHALL also include one case with an unrecognised `<type>` string and SHALL assert an `ImportError` with `code === "DURATION_UNKNOWN_TYPE"` is returned.
5. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Lyric_Extractor in `src/music/__tests__/lyrics.test.ts` covering: (a) a `NoteEvent` with an empty `lyrics` array — the test SHALL assert an empty array is returned; (b) a `NoteEvent` with a single verse lyric at each of the four `<syllabic>` values (`begin`, `middle`, `end`, `single`) — four separate test cases each asserting the returned `LyricSyllable` has the correct `text` value, with a trailing hyphen for `begin` and `middle` and no trailing hyphen for `end` and `single`; (c) a `NoteEvent` with lyrics for two distinct verse numbers — the test SHALL assert exactly two `LyricSyllable` objects are returned, ordered by ascending `verse` number.
6. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the File_Reader in `src/import/__tests__/readFile.test.ts` covering: the three accepted extensions with case-insensitive matching, `FILE_UNSUPPORTED_EXTENSION`, `FILE_EMPTY`, `FILE_TOO_LARGE` (using a size-mocked file without a large allocation), binary content for `.mxl` and text content for `.musicxml` and `.xml`, and that no network request is made.
7. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the pipeline in `src/import/__tests__/pipeline.test.ts` asserting that `runImportPipeline` and `loadSampleScore` never throw and always return a result object, that stage errors propagate with the correct code, that an unknown sample name yields `SAMPLE_NOT_FOUND`, that a non-ImportError exception yields `INTERNAL_ERROR`, and that `PARSER_LOAD_FAILED` and `PARSER_NOT_IMPLEMENTED` are simulated by mocking the parser module rather than relying on the real stub.
8. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Score_Builder in `src/music/__tests__/buildScore.test.ts` using hand-built `RawScore` fixtures, covering Requirement 8 including: invalid input yields `SCORE_BUILD_ERROR`, rests and tied notes preserved, default C major key, key change effective from the next measure, per-part divisions independence and mid-score divisions changes, missing divisions yields `SCORE_BUILD_ERROR`, absent `<time>` uses the 4/4 default while a present `<time>` with null children yields `TIME_SIG_INVALID`, the implicit-measure rule (0 < S <= E accepted; S > E or non-implicit mismatch yields `MEASURE_DURATION_MISMATCH`), `durationType` handling per criterion 8.11, lyric ordering, and voice assignment by name only, with no positional fallback (D-043).
9. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Time_Signature_Parser in `src/music/__tests__/timeSignature.test.ts` covering valid combinations, invalid `beats` and `beatType` values yielding `TIME_SIG_INVALID`, a present `<time>` with one null child, `defaultTimeSignature()` returning `{ beats: 4, beatType: 4 }`, and `classifyTimeSignature` for simple and compound signatures.
10. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Beat_Grid_Builder in `src/music/__tests__/beatGrid.test.ts` covering simple and compound cell counts and placement, an event spanning beats stored once with continuation cells and no double counting, an event beginning mid-beat, an event running past the measure end yielding a `duration_mismatch` warning without extra cells, `isRest` and `isTieContinuation`, implicit-measure unoccupied trailing cells, integer arithmetic with fractional `ticksPerBeat`, `InvalidTimeSignatureError`, and the single-classification guard (`resolveClassification` throws when both predicates are true).
11. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include unit tests for the Inference_Function in `src/music/__tests__/duration.test.ts` covering all 18 type and dot pairs, `null` results for non-matching, non-integer, and non-positive input, and integer-only arithmetic.
12. IF Vitest is installed per Requirement 16, THEN THE test suite SHALL include tests asserting `UNSUPPORTED_CHORD` and `UNSUPPORTED_VOICE_STRUCTURE` for a rejected chord tone (D-048), a fifth voice in one part, a `<backup>` or `<forward>` element in a one-voice part, each D-042/D-044 rejection of a shared staff (overlap, hidden note, cursor before the measure start), the D-044 implied rests and unresolved time of absent, late and early-ending voices and the measure length set by a trailing `<forward>` (pickups included), and the `isChord` and multi-voice defence-in-depth checks in the Score_Builder, each asserting the message names the part and measure. THE same tests SHALL also cover a `<grace/>` note, a note with no `<duration>`, and the Score_Builder defence for a RawNote or RawRest whose `duration` is not a positive integer, each asserting the code `UNSUPPORTED_NOTE_DURATION` and that the message names the part and measure.
13. IF Vitest is installed per Requirement 16 AND the full parser task is complete, THEN THE test suite SHALL include unit tests for the Xml_Parser in `src/import/__tests__/parseMusicXml.test.ts` covering Requirement 6, including `durationType: null` for typeless rests, simultaneous `tieStart` and `tieStop`, `mode: 'unknown'`, null time children, `implicit: true`, per-measure divisions, `isChord`, voice normalisation to `"1"`, skipping of unknown child elements, and rejection of a `<grace/>` note and of a note lacking `<duration>` with `UNSUPPORTED_NOTE_DURATION`.

---

### Requirement 18: Score Model Property-Based Tests

**User Story:** As a developer, I want property-based tests for the score model and import pipeline, so that edge cases across a wide range of valid inputs are systematically explored.

#### Acceptance Criteria

1. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the `RawScore` round-trip property (Requirement 6, criterion 9): for at least 100 independently generated valid `RawScore` objects, `JSON.parse(JSON.stringify(rawScore))` SHALL produce an object where every field present in the original is present with an identical value in the result, and no field present in the result is absent from the original (structurally equivalent is defined as: same set of keys at every nesting level, with every leaf value equal under strict equality or, for arrays, equal in length and element-wise equal).
2. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the measure-duration invariant (Requirement 8, criterion 9): for at least 100 independently generated measures where the sum of all event `durationTicks` equals `beats × (divisionsPerQuarter × (4 / beatType))` for the measure's `TimeSignature`, the Score_Builder SHALL produce a measure whose total `durationTicks`, summed over the events in originating beat cells only (continuation and unoccupied cells hold no events and contribute nothing), equals the same `beats × (divisionsPerQuarter × (4 / beatType))` value, using that measure's own `divisionsPerQuarter`.
3. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the Duration_Interpreter positivity invariant (Requirement 9, criterion 8): for each of the six recognised `<type>` values (`whole`, `half`, `quarter`, `eighth`, `16th`, `32nd`) combined with each of the three valid `dotCount` values (0, 1, 2) — 18 input combinations in total — the returned fraction numerator and denominator SHALL both be integers greater than zero.
4. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the Part_Identifier name-abbreviation equivalence (Requirement 12, criteria 1, 2, and 7): for all 12 canonical tokens defined in Requirement 12, criterion 1 (Soprano, S, Sop, Alto, A, Alt, Tenor, T, Ten, Bass, B, Bas), and for at least 50 randomly generated case permutations of each token, identification via `partName` SHALL return the same `SatbVoice` as identification via `partAbbreviation`.
5. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the Lyric_Extractor count invariant (Requirement 13, criterion 5): for at least 100 independently generated `NoteEvent` objects with a `lyrics` array of length N where N is an integer in the range 0 to 9 inclusive, the Lyric_Extractor SHALL return exactly N `LyricSyllable` objects ordered by ascending `verse` number.
6. WHEN Vitest is installed, THE test suite SHALL include a property-based test verifying the Beat_Grid_Builder beat-count invariant (Requirement 10, criterion 1): for at least 100 independently generated measures where the total `durationTicks` of all events equals `beats × (divisionsPerQuarter × (4 / beatType))` for the measure's `TimeSignature`, the Beat_Grid_Builder SHALL return exactly `beatCount` `BeatCell` entries, where `beatCount` is `beats` for simple time and `beats / 3` for compound time (Requirement 10, criterion 1); the generator SHALL cover both simple (2/4, 3/4, 4/4) and compound (6/8, 9/8, 12/8) time signatures.
7. BEFORE any property-based test file in Requirement 18 is written, THE development team SHALL install a property-based testing library as a devDependency alongside Vitest, record the chosen library name, version, and rationale as an `Accepted` entry in `.kiro/steering/decisions.md`, and configure it to report a reproducible failure seed so that any failing generated input can be replayed exactly.
8. WHEN Vitest and the property-based testing library are installed, THE test suite SHALL include Property 8, a duration-inference round trip: for every one of the six types and every dot count 0 to 2, and for every `divisionsPerQuarter` in a generated range where the resulting ticks are an integer, `inferDurationType` SHALL return that type and dot pair, and SHALL return `null` for generated tick values matching none of the 18 fractions.
9. WHEN Vitest and the property-based testing library are installed, THE test suite SHALL include Property 9, the measure acceptance rule: for generated measures, a non-implicit measure SHALL be accepted by the Score_Builder if and only if S equals E, and an Implicit_Measure SHALL be accepted if and only if 0 < S <= E.
10. WHEN Vitest and the property-based testing library are installed, THE test suite SHALL include Property 7, a duration halving invariant (Requirement 9, criterion 9): for each adjacent pair in the ordered sequence whole, half, quarter, eighth, 16th, 32nd with `dotCount` 0, the fraction for the longer type SHALL equal exactly twice the fraction for the shorter type, compared with exact integer arithmetic.

---

### Requirement 19: Acceptance Target — Sample Score Import

**User Story:** As a choir member, I want both bundled sample hymns to import successfully, so that I can verify the application works end-to-end before uploading my own score.

#### Acceptance Criteria

1. WHEN each of the two bundled Sample_Score entries is loaded by name via the same Sample_Score loading path defined in Requirement 2 and processed through the full Import_Pipeline, THE Score_Builder SHALL return a `Score_Model` with no `ImportError`.
2. WHEN each Sample_Score is imported, THE Score_Model SHALL contain exactly one `Part` with `voice = Soprano`, one with `voice = Alto`, one with `voice = Tenor`, and one with `voice = Bass`, given that each bundled Sample_Score is a full SATB hymn arrangement with distinct named parts as required by Requirement 2.
3. WHEN each Sample_Score is imported, every `Measure` in every `Part` SHALL have an `activeKey` field whose `fifths` value is an integer in the range −7 to +7 inclusive and whose `mode` value is one of `"major"`, `"minor"`, or `"unknown"`; measures before the first MusicXML `<key>` element SHALL have `activeKey` equal to `{ fifths: 0, mode: "major" }`.
4. WHEN each Sample_Score is imported, THE Score_Model SHALL contain no non-implicit `Measure` where the sum of `durationTicks` across all events differs from the expected measure duration — defined as `beats × (divisionsPerQuarter × (4 / beatType))` for that measure's `TimeSignature` and its own `divisionsPerQuarter` — by more than zero ticks; the bundled samples contain no Implicit_Measure (Requirement 2, criterion 8).
5. WHEN each Sample_Score is imported, THE Score_Model SHALL preserve at least one `NoteEvent` per sample with a non-empty `lyrics` array, given that each bundled Sample_Score is a hymn arrangement containing lyric text in its MusicXML source.
6. WHEN each Sample_Score is imported, THE Import_Pipeline SHALL complete with no `UNSUPPORTED_CHORD` or `UNSUPPORTED_VOICE_STRUCTURE` error, and THE resulting Score_Model SHALL contain no chord notes and no more than one voice per `Part`.

---

## Dependencies and Risks

### Unresolved Decisions Blocking Implementation

| Decision | Impact | Blocked Module |
|---|---|---|
| None | The parser strategy is resolved by D-032 and the former U-019 specification gaps by D-033. | — |

### Unresolved Decisions Explicitly Out of Scope

The following unresolved decisions are **not addressed** by this spec and must not be pre-resolved during implementation:

| Decision | Why out of scope |
|---|---|
| U-002 — Lowered chromatic syllable set | `chromatic.ts` is blocked. |
| U-003 — Minor key convention | `minorKey.ts` is blocked. |
| U-005 — Tied-note display | Display rendering is out of scope; ties are preserved in the model. |
| U-006 — Rest display symbol | Display rendering is out of scope; rests are preserved in the model. |
| U-020 — SATB roles for voices separated from a shared staff (U-009 resolved by D-042) | Separated voices stay unidentified. |

### Key Risks

1. **Conservative rejections (D-033).** Scores using nontraditional keys, unpitched notes, more than two staves per part (D-049), or mid-measure time or divisions changes are rejected with `UNSUPPORTED_NOTATION`. This keeps sol-fa and timing correct at the cost of refusing some real-world files.
2. **Custom parser instead of a library (D-032).** No third-party parser library is adopted. The risk shifts to edge cases in real-world exports and to the cost of a second parse (stages 3 and 4 each parse the string); it is mitigated by real-browser smoke testing and the Requirement 17 tests. Adding a library later would need a new `Accepted` decision superseding D-032.
3. **MXL archive variance.** Some notation software produces `.mxl` files that deviate from the MusicXML container specification. The Decompressor must handle the documented structure and return clear errors for deviations; it must not silently fall back to guessing.
4. **Divisions changes mid-score.** MusicXML allows the `<divisions>` value to change between measures. The Score_Builder must track this per-part; failing to do so will produce incorrect `durationTicks` and corrupt the beat grid.
5. **Score corruption through silent data loss.** Any note or rest that is silently dropped invalidates the score for practice use. The measure-duration invariant test (Requirement 18, criterion 2) is the primary automated guard against this.
6. **Documented limitations of the first implementation.** A typeless rest without `measure="yes"` whose length is not a single supported duration is rejected (Requirement 8, criterion 11; a `<rest measure="yes"/>` of exactly its measure's length is accepted, D-069); a short bar is rejected unless it completes an explicit pickup under D-045 (Requirement 8, criterion 9); ZIP64 archives are unsupported (Requirement 3, criterion 12); scores with a chord tone that D-048 still rejects, more than four voices per part, `<backup>` or `<forward>` in a one-voice part, overlapping events in one voice, or hidden notes on a shared staff are rejected (Requirement 14, criterion 6); time a voice of a shared staff does not write is a rest only where the whole staff rests; elsewhere it is unresolved: marked "?", not played, and the part's playback is reported as incomplete, because the file does not say whether the voice rests or sings another voice's notes (D-044); voices separated from a shared staff have no SATB role (D-042, U-020); hidden notes and rests (`print-object="no"`) in one-voice parts are imported as ordinary notes and rests; scores with notes lacking `<duration>` are rejected with `UNSUPPORTED_NOTE_DURATION` (D-030, Requirement 14, criterion 6); grace notes are left out and counted, and cue notes are read as rests (D-046).
7. **Test runner installation guard (resolved).** Resolved. Vitest 5.1.0 and happy-dom 21.0.4 were installed in Task 1.1 on 2026-11-12 after the registry re-check passed (installation record on D-031; Requirement 16, criterion 1).

---

## Definition of Done

This feature is complete when:

1. U-013 is resolved and recorded in `decisions.md` as D-032 (Accepted), and the former U-019 specification issues are resolved as D-033.
2. Vitest is installed exactly at `5.1.0` per D-031 (with `happy-dom` at exactly `21.0.4`), and `tsconfig.app.json` strict-mode status is confirmed.
3. All modules listed in the Module Structure section exist, compile under `tsc --strict`, and have no `any` types.
4. All unit tests in Requirement 17 pass, and notes lacking `<duration>` are rejected with `UNSUPPORTED_NOTE_DURATION` (grace notes are left out and counted, D-046).
5. All property-based tests in Requirement 18 pass.
6. Both bundled Sample_Scores satisfy all five criteria in Requirement 19.
7. No `ImportError` is thrown for either sample score during end-to-end pipeline execution.
8. No new dependency (including `happy-dom` at an exact pin and the property-based testing library) has been added without a corresponding `Accepted` entry in `decisions.md`.
9. `src/import/samples/SOURCES.md` documents the provenance and licence of both samples, and `decisions.md` summarises it.
10. The production build output shows `parseMusicXml` and the sample content registry as separate chunks absent from the entry chunk, and `tsconfig.app.json` contains `"strict": true`.
11. The documented limitations, including the rejection of notes without `<duration>`, are listed under Dependencies and Risks.
12. The Xml_Parser has passed real-browser smoke testing in addition to the automated tests, as required by D-032.
