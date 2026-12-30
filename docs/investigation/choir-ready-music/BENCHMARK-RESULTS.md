# Benchmark results

Part of the [choir-ready music investigation](MASTER-INVESTIGATION-REPORT.md). Read-only: no production code was changed and no score or image left the machine where it was processed.

**Evidence labels.** **Observed** = measured in this investigation. **Documented** = taken from a source, with a URL. **Inference** = reasoned from Observed facts and not tested directly. **Untested** = not done.

**Where the raw data is.** The raw outputs come from local benchmark runs that are not committed to this repository (they include private hymn files). Everything cited below is reproduced from those runs as numbers, with no private file names, titles, lyrics or notes. Private hymns appear only as "private hymn A" to "private hymn Q".

**Code under test.** `main` at commit `1abb916` (merge of PR #18). The OMR sheets are called Sheet A to Sheet I. They are not private hymns (see section 6).

---

## 1. Baseline of the current code (Observed)

Run in a detached worktree after a frozen-lockfile install. Node 22, pnpm 12, vitest 5.1, TypeScript 6.0, Vite 8.3.

| Check | Result | Time |
|---|---|---|
| `tsc -b` | exit 0 | 11.3 s |
| `pnpm run lint` | exit 0 | 14.0 s |
| `vitest run` (no corpus variables set) | **169 test files passed, 6 skipped (175). 2 816 tests passed, 0 failed, 156 skipped (2 972)** | 72 s |
| `pnpm run build` | exit 0. Main chunk 442.94 kB (138.87 kB gzip). `parseMusicXml` chunk 27.92 kB. `StaffView` chunk 36.57 kB | 11.8 s |

* The 156 skipped tests are the ones that need an external score corpus (environment variables). They were not run here. An earlier full-corpus run at commit `38f6df9` is recorded as 2 840 passed, 0 failed, 2 skipped (Documented in the project's earlier baseline note; not re-run). The no-corpus run at `38f6df9` had the same 156 skipped, so the suite grew by 130 tests since.
* The model design stream counted 173 test files by directory scan; the test runner counted 175 files (169 passed, 6 skipped). The runner's count is used in this report (Inference for the 2-file gap: files outside `__tests__` folders).

## 2. MusicXML and MXL reliability

### 2.1 Note-exact agreement with an independent reader (Observed)

A separate Python reader of the source XML (no shared code) was compared note by note with the model that Clef2Do builds. Fields: part, voice, onset, duration, pitches including chord tones, tie flags, lyric text (after whitespace and elision normalisation). Cue and grace notes were excluded on both sides.

| Files imported by Clef2Do | Notes compared | Missing from model | Extra in model |
|---|---|---|---|
| 178 (library, samples, W3C suite, other test files, 19 private hymns) | **14 473** | **0** | **0** |

* For every file the importer accepts, pitch, rhythm, voice split, lyrics and ties (as `<tie>` states them) matched. No case was found where Clef2Do changed pitch, rhythm, voice or lyric of an accepted file against a source it understood.
* Limit: both readers define measure length as the longest voice extent, and neither reads the notation-only `<tied>` element (defect D1 below).

### 2.2 MuseScore 4.4.4 as a differential reference (Observed)

MuseScore Studio 4.4.4 ran headless (Linux, offscreen) as a development tool only. 233 files were re-exported through it and compared with the source, with onsets taken inside the measure.

| Result | Files |
|---|---|
| Input files | 233 |
| MuseScore failed (exit 40, no output) | 2 |
| Converted | 231 |
| **Identical in every note (14 999 matched notes)** | **205** |
| Different | 26 |

The 26 differences by cause:

| Cause | Files |
|---|---|
| Clef2Do defect: notation-only ties (`<tied>` without `<tie>`) | 4 (three W3C suite files and private hymn L) |
| Ambiguous source (tie with no end, nested tuplets whose `<duration>` disagrees with the written type, tie flags on chord tones that do not pair by pitch in private hymns P and Q and their corrected copies, one invalid-by-design suite file) | 7 |
| MuseScore import change (it applies `<octave-shift>` to pitches that the schema says are already true pitch; Clef2Do's reading is the documented one) | 2 (plus one octave difference inside private hymn L, already counted above) |
| Files that Clef2Do rejects and MuseScore reads, often by changing the music (for example three parts become one) | 13 |

* All 9 library files, both built-in samples and private hymns A to K and M to O were identical.
* **MuseScore is a second opinion, not an oracle (Observed on 54 crafted fixtures).** Re-export silently dropped a fifth voice, turned an unpitched note into a pitched E4, equalised the lengths of chord tones, moved a lyric from a chord tone onto the first note, inserted rests for `<forward>`, recomputed durations from the written type, and changed the navigation encoding. Used as a pre-processor it would drop, invent or re-time music, which the project rules forbid. It stays a dev-time comparison tool (see TECHNOLOGY-DECISIONS).
* Speed: median 1.15 s per file, maximum 17.4 s; peak memory median 115 MB, maximum 212 MB. Clef2Do imports the same files in a median 14 ms in Node and a median 564 ms end to end in Chromium (n = 160).
* Limits: MuseScore 4.4.4 is not the newest release (newer builds need a newer glibc than the test host has). The comparator treats grace and cue notes as out of scope, compares notes only (not rests, key, time or navigation), and uses MuseScore only on Linux. Windows use is Documented (command-line options) and Untested.

### 2.3 Container, encoding, detection and schema (Observed)

| Area | Result |
|---|---|
| MXL containers | 89 crafted container, encoding and XXE fixtures, run in Node (happy-dom) and in headless Chromium 151. Standard archives, a rootfile in a subfolder, several rootfiles, data-descriptor zips and stored or deflated entries import. ZIP64, encryption and Deflate64/bzip2/LZMA are refused with a clear code |
| MuseScore's own `.mxl` | imports in Chromium |
| XML detection | `score-partwise` accepted. `score-timewise` rejected with its own code. `opus` documents rejected with the generic "not MusicXML" message |
| Schema (MusicXML 4.0 XSD, `xmllint`) | library 9 of 9 valid; samples 2 of 2; W3C suite 181 of 184 (the 3 invalid are the suite's own invalid cases); other test files 12 of 19; private hymns 17 of 19 (hymn P and its corrected copy have a `<midi-instrument>` where the schema expects `part-name`) |
| Importer against validity | accepts 6 schema-invalid files (it reads by element name) and rejects 48 schema-valid files for features it does not model |
| Rejection reasons for those 48 | `UNSUPPORTED_NOTATION` 17, `SCORE_BUILD_ERROR` 8 (no `<divisions>`), `TIME_SIG_INVALID` 8, `UNSUPPORTED_CHORD` 5, `DURATION_UNKNOWN_TYPE` 4, `UNSUPPORTED_VOICE_STRUCTURE` 4, `XML_NOT_MUSICXML` 1, `MEASURE_DURATION_MISMATCH` 1 |

Inference: schema validation should be a diagnostic in tests and tools, not a gate in the practice path, because it would reject hymn P, which imports correctly.

### 2.4 Cross-staff writing (Observed)

* Scan of 2 594 unique documents from several corpora: 698 have at least one measure in which one voice id is written on two staves, mostly keyboard music (671 in a lieder set). Only 4 documents have a chord whose tones sit on different staves.
* Importer on 87 sampled cross-staff documents (all 27 non-lieder cross-staff documents plus 60 seeded random lieder): **83 rejected, 4 imported** (95.4 %). The 83 rejections: 77 `UNSUPPORTED_VOICE_STRUCTURE` and 2 `UNSUPPORTED_CHORD` for the staff rule (79 for cross-staff reasons), 1 `UNSUPPORTED_CHORD` for a chord tone that follows no note, and 3 `UNSUPPORTED_NOTATION` for unrelated reasons. The sample is weighted towards keyboard music, so 95 % is not a rate for choir hymns.
* The **whole file** is refused, not the measure. A MuseScore round trip does not fix it: the file fails again with another code.
* Crafted minimal cases: a chord whose second tone is on the other staff is rejected (`UNSUPPORTED_CHORD`); a voice that moves staff mid-bar is rejected (`UNSUPPORTED_VOICE_STRUCTURE`); ordinary piano writing with the same voice id on both staves at the same time imports as two parts.
* The owner's cross-staff carol file (private hymn X) was **not present** in the test environment. Its behaviour is Inference only (see OPEN-QUESTIONS-AND-BLOCKERS).

### 2.5 Defects found

Severity is the investigator's estimate. All are reproducible with a crafted fixture in the local runs; none was fixed.

| # | Defect | Severity |
|---|---|---|
| D1 | `<tied>`-only ties are ignored: no tie arc is drawn and the note is struck twice. Silent. Affects 2 of 19 private hymns (G: 3 notes; L: 36 notes) | Medium |
| D2 | CRC-32 of a ZIP entry is never checked; a damaged stored entry can import as different music | Low to medium |
| D3 | Plain `.musicxml` and `.xml` files are decoded as UTF-8 whatever they declare, so a Latin-1 file gets a silent replacement character in lyrics; the `.mxl` path honours the declaration | Medium |
| D4 | A cross-staff chord or voice rejects the whole file (section 2.4) | High for keyboard accompaniments, none for plain SATB |
| D5 | Additive meters (3+2/8) rejected as `TIME_SIG_INVALID` with a "value (null)" message | Low to medium |
| D6 | `breve`, 64th and shorter, and `maxima` rejected as `DURATION_UNKNOWN_TYPE` | Low |
| D7 | Tempo, dynamics, slurs, articulations and octave shifts dropped without any notice (grace, cue and tuplet drops do have one). Conflicts with "never silently discard unsupported content" | Low now |
| D8 | A 50 KB archive can expand to a valid 49 MB document: about 4 s and +450 MB resident memory in desktop Chromium. A phone may kill the tab (Untested) | Medium |
| D9 | A 27-part, 3 902-note arrangement (private hymn L) takes 12.5 s to load in headless desktop Chromium. Others under 1.3 s. Mobile Untested | Medium |
| D10 | `score-timewise` rejected; `opus` reported only as "not a MusicXML score" | Low |
| D11 | Rootfile `media-type` ignored | Low |
| D12 | Error-code comment says 23 codes (24 exist); `PARSER_NOT_IMPLEMENTED` is never thrown | Trivial |
| D13 | The unit-test DOM (happy-dom) differs from Chromium for XML (processing instructions, DTD subsets, UTF-16): 7 of 89 crafted cases and 1 of 214 corpus files | Low |
| D14 | Lyric text keeps leading and trailing spaces in the model; whether the view trims them is Untested | Cosmetic |

Silent drops that can change musical meaning, in order of concern: notation-only ties (D1); tempo, dynamics, slurs, articulations and octave shifts (D7); cue notes becoming rests (counted and shown; private hymn L loses 372 and hymn G 11 notes this way, and whether these carry another verse or part is an owner decision); tuplet ratio not stored, so a wrong `<duration>` keeps its wrong length.

### 2.6 Security and resource checks (Observed, Chromium)

* XXE and external DTD fetches: 0 external requests (canary server never contacted). Entity-expansion bombs are refused in 71 ms.
* Path-traversal names never reach a file system (the reader only normalises path text).
* The 50 MB expansion cap holds even when a ZIP header lies. D8 above is the resource cost of the cap, not a bypass.
* Mobile browsers, Firefox and Safari: Untested.

### 2.7 Capability notes that matter for choirs (Observed)

* Sol-fa: chromatic syllables exist only for `de ri me fi se le moh loh toh`. Any other alteration is shown by pitch name with the status text "Not yet supported". Minor keys are Do-based on the minor tonic in the compact style. Quarter-tone alterations report "unsupported: microtonal".
* The score's own tempo is not read (documented as a decision). Playback tempo is a user setting.
* The model has no field for tempo, dynamics, slurs, articulations, ornaments, grace notes, tuplet ratio, chord symbols or octave shifts.

---

## 3. OMR benchmark: Audiveris, homr, oemer

### 3.1 Setup (Observed)

* **Sheets.** 9 sheets (A to I) engraved by verovio from known MusicXML, so ground truth is exact.
  * A and B: the two built-in samples (SATB closed score).
  * C: SATB closed score, 3 voices, tie, accidental (a test fixture).
  * D: melody plus piano on a grand staff. F: piano hymn. E: melody with lyrics, ties, multipage, A5. G: SATB open score (4 staves), 6/8, four flats, multipage. I: chords, ties, 6/8, multipage, A5. (D to G and I are files shipped in the public library.)
  * H: synthetic meter and key change, ties, accidental, two verses.
* **Variants.** `pdf` (vector), `png` (300 dpi), `scanpdf` (simulated 200 dpi grey scan in a PDF), `scanjpg` (the same as JPEG), `photo` (simulated phone photo: mild keystone, rotation, lighting gradient, shadow), `photohard` (harsher). **All degradations are simulated by a script. There are no real phone photos and no real scans.**
* **Coverage.** Multipage sheets E, G and I exist only as `pdf` and `scanpdf`. Audiveris and homr ran on all 42 cells. oemer ran on 8 cells (about 4 minutes per page).
* **Engines.** Audiveris 5.11.0 (JVM), homr (Python, CPU), oemer (Python, CPU).
* **Metric.** Per ground-truth line (part, staff, voice) the engine line with the longest common subsequence is chosen. *pitch+dur* is the share of ground-truth notes in that subsequence on (step, alter, octave, duration). *Practice-ready* is a strict flag: every line at least 99 % in pitch+dur and position, extra notes at most 1 %, correct start key and time, correct key/time changes, every line separable, same measure count. **It excludes lyrics.**
* **Host.** 8 vCPU, 30 GB RAM, Linux. The owner's machine (Windows 10, older laptop, 8 GB RAM) was not used.

### 3.2 Headline accuracy (Observed)

Note-weighted pitch+dur % over the cells that produced output. Clean = pdf, png, scanpdf, scanjpg (30 cells).

| Engine | Clean (30 cells) | Clean practice-ready | Simulated photo (6 cells) | Photo practice-ready | Harsh simulated photo (6 cells) |
|---|---|---|---|---|---|
| homr | **98.3 %** (macro 98.5 %) | **16 of 30** | **98.3 %** | 3 of 6 | 36.4 %, 479 extra notes, 0 ready |
| Audiveris | 84.8 % (macro 88.2 %) | 2 of 30 | 31.1 % over 5 cells (C failed); 19.4 % if the failed cell counts as 0 | 0 of 5 | **no output on any of 6** |
| oemer | 58.5 % over the 4 clean cells that produced output (D, F, H failed) | 0 of 4 | 54.3 % (1 cell) | 0 of 1 | not run |

### 3.3 Accuracy by sheet and variant (Observed)

pitch+dur %. `*` = practice-ready (strict, no lyrics). `-` = not run. `none` = run, engine wrote no output.

**homr**

| Sheet | pdf | png | scanpdf | scanjpg | photo | photohard |
|---|---|---|---|---|---|---|
| A | 100.0* | 100.0* | 100.0* | 100.0* | 100.0* | 29.4 |
| B | 94.1 | 94.1 | 94.1 | 94.1 | 94.1 | 36.8 |
| C | 98.3 | 98.3 | 98.3 | 98.3 | 97.9 | 34.7 |
| D | 100.0* | 100.0* | 100.0* | 100.0* | 100.0* | 37.0 |
| E | 100.0* | - | 100.0* | - | - | - |
| F | 100.0* | 100.0* | 100.0* | 100.0* | 100.0* | 48.0 |
| G | 100.0* | - | 100.0* | - | - | - |
| H | 98.1 | 98.1 | 98.1 | 98.1 | 98.1 | 37.1 |
| I | 96.3 | - | 96.3 | - | - | - |

**Audiveris 5.11.0**

| Sheet | pdf | png | scanpdf | scanjpg | photo | photohard |
|---|---|---|---|---|---|---|
| A | 80.4 | 82.6 | 81.5 | 77.2 | 30.4 | none |
| B | 92.7 | 86.8 | 94.1 | 94.1 | 29.4 | none |
| C | 90.0 | 91.6 | 91.2 | 89.1 | none | none |
| D | 94.4 | 100.0* | 100.0* | 96.3 | 33.3 | none |
| E | 98.8 | - | 40.4 | - | - | - |
| F | 92.2 | 92.2 | 87.0 | 80.5 | 36.4 | none |
| G | 97.5 | - | 77.8 | - | - | - |
| H | 97.1 | 98.1 | 98.1 | 90.5 | 27.6 | none |
| I | 93.7 | - | 61.0 | - | - | - |

**oemer**

| Sheet | png | scanjpg | photo |
|---|---|---|---|
| A | 30.4 | 64.1 | 54.4 |
| B | 33.8 | - | - |
| C | 74.1 | - | - |
| D, F, H | none (exit 1) | - | - |

Notes (all Observed):
* homr gives the same pitch+dur on all four clean variants for every sheet, to the decimal. Inference: it does its own staff finding and deskew, and the simulated scan and mild photo are inside its tolerance. This also suggests the simulated photo is mild.
* Audiveris loses most on scans of multipage or dense sheets (E scanpdf 40.4 %, I scanpdf 61.0 %, G scanpdf 77.8 %), and on the simulated photo (27.6 % to 36.4 %).
* Audiveris splits a two-voice staff into two parts, so it often reports more parts than the ground truth (A: 4 against 2; E scanpdf: 7 against 1). This is one reason its ready count is low.
* oemer fails on D, F and H with a clustering error from scikit-learn (one-system sheets, Observed for D and F).
* Clef2Do's importer accepted 29 of 35 Audiveris outputs and rejected 6 (empty measure; a `<backup>` in a one-voice part, three times; duration 0, twice). It accepted all 9 ground-truth files. homr and oemer outputs were not run through the importer.

### 3.4 Lyrics (Observed)

| Engine | Lyrics |
|---|---|
| homr | writes none (0 of 2 886 lyric slots on clean cells) |
| oemer | writes none |
| Audiveris | syllables matched (OCR-folded) over ground-truth syllables, lyric sheets only: pdf 1 454 of 1 958 (74.3 %); scanpdf 1 244 of 1 958 (63.5 %); png 194 of 232 (83.6 %); scanjpg 182 of 232 (78.4 %) |

The stricter per-note slot metric is lower (for example sheet G pdf 166 of 376 slots). Lyrics are not part of the practice-ready flag.

### 3.5 Time and memory (Observed, 8 vCPU / 30 GB host)

| Engine | Runs | Failed | Wall median / max | Peak resident memory median / max | CPU-seconds per input |
|---|---|---|---|---|---|
| Audiveris (heap 8 GB, 8 cores) | 42 | 7 (sheet C photo, and all 6 photohard) | 25.6 s / 102.8 s | 726 MB / 1 329 MB | about 25 to 134 |
| homr | 42 | 0 | 12.7 s / 66.9 s | 1 576 MB / 2 224 MB | about 40 to 205 |
| oemer | 8 | 3 | 252.6 s / 276.8 s | about 6 000 MB | about 890 to 960 |

One-page sheets took 11 to 14 s (homr) and 23 to 32 s (Audiveris); the largest multipage sheet took 96 s with Audiveris and 63 s with homr.

### 3.6 Audiveris heap size (Observed)

Runs on 4 cores with heap 2 GB, 4 GB and 8 GB over the 18 cells {pdf, scanpdf} x {A to I}; a further run with heap 1 GB, 768 MB, 512 MB and 384 MB on sheets G and I (scanpdf).

| Heap | Cells | Failures | Out-of-memory | Wall median / max | Peak resident median / max | Mean pitch+dur over the 18 cells |
|---|---|---|---|---|---|---|
| 8 GB, 8 cores (base run) | 18 | 0 | 0 | not separated | not separated | 87.11 % |
| 2 GB | 18 | 0 | 0 | 15.8 s / 60.5 s | 775 MB / 936 MB | 87.06 % |
| 4 GB | 18 | 0 | 0 | 14.9 s / 57.4 s | 768 MB / 1 051 MB | 87.11 % |
| 8 GB | 18 | 0 | 0 | 14.8 s / 59.2 s | 755 MB / 1 174 MB | 87.10 % |
| 1 GB, 768 MB, 512 MB | 4 runs on G and I | 0 | 0 | 47 to 60 s | 858 to 921 MB | sheet I scanpdf 60.3 % (G not rescored) |
| 384 MB | 1 | 1 | 0 | n/a | n/a | n/a |

* No heap setting from 512 MB to 8 GB changed accuracy by more than 0.7 points on any cell, and none ran out of memory. Resident memory stayed between about 630 MB and 1 330 MB across all Audiveris runs.
* **The 384 MB failure is not a memory result.** The harness always passes an initial heap of 512 MB, so a 384 MB maximum was rejected at JVM start. The lowest working heap was not found; below 512 MB is Untested.
* Audiveris is not fully deterministic: the same input gave 97.5 % and 98.0 % (sheet G pdf) and 93.0 % to 94.4 % (sheet I pdf) when only heap or core count changed.
* Inference: a 2 GB heap is enough for these sheets and is the first setting to try on an 8 GB machine. Untested on Windows.

### 3.7 Error overlap between homr and Audiveris (Observed, read-only analysis of stored per-note results)

Vector PDF, 9 sheets, 1 875 ground-truth notes:

| | Notes |
|---|---|
| Both right | 1 749 |
| Both wrong | 15 |
| homr wrong, Audiveris right | 17 |
| Audiveris wrong, homr right | 94 |

* 15 of homr's 32 errors (47 %) are also Audiveris errors; 15 of Audiveris's 109 (14 %) are also homr errors.
* Some misses are shared: the same 4 notes of sheet B are missed by both engines on every clean variant. The cause was not inspected (Untested).
* Consequence (Inference): agreement between the two engines is weak evidence of correctness, and disagreement is a useful trigger for review. Voting rules were not tested.
* "Wrong" means "not matched", which includes spelling differences.

### 3.8 PlayScore 2 and ScanScore (Documented vendor claims only; Untested)

No product was installed or run. These are claims from the vendors' own pages, fetched during the investigation.

* **PlayScore 2** (https://www.playscore.co/ and https://www.playscore.co/faq/): claims it reads SATB vocal scores, lyrics and dynamics; exports MusicXML and MIDI; works on iPhone, iPad, Android and Windows (separate store apps with subscriptions; price shown only inside the store); "operates entirely on your device". Its FAQ states that exported MusicXML and MIDI are for non-commercial use only. No accuracy figure was found.
* **ScanScore** (https://scan-score.com/en/ and https://scan-score.com/en/faq/): desktop software for Windows 10 or later and macOS; reads printed scores, PDFs and photos; reads lyrics and chords; does not read handwritten music. Listed prices: lifetime licence $49 (Melody, 1 staff per system), $129 (Ensemble, up to 4 instruments per system), $249 (Professional); one-year licences from $19.
* Accuracy, speed, memory and Windows behaviour of both are Untested.

### 3.9 Limits of the OMR benchmark

1. Simulated degradations only; no real phone photos or scans.
2. Nine sheets, one engraving engine (verovio), no handwriting.
3. One run per cell; small differences are not significant.
4. Linux host with 30 GB RAM, not the owner's Windows machine. Memory figures transfer better than timing.
5. Practice-ready excludes lyrics.
6. No sol-fa-notation sheets were tested; all sheets are staff notation.

---

## 4. Local vision-language model experiment (Observed, one test)

A general vision-language model (Qwen2-VL-2B-Instruct, Apache-2.0, bf16, CPU, 8 threads) was asked for the soprano notes of bar 1 of Sheet A, given the clef, key and time. Ground truth: B4, B4, C5, B4 (quarter notes).

| Input | Time | First notes returned | Correct |
|---|---|---|---|
| Full page, half size | 738 s | B4, C3, D3, E3, F3, G3, A3, B4 ... (looping) | 1 of 4 |
| Top system crop | 437 s | B4, C3, D3, E3, F3, G3, A3, B3 | 1 of 4 |

Verdict: failed. The answer is an ascending scale in the wrong octave, and the one matching note is probably copied from the prompt's format example (Inference; a run without the example was not done). Consistent with Documented results: in the MusiXQA benchmark (arXiv 2506.23009) zero-shot GPT-4o scored 4.0 % and Phi-3-Vision 0.4 % on per-bar note reading, while a model fine-tuned for notation scored 68.4 %. No published evaluation was found for Qwen2.5-VL, Llama 3.2 Vision, Pixtral, Florence-2 or SmolVLM on notation (Untested). No cloud AI service was called and no key was used.
