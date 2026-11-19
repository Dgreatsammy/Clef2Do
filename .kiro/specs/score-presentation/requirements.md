# Requirements Document — score-presentation

## Introduction

This feature turns the import pipeline (`score-model-import`) into a working Solfa Studio screen. A user imports a MusicXML or MXL file, or chooses a bundled sample, sees clear loading and error feedback, and then sees the imported SATB score as movable-do tonic sol-fa laid out bar by bar and beat by beat with lyrics.

Musical display conventions that are decided are applied: the seven diatonic syllables Do, Re, Mi, Fa, **Sol**, La, Ti (D-005, D-035), and octave marks written after the syllable (`d'` up, `d,` down; D-058, which superseded the octave-neutral display of D-019). Conventions that are not decided are never invented. They live in one configurable presentation layer and fall back to a neutral, plain-language display. These are chromatic syllables (U-002), minor keys (U-003), tie display (U-005), rest symbol (U-006), sub-beat separator (U-008), melisma (U-010), multiple verses (U-011) and key-change notation (U-012).

---

## Glossary

- **Import_Screen**: the part of the app that offers the file picker, drop zone and sample list and reports progress and errors.
- **Score_View**: the rendered score built from the real `Score` model.
- **Presentation_Layer**: `src/presentation/`, pure TypeScript that turns a `Score` plus the sol-fa engine output into display data, using `SolfaConventions`.
- **SolfaConventions**: the single configuration object that records every display convention, whether it is decided (with its decision ID) or unresolved, and the neutral fallback used while it is unresolved.

---

## Requirements

### Requirement 1: Import from a file

1. THE Import_Screen SHALL offer a file picker limited to `.mxl`, `.musicxml` and `.xml` files, operable by keyboard and screen reader.
2. THE Import_Screen SHALL offer a drop zone that accepts a single dropped file and passes it to `runImportPipeline`. Dropping several files SHALL import the first and say that only one file is imported at a time.
3. WHILE an import is running, THE Import_Screen SHALL show a loading status in a polite live region and SHALL prevent starting a second import from the same controls.
4. WHEN the pipeline returns `{ ok: false }`, THE Import_Screen SHALL show the error message from the `ImportError` together with a short plain-language next step that depends on the error code family (file type or size; damaged or unreadable file; unsupported notation; internal error). It SHALL never show a stack trace.
5. WHEN an import fails, THE previously loaded score, if any, SHALL remain displayed unchanged (Req 2.4 of score-model-import).
6. IF a second import finishes after a newer one has started, THEN its result SHALL be ignored.

### Requirement 2: Import a sample

1. THE Import_Screen SHALL list every entry of `SAMPLE_CATALOGUE` by display name, before any score is loaded, each selectable without a file picker.
2. Selecting a sample SHALL call `loadSampleScore(name)` and follow the same loading, error and success behaviour as Requirement 1.

### Requirement 3: Score summary

1. WHEN a score is loaded, THE Score_View SHALL show the title (or "Untitled score"), the number of measures, the time signature of the first measure, and each part with its voice name (Soprano, Alto, Tenor, Bass) or its part name when the voice is unknown.
2. THE Score_View SHALL show the key of the first measure as the tonic letter and mode, and for major keys the movable-do reference, for example "G major · Do = G".
3. WHEN the key mode was assumed (D-034 `modeAssumed`), THE Score_View SHALL show the key as its signature with "mode not specified" (never as major or minor) and SHALL keep a note, under "Read more", that the score does not state major or minor and that Do is placed on the major-key note for the signature (D-060, D-061).
4. WHEN a measure's key is minor, THE Score_View SHALL show a visible notice that minor-key sol-fa is not available yet (U-003) and SHALL show letter names for the notes of those measures.
5. WHEN the key changes during the score, THE Score_View SHALL list the measures where it changes, in plain language, without a sol-fa key-change symbol (U-012).

### Requirement 4: Score grid

1. THE Score_View SHALL render every measure of every part from the `Score` model, in order, grouped so that for each measure the four parts are shown together, aligned beat by beat. Measures SHALL wrap onto new lines on narrow screens rather than making the page scroll horizontally.
2. Each measure SHALL show its measure number (the MusicXML string) and one row per part labelled with the voice abbreviation (S, A, T, B) or the part name.
3. Each `BeatCell` SHALL be one cell. A cell's events SHALL be shown in order. Several events in one cell SHALL be shown as separate items without a separator character (U-008).
4. A pitched note SHALL show its sol-fa syllable on the top line and its verse-1 lyric (from `extractLyrics`, with hyphenation) on the line below. A note without a lyric SHALL show an empty lyric line. Only verse 1 is shown, and THE Score_View SHALL say so when a score has more verses (U-011).
5. A continuation cell SHALL be shown as held: visually connected to the note it continues, with no syllable and no dash character (U-005, U-010), and with an accessible label such as "held".
6. A rest SHALL be shown as a visibly distinct empty cell with the accessible text "rest", and no rest symbol (U-006).
7. A tie-continuation cell SHALL show its syllable with a plain-language "tied" indicator, not a sol-fa tie symbol (U-005). The indicator SHALL be shown exactly when playback holds the note on from the previous note (D-036 item 3, `src/music/ties.ts`): a tie-stop note after a rest, unresolved time, an untied note or a different pitch is sounded again and SHALL NOT be shown as tied.

### Requirement 5: Sol-fa display and the presentation layer

1. THE diatonic display syllables SHALL be Do, Re, Mi, Fa, Sol, La, Ti from one table in `src/music/solfa/syllables.ts`. "So" SHALL NOT appear (D-035).
2. A note whose engine result has alteration 0 SHALL show the diatonic syllable of its degree.
3. Enharmonic spellings that land on a diatonic pitch SHALL show that diatonic syllable: degree 3 raised (Mi♯) as Fa, degree 7 raised (Ti♯) as Do, degree 4 lowered (Fa♭) as Mi, degree 1 lowered (Do♭) as Ti (solfa-rules §3).
4. Any other chromatic note SHALL show its letter name with accidental (for example F♯), styled distinctly, with an accessible explanation that the chromatic sol-fa convention is not decided (U-002, D-018).
5. A note the engine reports as unsupported SHALL show its letter name with accidental.
6. Every note SHALL show its register with Curwen marks written after the syllable or letter: `'` per octave above the reference register, `,` per octave below, never mixed, nothing for the reference register (the octave of the tonic pitch nearest the median sounding pitch of the same part, an exact tie picking the lower tonic: each part, that is each SATB voice, split voice or staff, has its own reference, computed from that part alone; D-058 amended 2026-11-19 and clarified by the owner the same day). The register SHALL be computed from the sounding pitch, the key in force and the part's reference by the engine (D-058); the marks apply to both notation styles and to each tone of a chord. *(Earlier text: "Octave markers SHALL NOT be shown (D-019)"; superseded by D-058. The fixed octave-4 reference of 2026-11-18 is superseded by the part-relative reference of 2026-11-19, whose "containing octave" wording is in turn superseded by the nearest-tonic rule.)*
7. `SolfaConventions` SHALL list each convention above with its status (decided with decision ID, or unresolved with its U-number) and fallback, and the Presentation_Layer SHALL read display choices only from it. Changing a fallback SHALL NOT require changes to components.
8. THE Presentation_Layer SHALL be pure TypeScript with no React or DOM, and SHALL be covered by unit tests, including tests on both bundled samples and a test that no output string equals "So".

### Requirement 6: Layout and accessibility

1. THE layout SHALL be mobile-first and SHALL NOT cause horizontal page scrolling at a 320 px viewport width.
2. Interactive controls and beat cells SHALL be at least 44 × 44 CSS px.
3. THE app SHALL use landmarks (header, main), a logical heading order, visible focus styles, and text alternatives for every non-text cue (held, rest, tied, chromatic).
4. Light and dark colour schemes SHALL both be readable.
5. (D-064) THE app SHALL offer the standard theme (default) and Christmas, Halloween, Easter and Holiday themes, chosen only by the user, saved in one validated localStorage key, each readable in light and dark (text 4.5:1, controls and focus 3:1), with non-animated, non-interactive, aria-hidden decoration that does not overlap the score or controls, and print unchanged (black on white).

### Requirement 7: Architecture constraints

1. No new dependencies. No router (U-017). State uses React `useReducer` (D-016) through a pure reducer in `src/state/` that is unit tested.
2. Components contain no musical logic; they render Presentation_Layer output (D-004).
3. The parser and the sample registry stay lazily loaded (D-013).
