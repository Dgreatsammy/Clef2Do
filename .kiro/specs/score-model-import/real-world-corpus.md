# Real-world corpus investigation (2026-11-18)

Findings from importing real scores from four public repositories. **No score file is stored in this
repository or in the production bundle.** The files were fetched to an external corpus directory (set `SOLFA_COMPACT_CORPUS_DIR` to run the tests against it)
(outside the repository) and are not redistributed. Decisions that came out of this work: D-051, D-052.

## 1. Repositories inspected

| Repository | Revision inspected | Repository licence | What was inspected |
|---|---|---|---|
| `nyckmaia/maialib` | `72d1e72a7961` | GPL-3.0 (software). No licence statement for the example scores. | Full tree (1437 entries). Downloaded the 69 score files of `maialib/xml-scores-examples/` (7) and `test/xml_examples/` (62) that are under 6 MB. `Beethoven/big_files/Symphony_9th.xml` (68 MB) was not downloaded. |
| `Chorale-Corpus/data` | `465e15db7ab6` | none stated at the top level (README and `.zenodo.json` of each sub-repository apply) | Tree (21 entries; seven submodules: Apel_GC, Bach_JS, Goudimel_C, Kittel_JC, Rein_JB, Schiorring, Zinck_BF) and `data.metadata.tsv` (811 KB). |
| `Chorale-Corpus/Bach_JS` | `909dc011c716` | CC BY-NC-SA 4.0 (README, `.zenodo.json`, `CITATION.cff`) | Tree (3142 entries: 389 files in `musicXML/`, `MEI/`, `notes/`, `measures/`, `chords/`), `metadata.tsv` (389 rows), and seven scores. |
| `musetrainer/library` | `9128876f6164` | README: "public domain MusicXML library". No licence file. | All 69 `.mxl` files of `scores/`. |
| `OpenScore/Lieder` | `38c5db510224` | CC0-1.0 (README: scores released under CC0) | Tree (10609 entries), `data/corpus_conversion.json`, `data/scores.yaml`, and all 1462 `.mxl` files. |

OpenScore Lieder file kinds: `.mscx` (1352) and `.mscz` (1462) are the original MuseScore files; `.mxl`
(1462) are the MusicXML conversion outputs. `corpus_conversion.json` lists 1356 `.mscx` to `.mxl` pairs.
Only `.mxl` files were imported.

## 2. The three reported hymns

Not found in any of the four repositories.

- **Names:** the trees of all four repositories were searched for `joyful`, `rest you/ye`, `merry`, `wenceslas`, `good king`, `ode to joy`, `hymn`. The only matches were `Ode_to_Joy_Easy_variation.mxl` (MuseTrainer; a piano variation, not the hymn tune with its text), OpenScore pieces named "Hymne", "A Hymn for Aviators" and "O the merry, merry Spring!", and Beethoven symphony files.
- **Metadata:** `data.metadata.tsv` and Bach_JS `metadata.tsv` (titles, work titles, lyricists): no match. `OpenScore/Lieder` `scores.yaml`: no match.
- **Internal text:** the XML of all 69 MuseTrainer scores, all 69 downloaded maialib scores, and all 1462 Lieder `.mxl` files (work and movement titles, lyrics, credits) was searched for `joyful`, `god rest`, `wenceslas`, `good king`, `gentlemen`, `adore thee`, `tempus adest`, `part1verse`: no match.
- **Not covered:** the XML bodies of the 389 Bach_JS chorales and of the other five Chorale-Corpus sub-repositories (German hymns; their metadata was searched), and the maialib files over 6 MB. Absence from these four repositories does not show that the files do not exist elsewhere.

The three failures were therefore **not reproduced with the real files**. They were reproduced with
synthetic fixtures and matched to real structures in other files (section 5). No lyric number in any of
the 1607 scanned files is non-numeric, so `part<N>verse<M>` (D-051) has no real file in these corpora;
it rests on the Sibelius convention reported by [MuseScore users](https://musescore.org/en/node/13760)
and on the MusicXML schema, which types lyric `number` as `xs:NMTOKEN`.

## 3. Compact test corpus

All files are well-formed XML. `.mxl` files are valid ZIP archives with `META-INF/container.xml`
pointing at the rootfile named in the table. "Blob" is the Git blob SHA prefix of the file at that revision.

| Short name | Repository / exact path | Blob | Encoder | Structure (from the XML) | Licence / attribution |
|---|---|---|---|---|---|
| B001 | Bach_JS `musicXML/B001.musicxml` | `1f35acdf1b` | MuseScore 4.4.4 | 2 parts, 11 measures, 4/4, divisions 2, voices 1 and 2 per staff, 2 implicit measures, 22 `<backup>`, 32 lyrics (verse 1) | CC BY-NC-SA 4.0; credit Gertim Alberda, with Johannes Hentschel et al. (DCML) for the corpus. Non-commercial. |
| B097 | Bach_JS `musicXML/B097.musicxml` | `1fcb03c44c` | MuseScore 4.4.4 | 2 parts, 19 measures, 4/4, divisions 4, pickup "0", implicit full-length second ending "X1", 4 repeats and 4 endings, 2 ties, 60 lyrics | same as B001 |
| B203 | Bach_JS `musicXML/B203.musicxml` | `9ebb068f2b` | MuseScore 4.4.4 | 2 parts, 32 measures, 3/4 and 4/4, divisions 4, 4 implicit, 2 repeats, 2 verses, 105 lyrics | same as B001 |
| Cello Suite 1 | maialib `maialib/xml-scores-examples/Bach_Cello_Suite_1.mxl` (rootfile `score.xml`) | `9f33c5febd` | MuseScore 3.6.2 | 1 part, 220 measures, 3/4, 4/4, 6/8, divisions 24, voices 1 to 4, 6 implicit, 19 repeats, ties, 2 tuplets, 1 grace note | Music by Bach (public domain). The encoding has no licence statement; the repository is GPL-3.0 for software. Clear before any redistribution. |
| Mozart Requiem | maialib `maialib/xml-scores-examples/Mozart_Requiem_Introitus.mxl` (`score.xml`) | `40fa9ae552` | MuseScore 4.0.2 | 17 parts, 48 measures, 4/4, divisions 8, 2 staves in some parts, 3 transposing parts, 561 lyrics, 24 grace notes, 205 `<backup>`, 43 `<forward>` | as above |
| Dvorak 9/4 | maialib `maialib/xml-scores-examples/Dvorak_Symphony_9_mov_4.mxl` (`lg-211786324.xml`) | `384613ae0a` | MuseScore 2.1.0 | 16 parts, 348 measures, 4/4, divisions 24, 1220 tuplets, 5 transposing parts, 26 grace notes, no lyrics | as above |
| Lacrimosa | MuseTrainer `scores/Lacrimosa_-_Requiem.mxl` (`lg-40817802.xml`) | `741b43aaeb` | MuseScore 2.0.3 | 1 part, 2 staves, 32 measures, 12/8, divisions 2, voices 1, 2, 5, 6, 80 ties | Repository says "public domain"; the individual encoding has no rights element and no stated author. Treat as unverified. |
| Carol | MuseTrainer `scores/Carol_of_the_Bells.mxl` (`score.xml`) | `a9b5b653c4` | MuseScore 2.3.2 | 1 part, 2 staves, 65 measures, 3/4, divisions 4, repeats and endings, 30 ties | Creator "Will_Ross" (an arrangement by a user; Carol of the Bells arrangements can be in copyright). Unverified. |
| Fur Elise | MuseTrainer `scores/Fur_Elise.mxl` (`score.xml`) | `3650e302b2` | MuseScore 3.6.0 | 1 part, 2 staves, 106 measures, 3/8, divisions 24, pickup "0", 3 repeats, 7 endings, 30 tuplets, 3 grace notes | Beethoven (public domain); encoding unverified. |
| Bella Ciao | MuseTrainer `scores/Bella_Ciao.mxl` (`lg-364104.xml`) | `332356ab64` | MuseScore 2.1.0 | 1 part, 2 staves, 38 measures, 4/4, divisions 2, unmarked 4-tick first measure, 6 repeats, 12 endings, 62 ties | Traditional song; arrangement unverified. |
| Lieder Op.52/8 | Lieder `scores/Beethoven,_Ludwig_van/8_Lieder,_Op.52/8_Das_Blümchen_Wunderhold/lc6491478.mxl` (`score.xml`) | `c27c57d7c5` | MuseScore 4.5.2 | voice and piano (2 staves), 21 measures, 2/4, divisions 12, 2 implicit, 2 repeats, 4 verses, 224 lyrics, 4 tuplets | CC0-1.0. Rights element: "OpenScore (CC0)". Credit: transcribed by pental from IMSLP #47274. |

Bach_JS scores require attribution and share-alike and prohibit commercial use, so they must not be put
in the repository or the app. Files without a stated licence must not be redistributed.

## 4. Import results

"Node" is the unchanged importer pipeline in the vitest environment (happy-dom). "Browser" is the built
app in headless Chromium: the file was loaded through the file input, then Play was clicked.
Playback was judged by the Pause button appearing and by counting `OscillatorNode.start` calls in 1.5 s;
audio output itself was not heard. No request left the local origin in the browser run, and there were no page errors.

| File | Node, HEAD (before) | Node, after D-052 | Browser, after | Note count check |
|---|---|---|---|---|
| B001 | ok | ok | ok, 11 measures, rows 1a/1b/2a/2b, 13 oscillators | 164 source notes, 164 in timeline |
| B097 | rejected: measure 17 has 12 ticks but needs 16 | ok | ok, 19 measures, 12 oscillators | 298 source notes minus 1 tie stop = 297 in timeline |
| B203 | ok | ok | ok, 32 measures, verse 1 shown with the "more verses" notice, 16 oscillators | not compared |
| Cello Suite 1 | ok | ok | ok, 220 measures, 10 oscillators | not compared |
| Mozart Requiem | ok | ok | ok, 25 rows, 14 oscillators | not compared |
| Dvorak 9/4 | not completed in 4 minutes (happy-dom) | not completed | rejected in 1.7 s: "a hidden note in voice 2. Hidden notes are not supported on a shared staff." | n/a |
| Lacrimosa | ok | ok | ok, 32 measures, "Playback is incomplete" notice (unresolved voice time, D-044), 10 oscillators | not compared |
| Carol | ok | ok | ok, 65 measures, 4 oscillators | 509 base + 172 chord tones - 15 tie stops = 666, matches timeline |
| Fur Elise | rejected: measure 8 has 24 ticks but needs 36 | ok | ok, 106 measures, 15 oscillators | 791 + 110 chord tones = 901, matches timeline |
| Bella Ciao | rejected: measure 1 has 4 ticks but needs 8 | rejected (unchanged; D-052 item 3) | rejected, same message | n/a |
| Lieder Op.52/8 | ok | ok | ok, rows Voice/2a/2b, 11 oscillators | not compared |

The browser and node results agree except Dvorak, where the node run is dominated by happy-dom speed and
is not representative; the browser result is the one to trust.

### Whole-corpus sweep (node, HEAD before versus after the change)

| Corpus | Files | OK before | OK after | Regressions |
|---|---|---|---|---|
| Bach_JS (7 selected) | 7 | 6 | 7 | 0 |
| MuseTrainer | 69 | 33 | 35 | 0 |
| OpenScore Lieder `.mxl` | 1462 | 606 | 606 | 0 |
| maialib (6 of the 69 files; Mahler and Dvorak did not finish under happy-dom) | 6 | not compared | 3 (Cello Suite 1, Beethoven 5 mov. 1, Mozart Requiem) | n/a. Rejected: Chopin Fantaisie-Impromptu (voice crosses staves), Strauss (unpitched), `Symphony_5th_1Mov.xml` (64th notes). |

Remaining failures in the Lieder run (856 files): 712 `UNSUPPORTED_VOICE_STRUCTURE` (mostly piano parts:
a voice moving between the two staves, or a fifth voice), 89 `MEASURE_DURATION_MISMATCH`, 36
`DURATION_UNKNOWN_TYPE`, 12 `UNSUPPORTED_CHORD`, 7 `UNSUPPORTED_NOTATION`.
Of the 89 bar-length failures, 47 are a short unmarked first measure (26 of them completed exactly by the
part's last measure), 25 a short measure in the middle, 10 a short final bar after a marked pickup that it does
not complete (in the four inspected, a time signature changes in between, which D-045 treats as a new section),
and 7 other (4 long measures in the middle, 1 long first measure, 2 short unmarked final bars).

## 5. What each reported failure matches

| Report | Reproduced with | Matches real structure | Status |
|---|---|---|---|
| private test hymn N: "part P1, measure 12, voice 1 has 1440 ticks but needs 1920" | synthetic single-voice 4/4 file, divisions 480, bar 12 with 3 beats; same message | B097 (final bar completes the pickup but a full-length implicit second ending replaced the pickup) and Fur Elise (short first-ending bar closed by a backward repeat). Both are now accepted. | Cause **not confirmed** for the hymn; needs the file. |
| God Rest You Merry: "part P1 (Soprano Contralto), measure 1 has 8 ticks but needs 32" | synthetic shared-staff file, same message; accepted once `implicit="yes"` is added | Bella Ciao, Danse Villageoise, Greensleeves and 47 Lieder files: a short unmarked first measure | Not changed; needs an owner decision (D-052 item 3). |
| Good King Wenceslas: lyric number "part1verse" | unit tests | the message cuts the number to 10 characters, so "part1verse" is the start of a longer token, for example "part1verse1" | `part<N>verse<M>` is read as verse M (D-051). The real token is unconfirmed. |

## 6. Unmarked-pickup inference (D-045 amendment 2), measured 2026-11-18

Same corpus, same files, unmodified. "HEAD" is the commit before this work (`d1c2f1d`), "D-052" is the state
after the previous step, "now" includes the inference.

| Corpus | Files | OK at HEAD | OK after D-052 | OK now | Files read with an inferred pickup | Regressions |
|---|---|---|---|---|---|---|
| Bach_JS (7 selected) | 7 | 6 | 7 | 7 | 0 | 0 |
| MuseTrainer | 69 | 33 | 35 | 35 | 0 | 0 |
| OpenScore Lieder `.mxl` | 1462 | 606 | 606 | 627 | 21 | 0 |

No file that was accepted before changed its note count.

### Lieder files with a short unmarked first measure

47 files failed on one. In each, every part of the file was checked against the conditions of D-045 amendment 2
with a separate script (`cond.py`, reading the XML directly, not the importer):

| Result | Files | Reason |
|---|---|---|
| Accepted, inferred pickup | 21 | All conditions hold in every part. The first and the last measure of every part add up to exactly one bar. In 20 of them no other measure is irregular; in one (Der Spinnerin Nachtlied) measure 9 is a short bar closed by a backward repeat that completes the pickup, which D-052 accepts. |
| Rejected, other measure wrong | 5 | The first and last measures add up, but a middle measure has the wrong length (Das Liedchen von der Ruhe, Fruehlingslied from Op.4, Der Jaeger, Fruehlingslied from the 12 Deutsche und Italiaenische Romantische Gesaenge, Der Saenger geht). The arithmetic alone is not enough, as required. |
| Rejected, final measure does not complete it | 21 | Nothing in the file shows a pickup (for example Vaters Klage, Auf einer Wanderung). |

The 26 files whose first and final measures complete one another by arithmetic are therefore 21 accepted and 5 rejected.

### Audit of the 13 shared-staff files (2026-11-18)

In 13 of the 21 accepted Lieder files, at least one voice part of a piano staff has its first or last measure filled
by D-044 (an unresolved span or an implied rest) instead of written notes. The question was whether that fill
affects the pickup sum or hides a voice-alignment error. Each file was read directly from its MusicXML (all parts,
all staves, all voices, `<backup>`, `<forward>`, hidden rests, barlines) with `audit.py` and `audit2.py` in
the same external corpus directory, and compared with the importer's own first and last measures for all 120 score
parts (`dump13.json`). The source files were not modified.

**Findings that hold for all 13 files**

- In the first and the last measure of every source part, every voice (hidden rests counted as covering their time) starts at tick 0, is contiguous with no gap or overlap, and ends at the same tick as the other voices of its staff and as the other staff of the part. No measure there has a `<forward>` or a cue note. One grace note exists (Das ist ein Floeten und Geigen, last measure, piano staff 1, a slashed D4 eighth with no `<duration>`); under D-046 it is left out and counted, and it takes no time, so it cannot change a sum.
- For every part, first measure + last measure equals the bar exactly (for example 2 + 6 = 8, 6 + 12 = 18, 1 + 5 = 6), computed from written voices alone. Every staff has a written voice (usually voice 1 or 5) that covers the whole of both measures.
- The importer's first and last measure length equals the source measure length in all 120 score parts. A filled voice part therefore gets exactly the length of a voice that the file writes, and the fill never lengthens or shortens a measure.
- The last measure of every file ends with a `light-heavy` barline, so it is the end of the piece, not a fragment.
- The fill only appears because an extra voice (voice 2 or 6) exists in some measures of the staff but not in the first or last one. Where the sibling voice sings a note the span is unresolved ("?", not played); where every written voice of the staff writes a visible rest, or a hidden rest, it is an implied rest. Both follow D-044, and neither is counted as music.
- The extra voices in the first measure never sound anything the file does not write, and no note is moved: written notes keep their ticks.
- Two shared-staff tests (`unmarkedPickup.test.ts`) pin this: a staff whose sibling voice makes the last measure a full bar, or does not complete the first measure, is refused. *(Amendment 3, 2026-11-23: a staff whose last measure is a complete bar is no longer refused when every part agrees on the first measure; see section 7. The other refusal stands.)*

**Classification**

1. Confirmed safe (7): the pickup sum is supported by written voices in every staff, and no other measure of the file has a voice that is shorter than the staff or a `<forward>`.
2. Safe with a documented limitation (6): the pickup sum is equally supported, but elsewhere in the file one voice starts after a `<forward>` or is shorter than the staff, so D-044 fills those measures and marks them. That is existing, flagged D-044 behaviour (the part is shown as "incomplete"), and it does not touch the first or the last measure.
3. Ambiguous and should stay rejected (0).

| File (OpenScore Lieder path under `scores/`) | Class | Evidence and limitation |
|---|---|---|
| Reichardt, 12 Gesaenge Op.3, 12 Duettino | 1 | 3 source parts, bar 12, 6 + 6. Staff 1 voice 2 has no writing in either measure (voice 1 sings 6 and 6) so it is unresolved; staff 2 voice 6 is an implied rest in measure 1, because voice 5 writes only visible rests (4 + 2), and unresolved in the last. 14 hidden rests elsewhere, all rests. |
| Reichardt, 6 Lieder von Novalis Op.4, 5 Noch ein Bergmannslied | 1 | Bar 8, 2 + 6. Voice 6 appears only in the last measure; in measure 1 it is unresolved against voice 5's written note (2). |
| Reichardt, 12 Gesaenge Op.3, 11 An Maria | 1 | Bar 16, 6 + 10. Staff 2 voice 6: implied rest in measure 1 (voice 5 writes 4 + 2 rests); in the last, unresolved over voice 5's notes and implied over its rest. The 5-tick span is held as 4 + 1. |
| Brahms, 5 Poems Op.19, 2 Scheiden und Meiden | 2 | Bar 6, 2 + 4. Staff 1 voice 2 is unresolved in the last measure (voice 1 sings 4). Measure 20 has voice 2 writing 4 of 6 ticks. |
| Schubert, Himmelsfunken D.651 | 2 | Bar 12, 4 + 8. Both extra voices (staff 1 voice 2, staff 2 voice 6) write nothing in the first or last measure, so their pickup flag rests wholly on the written sibling voices (4 and 8 each), not on their own notes. Measures 5, 24 and 25 have a voice that starts after a `<forward>` or ends early. |
| Cornelius, 6 Lieder Op.1, 4 Schmetterling | 2 | Bar 8, 2 + 6. In the last measure the second voices write a hidden rest (ticks 4 to 6) over the first voices' visible rest, which is an implied rest. Measures 8, 14, 16, 17 have short or late voices (one with a `<forward>`). |
| Reichardt, 6 Lieder von Novalis Op.4, 4 Bergmannslied | 1 | Bar 8, 2 + 6. Voice 6 unresolved in both measures (voice 5 writes 2 and 3 x 2). One hidden rest elsewhere. |
| Reichardt, 12 Deutsche und Italiaenische Romantische Gesaenge, 11 Aus Tiecks Genoveva | 1 | Bar 12, 4 + 8. Extra voices unresolved only in the last measure (sibling voices write 8). 4 hidden rests elsewhere. |
| Brahms, 8 Lieder und Gesaenge Op.57, 5 In meiner Naechte Sehnen | 1 | Bar 12, 2 + 10. Staff 2 voice 6 is unresolved against voice 5's notes (2; 6 + 4); staff 1 voice 2 writes the same notes as voice 1 in the last. 6 hidden rests elsewhere. |
| Brahms, 5 Poems Op.19, 3 In der Ferne | 1 | Bar 18, 6 + 12. Staff 2 voice 6 is a written rest in measure 1 and unresolved against voice 5's note (12) in the last. |
| Brahms, 5 Poems Op.19, 1 Der Kuss | 2 | Bar 6, 2 + 4. Extra voices unresolved against written siblings. Measures 16 and 34 have a short voice or a `<forward>`. |
| Schumann, Dichterliebe Op.48, 9 Das ist ein Floeten und Geigen | 2 | Bar 6, 2 + 4. Staff 2 voice 6 unresolved in the last measure. Measure 81 has voice 6 starting after a `<forward>`. |
| Franz, 6 Gesaenge Op.14, 2 Lenz | 2 | Bar 6, 1 + 5. Staff 1 voice 2 unresolved in the last measure (voice 1 writes 3 + 2). Measure 14 has voices starting after `<forward>` elements. |

**Remaining uncertainty.** A pickup is an inference in every file: nothing writes `implicit="yes"`. The evidence is
exact arithmetic plus a final barline, not the file's statement, which is why the notice is shown. For a filled voice
the file does not say whether it rests or doubles its sibling in the first measure (D-044); that is unchanged and
does not change any sum. Actual playback of these files by ear was not heard. No importer behaviour was changed
for this audit.

### MuseTrainer and other files

| File | Result | Why |
|---|---|---|
| Bella Ciao | still rejected | First measure 4 of 8 ticks; the last measure is a full 8 ticks, so nothing completes it. |
| Danse villageoise, Greensleeves, Nocturne Op.9 No.2 (easy), Waltz in A minor | still rejected | Same: the last measure is a full bar. |
| Bella Ciao (La Casa de Papel) | still rejected | A pickup is marked in measure 0 and a later measure states a time signature. |
| Chopin Nocturne Op.9 No.2, Turkish March | still rejected | Another measure is the wrong length, and the part has other implicit measures or time signatures. |
| B097, Fuer Elise (both) | accepted, unchanged | Explicit pickups (D-052 fixes). No inference was used. |
| B001, B002, B003, B010, B077, B203, Carol, Lacrimosa, Cello Suite 1, Mozart Requiem, Lieder Op.52/8 | accepted, unchanged | Explicit pickups or a full-length first measure. No inference was used. |

Remaining bar-length rejections in the Lieder corpus: 68 (89 before this work). 15 have a full-length first
measure (the failure is elsewhere). 53 have a short first measure: 16 fail only because the final measure does
not complete it, 5 only because another measure has the wrong length, 2 for both reasons, and 30 have a marked
pickup elsewhere or a later time-signature statement, where the inference is refused by design.

### Browser (headless Chromium, built app)

Die Wiese and Schmetterling (an inferred pickup, the second with voice-fill parts) load, show exactly one pickup
notice, and start playback (23 and 16 oscillator starts in 1.5 s). The files of section 4 that were accepted before still load, with no pickup notice.
Bella Ciao and Das Liedchen von der Ruhe are refused with the bar-length message. No page errors, no network request left the origin.
Audio output itself was not heard.

## 7. Unmarked pickup before a complete final bar and whole-measure rests (D-045 amendment 3, D-069), measured 2026-11-23

Same 1,538 files (7 Bach chorales, 69 MuseTrainer, 1,462 OpenScore Lieder), unmodified, imported through
`runImportPipeline` before (origin/main `597bea1`) and after the change.

| | Before | After |
|---|---|---|
| Files imported | 669 | 708 |
| Files read with an inferred pickup | 21 (amendment 2) | 38 (21 amendment 2, 17 amendment 3) |
| Files with a whole-measure rest read by D-069 | 0 | 22 |
| Files that imported before and fail now | | 0 |
| Files that imported before and changed (notes, rests, durations, pitches) | | 0 |

- 17 files whose measure 1 was short and unmarked, with a complete final bar, now import (they failed with
  `MEASURE_DURATION_MISMATCH`). 12 files that fail at measure 1 still do (the final bar is neither complete nor
  completing, or a condition of amendment 2 does not hold, or the parts disagree).
- 28 files failed on a typeless rest. 21 now import; 5 still fail with `MEASURE_DURATION_MISMATCH` (one of them
  with the new whole-measure rest message: a `measure="yes"` rest of 33 ticks in a 48-tick bar) and 2 with
  `DURATION_UNKNOWN_TYPE` on a note type (64th, breve) that is not supported. One further file, which failed on a
  voice structure error in the whole-score read, now imports through the choir-part retry (D-047).
- The check compared a hash of every event's kind, length and pitch, so "unchanged" means identical events.
