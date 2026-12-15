# Solfa Studio — Sol-Fa Musical Convention Rules

**Project:** Solfa Studio — Kiroween 2026  
**Date created:** 2026-11-11  
**Purpose:** Define the musical conventions used when converting MusicXML into movable-do tonic sol-fa for display and practice.  
**Audience:** Developers implementing the conversion engine.

> **Legend used in this document**
> - ✅ **CONFIRMED** — established musical principle; implement as stated.
> - 🔵 **PROPOSED DEFAULT** — a reasonable convention not yet verified against real choir practice; implement provisionally but flag for review.
> - ⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET** — do not implement until resolved.

---

## 1. Movable-Do Principles

✅ **CONFIRMED**

- Solfa Studio uses the **movable-do** system, not fixed-do.
- In movable-do, **Do always represents the tonic** of the current key, regardless of the concert pitch of that tonic.
- The sol-fa syllables express a note's **function within the key**, not its absolute pitch.
- When the key is C major, Do = C. When the key is G major, Do = G. When the key is E♭ major, Do = E♭.
- The same interval structure (Do Re Mi Fa Sol La Ti Do) applies in every major key.
- Consequence for implementation: the conversion engine must know the **active key signature** at every point in the score before it can assign a syllable to any note.
- Key signatures are read from MusicXML `<key>` elements. The `<fifths>` value determines the key; `<mode>` determines major or minor.

---

## 2. The Seven Basic Syllables

✅ **CONFIRMED**

The seven diatonic scale degrees and their syllables in a major key:

| Scale degree | Interval from tonic | Syllable |
|---|---|---|
| 1 | Unison (tonic) | **Do** |
| 2 | Major 2nd | **Re** |
| 3 | Major 3rd | **Mi** |
| 4 | Perfect 4th | **Fa** |
| 5 | Perfect 5th | **Sol** |
| 6 | Major 6th | **La** |
| 7 | Major 7th | **Ti** |

- These seven syllables cover all notes in any major diatonic scale.
- Spelling note: the seventh degree is **Ti** (not "Si"). This is the convention used in English-language choir practice and the one Solfa Studio will use.
- **Sol** is spelled with an **l**. ✅ **CONFIRMED** (`decisions.md` D-035, 2026-11-14): Solfa Studio displays **Sol**, never "So".

---

## 3. Chromatic Notes and Accidental Notation

✅ **APPROVED by the owner, D-054 (2026-11-18); corrected here after the Phase 0 audit.** The older proposed tables in this section listed `Di Ri Fi Si Li` for raised notes and `Ra Me Se Le Te` for lowered notes. They contradicted D-054 (`le` = raised La, `loh` = lowered La) and are replaced by the approved names below. The names are checked against `src/music/solfa/syllables.ts` (`COMPACT_CHROMATIC_SYLLABLES`) and `src/presentation/compactNotation.ts`.

When a note is chromatically altered (raised or lowered by a semitone from the diatonic scale degree), a modified syllable is used. The displayed syllables are the short letters `d r m f s l t` for the naturals and the names below for the approved alterations.

### Raised (sharpened) chromatic syllables

| Diatonic syllable | Raised by semitone | Chromatic syllable |
|---|---|---|
| Do | ♯ | **de** |
| Re | ♯ | **ri** |
| Mi | ♯ | **me** (D-102) |
| Fa | ♯ | **fi** |
| Sol | ♯ | **se** |
| La | ♯ | **le** |

> Raised Ti is the enharmonic equivalent of Do and is read as `d`. **Raised Mi reads `me` (D-102, owner instruction):** a note spelled as raised Mi (degree 3 with alteration +1 against the key's Do, for example E♯ in C major or A♯ in F major) is `me`. A natural F is degree 4 and stays `f`. `me:` is valid in the compact parser.

### Lowered (flattened) chromatic syllables

| Diatonic syllable | Lowered by semitone | Chromatic syllable |
|---|---|---|
| Re | ♭ | *none approved* (shown by letter name, "Not yet supported — under consideration") |
| Mi | ♭ | **moh** |
| Sol | ♭ | *none approved* (same) |
| La | ♭ | **loh** |
| Ti | ♭ | **toh** |

> Lowered Fa and lowered Do are enharmonic with Mi and Ti and are read as `m` and `t`. Double alterations have no approved syllable.

The earlier open question about the lowered set (Me/Ma, Te/Ta) is settled by D-054: spelling is exact (`toh` not `tah`, `moh` not `me`, `loh` not `le`); `me` is raised Mi (D-102), not lowered Mi.

### Accidentals in MusicXML

- MusicXML encodes accidentals via `<alter>` (e.g. `1` = sharp, `-1` = flat) on the `<pitch>` element, and via `<accidental>` for courtesy accidentals.
- The conversion engine must use the **sounding pitch** (step + alter) relative to the active key signature to determine the chromatic syllable, not the printed accidental mark alone.

### Compact style chromatic vocabulary (D-054)

✅ **APPROVED BY THE OWNER, 2026-11-18.** This vocabulary applies to the sol-fa display, which has one layout since the Standard layout was removed (D-089). The tables above stay as the base mapping.

| Syllable | Meaning | (degree, alteration) |
|---|---|---|
| `de` | raised Do | (1, +1) |
| `ri` | raised Re | (2, +1) |
| `me` | raised Mi (D-102) | (3, +1) |
| `fi` | raised Fa | (4, +1) |
| `se` | raised Sol | (5, +1) |
| `le` | **raised** La | (6, +1) |
| `moh` | lowered Mi | (3, −1) |
| `loh` | **lowered** La | (6, −1) |
| `toh` | lowered Ti | (7, −1) |

- Spelling is exact: `toh` not `tah`, `moh` not `me`, `loh` not `le`. `me` is raised Mi (D-102); lowered Mi is `moh`.
- Neither `ra` nor `re` is a syllable. `le` is raised La (not raised Sol, which is `se`).
- Raised Mi is read by spelling: (3, +1) is `me`, and a natural F (degree 4) stays `f`. The register of `me` is that of `m` for the same letter and octave.
- The other enharmonic readings stay: raised Ti = `d`, lowered Fa = `m`, lowered Do = `t`.
- **No approved syllable** for lowered Re, lowered Sol, double sharps and double flats, or any other alteration. They are shown by pitch name with the exact status text "Not yet supported — under consideration"; nothing is invented or substituted.
- **Minor keys are Do-based on the minor tonic.** Natural minor is `d r moh f s loh toh d` (A minor: A B C D E F G A). The raised seventh is `t` and the raised sixth is `l`. The same syllables apply in major and minor, decided from the actual pitch against the major scale on Do.


**Duration marks (D-053, `src/presentation/compactNotation.ts`).** A duration mark follows its note. A crotchet is a quarter note in every time signature.

| Mark | Length |
|---|---|
| `.` | ½ crotchet (quaver) |
| `:` | 1 crotchet |
| `:.` | 1½ crotchets (dotted crotchet) |
| `:-` | 2 crotchets (minim) |
| `:-:` | 3 crotchets (dotted minim) |
| `:-:-` | 4 crotchets (semibreve) |

A rest is `_` followed by one of these marks (for example `_:`). Any other length is written in brackets, such as `(5)` or `(1/4)`, and is never rounded. `?` marks unresolved time.

---

## 4. Major and Minor Key Handling

### Major keys
✅ **CONFIRMED**

- Use the syllable table in Section 2 directly. Do = tonic of the major key.

### Minor keys
⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**

Minor key sol-fa has two common approaches in choir practice:

**Option A — Relative-do (La-based minor):** Do stays on the relative major tonic. The minor scale therefore starts on **La**. Example: A minor uses the C major syllables, so A = La, B = Ti, C = Do.

**Option B — Tonic-do (Do-based minor):** Do shifts to the minor tonic. The minor scale uses modified syllables for the flatted 3rd, 6th and 7th degrees. Example: A minor has Do = A, Re = B, Mi lowered = C, Fa = D, Sol = E, La lowered = F, Ti lowered = G, which D-054 writes `d r moh f s loh toh`.

Both conventions are used in English-speaking choral traditions. **Do not implement minor key handling until the preferred convention is confirmed.** Record the decision here when made.

- MusicXML signals minor mode via `<mode>minor</mode>` in the `<key>` element.

---

## 5. Octave Representation and Reference Pitch

✅ **DECIDED by the owner's instruction of 2026-11-18 (D-058).** Supersedes the earlier proposed default (D-019: octave-neutral display) and resolves U-004. **Amended 2026-11-19 (Option B approved by the owner): the reference register is part-relative, not fixed to octave 4; clarified the same day by the owner: the unmarked Do is the tonic nearest the part's median.** The rule below is in force; see U-024 for what the owner may still confirm.

- Every sol-fa token carries its **register**: the number of octaves from the reference register. It is shown with Curwen marks written after the syllable or letter: an apostrophe for one octave up (`d'`, `Do'`), a comma for one octave down (`s,`, `Sol,`). Two octaves are two marks (`d''`, `d,,`). Marks of the two kinds are never mixed. There are no dots, no octave numbers and no superscripts.
- **Unmarked = the part's reference register** (D-058 amendment). Each part (each SATB voice, each split voice, each staff of a two-staff part) has its own reference, computed from that part alone; one voice never fixes another voice's register.
  1. *Samples:* the sounding MIDI number of every tone sounded anew (the main pitch and each chord tone of every note; no rests, no implied rests, no unresolved time, no tie continuations, so a long tied note counts once). Sounding = written pitch + the part's `<transpose>` (D-050). Durations do not weight anything.
  2. *Median:* sort; odd count = the middle value; even count = the mean of the two middle values (may end in .5). A part with no sounded tone has no reference.
  3. *Reference Do (nearest tonic; clarified 2026-11-19 by the owner, D-058):* for the key in force (major tonic; minor tonic for a minor key, D-054; unknown mode as major; sounding frame for a transposing part), let L be the highest tonic pitch with MIDI(L) ≤ median and U = L + 12 semitones. Let dL = median − MIDI(L) and dU = MIDI(U) − median. The reference Do is U if dU < dL, otherwise L: an exact tie (the median 6 semitones above L) always picks the lower tonic, and a median exactly on a tonic picks that tonic. Medians ending in .5 are compared exactly. A key change inside the part derives Do again from the same median. (The earlier wording, the tonic octave that contains the median, is superseded; it is kept in D-058 as history.)
  Examples: soprano median C5 in C major: Do = C5 (so G4 A4 B4 are `s, l, t,` and C5 is `d`); bass median C3: Do = C3. Alleluia bass, G major, median D3 = 50: G2 = 43 is 7 away, G3 = 55 is 5 away, so Do = G3 and G3 is unmarked `d` (notes below G3 take commas, above take apostrophes). C major median F♯4 = 66 is 6 from C4 and 6 from C5, so Do = C4; 66.5 gives C5.
- **Register of a note** = `floor((diatonicIndex(note) − diatonicIndex(Do_k)) / 7)`, with `diatonicIndex = 7 × octave + letter (C = 0 … B = 6)` and Do_k the reference Do above. This is the same letter distance that gives the degree, so degree and register never disagree. A melody whose median lies within 6 semitones of a Do (below or above it) shows the notes around that Do unmarked.
- The register depends only on the note's own pitch (step, alteration, `<octave>`), the key in force at that note and the part's median. It is **never** inferred from melodic direction, note order or staff position, and a key change inside a score is respected.
- **Short and degenerate parts:** a single note is the median: it is unmarked when it lies at most 6 semitones above its nearest lower Do (C4 to F♯4 in C major) and otherwise reads one octave below the next Do (G4 alone in C major is `s,`); two notes an octave apart (C4, C5, median 66, the tie) read `d d'`; equal-median candidates are decided by the mean, never by order of appearance; a part of only rests has nothing to mark.
- **Enharmonic readings keep the sounding register** (§3): B♯4 in C major sounds C5, so it is `d'` when the part's Do is C4 and unmarked `d` when its Do is C5; C♭4 sounds B3, so it is `t,` against C4 (`t,,` against C5); E♯ (now `me`, D-102) and F♭ as Mi keep their letter's register. A note shown as a letter name is marked by its own letter. Chromatic syllables are marked the same way: `toh,` below Do, `de'` above Do'.
- **Sounding pitch.** For a transposing part (`<transpose>`, D-050) the degree stays in the written frame, but the register is taken from the SOUNDING pitch against the SOUNDING tonic: a horn in F with written C5 sounds F4 in F, so it is unmarked `d`; a tenor written an octave up with `<octave-change>` −1 and written G4 sounds G3, so it is `s,`.
- **Clefs and octave lines are display-only.** `<clef-octave-change>` (for example the tenor's treble-8vb clef) and `<octave-shift>` (8va, 8vb) do not alter `<pitch>`: MusicXML says the pitch data is the true pitch. The importer applies no adjustment for them.
- **Key shifts** (D-037) keep the degrees, and with the part-relative reference they also keep the marks: a shift moves every pitch and the median by the same interval and the tonic with them, so the same music in another key reads identically, even when the tonic crosses the B/C boundary (C major `d r m d` is `d r m d` in B major too). The fixed octave-4 reference of 2026-11-18 did not have this property.
- Playback and the displayed sol-fa agree: MIDI = `(octave + 1) × 12 + step + alter` plus the part's transposition once (D-050); this equals the part's reference Do plus the syllable's interval plus 12 per register. The reference is a notation convention only: it never changes a pitch, a duration or a playback frequency.
- *History:* the earlier proposed default (octave-neutral syllables, octave used only for audio, dot notation undecided) is recorded in D-019 and U-004.

---

## 6. Note Durations, Dotted Rhythms, Ties, Rests and Holds

### Duration values
✅ **CONFIRMED** (MusicXML mapping)

MusicXML encodes duration with `<type>` (note type name) and `<duration>` (divisions-relative integer). The conversion engine should use `<type>` as the primary duration label and `<divisions>` from the measure attributes to interpret `<duration>` values.

| MusicXML `<type>` | Common name |
|---|---|
| `whole` | Semibreve |
| `half` | Minim |
| `quarter` | Crotchet |
| `eighth` | Quaver |
| `16th` | Semiquaver |
| `32nd` | Demisemiquaver |

### Grace notes and notes without `<duration>`
✅ **CONFIRMED** (MusicXML mapping, `decisions.md` D-030)

- Grace notes, and any note or rest lacking a MusicXML `<duration>`, are unsupported in the first implementation. The whole import is rejected with a typed error (`UNSUPPORTED_NOTE_DURATION`).
- ⚠️ **UNDECIDED**: how such notes would be sung or displayed is not decided here.

### Dotted notes
🔵 **PROPOSED DEFAULT**

- A `<dot/>` element in MusicXML indicates a dotted note (duration × 1.5).
- Display: show the dot after the duration marker if duration markers are displayed.
- Double dots (`<dot/><dot/>`) increase duration by 1.75×.

### Ties
⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**

A tie connects two notes of the same pitch; the second note is not re-articulated. MusicXML marks ties with `<tie type="start"/>` and `<tie type="stop"/>`.

Display options for the tied (continuation) note:
- **Option A:** Show a dash `—` in place of the syllable.
- **Option B:** Repeat the syllable in parentheses, e.g. *(Do)*.
- **Option C:** Show nothing (blank beat cell).

Which notes count as tied is settled for playback (D-036 item 3): a tie-stop note is held on only when the note just before it in the same voice starts a tie at the same pitch; after a rest, unresolved time or a different pitch it is sung again. The current placeholder "tied" label follows exactly that rule, so it never claims a tie that is not heard.

**Do not implement tie display until the preferred convention is confirmed.**

### Written duration when `<type>` is absent
✅ **CONFIRMED** (MusicXML mapping, `decisions.md` D-023)

- `<duration>` ticks are authoritative for timing. If `<type>` is absent, the written type and dot count are inferred exactly from the ticks and the divisions in force; inference never changes the ticks.
- If no exact match exists, the import fails with a typed error rather than guessing.

### Pickup (implicit) measures
✅ **CONFIRMED** (MusicXML mapping, `decisions.md` D-021)

- A measure marked `implicit="yes"` is accepted when it is shorter than the nominal measure duration, but it may not exceed it. Other measures must match the nominal duration exactly.
- Exceptions, all in `decisions.md` D-045 (as amended by D-052): the short bar that completes a pickup exactly, at the end of the part or of a section (a repeat, an ending or a new time signature); and a short first measure that the file does not mark, which is read as a pickup only when every other condition of D-045, amendment 2, holds and either the final measure completes it to exactly one bar (amendment 2) or the final measure is a complete bar and every part starts with the same short measure (amendment 3). The importer then shows a notice. Nothing is added and no duration changes.
- ⚠️ **UNDECIDED**: how a pickup measure is DISPLAYED (for example, where its beats sit in the bar) is not decided here.

### Rests
✅ **CONFIRMED** (principle)

- MusicXML rests are encoded as `<note>` elements containing `<rest/>` with no `<pitch>`.
- Rests must be preserved in the beat grid and displayed visibly (not silently omitted).

🔵 **PROPOSED DEFAULT** — display symbol: use `—` or `z` for a rest cell. ⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**: confirm the rest symbol used on the target choir's printed sheets.

### Holds (fermatas)
🔵 **PROPOSED DEFAULT**

- MusicXML fermatas are encoded as `<notations><fermata/></notations>`.
- Display a fermata indicator (e.g. `𝄐` or the word "hold") above the syllable.
- Audio: pause or extend the note duration by a fixed factor. ⚠️ **UNDECIDED**: the exact extension factor for audio playback is not confirmed.

---

## 7. Time Signatures and Beat Interpretation

✅ **CONFIRMED** (MusicXML mapping)

- Time signatures are read from `<time>` elements: `<beats>` (numerator) and `<beat-type>` (denominator).
- Common examples: 4/4, 3/4, 6/8, 2/2.
- The beat grid divides each measure into beats according to the time signature.
- For display, each beat cell in a measure shows the sol-fa syllable(s) that fall on or within that beat.

🔵 **PROPOSED DEFAULT** — beat subdivision display:

- Simple time (2/4, 3/4, 4/4): one beat = one quarter note. Notes shorter than a quarter note within the same beat are grouped in the same cell, separated by a space or small separator.
- Compound time (6/8, 9/8, 12/8): one beat = one dotted quarter note (three eighth notes).

✅ **CONFIRMED** (mapping, `decisions.md` D-024): a time signature is exactly one of simple or compound. If the classification rules yield both (or neither), the import fails with `InvalidTimeSignatureError`.

⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**: The exact visual grouping convention for subdivided beats (e.g. two quavers on a single beat shown as `Do Re` or `Do·Re`) is not confirmed. Confirm before implementing the beat-cell renderer.

---

## 8. SATB Voice Identification and Part Separation

✅ **CONFIRMED** (MusicXML mapping principles)

MusicXML represents parts via `<part>` elements, each with a unique `id`. Each part may contain one or more voices via `<voice>` elements within notes.

### Part identification strategy

1. Read `<part-list>` → `<score-part>` → `<part-name>` and `<part-abbreviation>`.
2. Match part names case-insensitively against known SATB identifiers:
   - Soprano: `Soprano`, `S`, `Sop`
   - Alto: `Alto`, `A`, `Alt`
   - Tenor: `Tenor`, `T`, `Ten`
   - Bass: `Bass`, `B`, `Bas`
3. If names do not match, the part stays unidentified (D-043 item 1): parts are never assigned S, A, T, B by their order. Assigning roles to such parts is open (U-020).

✅ **CONFIRMED** (`decisions.md` D-042, D-044): a part with one staff and two to four voices (for example soprano and alto on a treble staff, tenor and bass on a bass staff, with an occasional third voice) is separated into one part per voice, each voice rebuilt in time order from its `<backup>`/`<forward>` cursor positions. Time a voice does not write (a `<forward>` gap, a hidden rest, or a measure where it has no events) is an implied rest only where every other voice of the staff that writes anything there writes a visible rest and none sounds a note; elsewhere it is unresolved: no syllable, shown as "?", nothing played, never a rest or a copied note, with a notice that playback is incomplete (D-044); one written whole-measure rest for every writing voice is still shown for absent voices (D-043 item 4). Overlaps in a voice and hidden notes are rejected; a one-voice part still may not use `<backup>`/`<forward>`. The separated voices are not given SATB roles; role assignment is open as U-020.

### First-implementation scope: one voice per part
✅ **CONFIRMED** (scope, `decisions.md` D-022)

- The first implementation supports one voice per MusicXML `<part>`. Chords, more than one `<voice>`, `<backup>` and `<forward>` are rejected on import with typed errors (`UNSUPPORTED_CHORD`, `UNSUPPORTED_VOICE_STRUCTURE`).
- Shared S/A or T/B parts are therefore rejected, not split. The shared-part strategy and the voice-number default below remain UNDECIDED, exactly as stated.

### Voice numbers within a part

- MusicXML `<voice>` elements within a part are numbered (typically 1 and 2 for a two-voice staff).
- 🔵 **PROPOSED DEFAULT**: voice 1 = upper voice (e.g. Soprano on the S/A part), voice 2 = lower voice (e.g. Alto).
- This convention must be confirmed against real SATB MusicXML files before it is relied upon.

---

## 9. Lyrics and Their Alignment with Notes

✅ **CONFIRMED** (MusicXML mapping)

- MusicXML lyrics are stored as `<lyric>` child elements of `<note>`.
- Each `<lyric>` contains `<syllabic>` (begin / middle / end / single) and `<text>`.
- The `<number>` attribute on `<lyric>` identifies the verse (verse 1, verse 2, etc.).

### Alignment rules

- Each lyric syllable is aligned to the note it belongs to in the beat grid.
- The sol-fa syllable and the lyric syllable occupy the same beat cell, displayed on separate lines (sol-fa above, lyric below — or as configured by the UI).
- Notes with no lyric show an empty lyric line for that cell.

### Multi-syllable words

🔵 **PROPOSED DEFAULT**

- `syllabic = begin`: start of a hyphenated word — append a hyphen after the text.
- `syllabic = middle`: continuation — append a hyphen.
- `syllabic = end`: last syllable of a hyphenated word — no hyphen.
- `syllabic = single`: complete word on one note — no hyphen.

⚠️ **UNDECIDED**: Melismas (multiple notes on one lyric syllable) are encoded in MusicXML but their display treatment (extend line, dash, blank) is not confirmed for Solfa Studio.

### Multiple verses

⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**: Whether to display all verses simultaneously (stacked rows) or allow the user to select a verse is not decided. Do not implement multi-verse display until confirmed.

---

## 10. Modulation and Key Changes

✅ **CONFIRMED** (MusicXML mapping)

- MusicXML signals a key change mid-score with a new `<key>` element inside a `<measure>` → `<attributes>` block.
- The conversion engine must track the **active key** throughout the score and update it whenever a `<key>` element is encountered.
- All notes after the key change use the new key's Do as their reference tonic.

### Display of key changes

🔵 **PROPOSED DEFAULT**: Insert a visible key-change marker in the sol-fa display at the bar where the new key begins (e.g. `[New key: G major — Do = G]`).

⚠️ **UNDECIDED — VERIFY AGAINST A REAL CHOIR SOL-FA SHEET**: The exact notation for a key change on a printed choir sol-fa sheet is not confirmed. Options include:
- A bracketed label above the bar: `[G]` or `[Do = G]`
- A new "Do =" line inserted between rows
- No explicit marker (relying on the user knowing the score)

**Do not implement the key-change display until the preferred convention is confirmed.**

### Consequence for syllable assignment

- Notes that were Do in the old key may become Re, Mi, etc. in the new key — this is correct and expected in movable-do.
- The engine must re-calculate syllables from the point of the key change onward; it must not carry over syllable assignments from the previous key.

---

## Open Decisions Summary

The following items are unresolved and must not be implemented until each is confirmed against real choir sol-fa practice (the former item 1, "Sol" vs "So", is resolved as Sol by D-035):

| # | Item | Section |
|---|---|---|
| 2 | ~~Lowered chromatic syllable set (Me/Ma, Te/Ta, etc.)~~ — resolved by D-054 (`moh`, `loh`, `toh`); lowered Re and lowered Sol still have no approved syllable | §3 |
| 3 | Minor key convention: La-based vs Do-based | §4 |
| 4 | ~~Octave dot notation for high/low notes~~ — resolved by D-058 (marks `d'` and `d,`); the reference register is listed in U-024 | §5 |
| 5 | Tied-note display: dash, repeated syllable, or blank | §6 |
| 6 | Rest display symbol (— vs z vs other) | §6 |
| 7 | Fermata audio extension factor | §6 |
| 8 | Beat-cell subdivision separator for sub-beat notes | §7 |
| 9 | Shared-part splitting: resolved by D-042; SATB roles for split voices open (U-020) | §8 |
| 10 | Melisma display treatment | §9 |
| 11 | Multi-verse display (stacked vs selectable) | §9 |
| 12 | Key-change display notation | §10 |

---

## Compact style markings (D-055)

- Fermatas, barlines, repeat signs, alternate endings, segno, coda, D.S., D.C., Fine and To Coda are annotations. They are never sol-fa syllables or duration symbols and never part of the compact text (`compactRowText`) or its parser.
- They are drawn in the compact style only: a fermata glyph over (upright, or no type) or under (inverted) its token; double, final, repeat-start and repeat-end bars on the measure edges; `N×` for a stated repeat count; a volta label and rule over an alternate ending; segno and coda glyphs and the D.S. / D.C. / Fine / To Coda words in a label row above the measure.
- A D.S., D.C., To Coda, "al Fine" or "al Coda" names its destination only when the file identifies it uniquely (matching id, a single Fine, `dacapo="yes"`). Otherwise it says "destination not identified".
- Playback does not hold fermatas and does not follow repeats or navigation; notices in both styles say so. Durations and the audio timeline are unchanged.
