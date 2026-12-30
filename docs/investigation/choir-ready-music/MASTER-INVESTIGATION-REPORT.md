# Choir-ready music: master technical investigation

**Status:** read-only investigation, proposal only. No production code was changed, nothing was merged or deployed, and no cloud AI service was called. Code under test: `main` at commit `1abb916` (merge of PR #18), clean working tree.

**Companion documents (same folder):**
[BENCHMARK-RESULTS](BENCHMARK-RESULTS.md), [TECHNOLOGY-DECISIONS](TECHNOLOGY-DECISIONS.md), [CANONICAL-SCORE-ARCHITECTURE](CANONICAL-SCORE-ARCHITECTURE.md), [IMPLEMENTATION-ROADMAP](IMPLEMENTATION-ROADMAP.md), [OPEN-QUESTIONS-AND-BLOCKERS](OPEN-QUESTIONS-AND-BLOCKERS.md).

**Evidence labels.** Every claim in these documents is one of: **Observed** (measured or read in code during the investigation), **Documented** (from a cited source or licence text), **Inference** (reasoned from observations, not tested), **Untested** (not done). Where a statement carries no label in a table row, the table or section heading gives the label.

**Privacy of this document.** The owner's private hymns were read only on the local machine. They appear here only as "private hymn A" to "private hymn Q" (and "X" for one file that was not available). The raw data of the local benchmark runs is not committed. No private file name, title, lyric or note data is in these documents.

## 1. Purpose and scope

Clef2Do is a browser-based, offline-capable practice tool for choir singers. The question: **what is needed so that a choir can rely on the music that reaches each singer's part, from MusicXML today and from PDF or photographs later?**

Three streams:

1. **Current-state audit.** How reliable are the MusicXML, MXL and XML readers, what do they silently drop, and can MuseScore serve as a reference?
2. **OMR benchmark.** How accurate, fast and heavy are Audiveris, homr and oemer on a controlled set of sheets, including simulated scans and photos?
3. **Design.** A canonical score model, AI-assisted verification that cannot change music silently, privacy, licensing, and the missing tests.

## 2. Executive summary

**Current reader (Observed).**

* Baseline at `1abb916`: type-check and lint pass; **169 test files passed and 6 skipped (175); 2 816 tests passed, 0 failed, 156 skipped (2 972)**; build passes (main chunk 442.94 kB, 138.87 kB gzip). The 156 skipped tests need an external corpus and were not run.
* **Note-exact agreement: 14 473 notes in 178 accepted files, 0 missing and 0 extra** against an independent reader (pitch, rhythm, voice, ties as `<tie>` states them, lyrics). The reader's defects are about what it rejects or ignores, not about corrupting accepted notes.
* **MuseScore 4.4.4 differential:** 233 files, 231 converted, **205 identical in every note (14 999 notes)**, 26 different. Of the 26: 4 are a Clef2Do defect (notation-only ties), 7 are ambiguous sources, 2 are MuseScore changing the music (octave shifts), 13 are files Clef2Do rejects. No case was found where Clef2Do changed the music of a file it understood. MuseScore also drops, invents and re-times music on crafted cases, so it is a second opinion, not an oracle.
* **Cross-staff writing:** 83 of 87 sampled cross-staff documents are rejected (95 %; 79 for cross-staff reasons), and the whole file is refused. The sample is weighted towards keyboard music. 698 of 2 594 documents scanned have a voice written on two staves, but only 4 have a chord split across staves.
* **Defects D1 to D14** are listed in BENCHMARK-RESULTS. The most important: D1 notation-only ties are ignored (silent; the note is struck twice), D4 cross-staff rejection, D7 tempo, dynamics, slurs and similar are dropped without a notice, D3 encoding of plain files, D2 no CRC check, D8 a 50 KB archive can cost about 450 MB of memory.
* Security checks passed: no external entity or DTD request, entity bombs refused in 71 ms, no path traversal. Mobile and non-Chromium browsers are Untested.

**OMR (Observed; 9 sheets from one engraving engine, all scans and photos are simulated, Linux host with 8 vCPU and 30 GB RAM).**

| Engine | Clean variants (30 cells), pitch+duration | Strictly practice-ready (clean) | Simulated mild photo (6 cells) | Simulated harsh photo | Peak memory | Lyrics |
|---|---|---|---|---|---|---|
| homr | **98.3 %** | 16 of 30 | **98.3 %** (3 of 6 ready) | 36.4 % | 1.5 to 2.2 GB | none |
| Audiveris 5.11.0 | 84.8 % | 2 of 30 | 31.1 % on 5 cells (1 failed) | no output on 6 of 6 | **0.6 to 1.3 GB** | 63 % to 84 % of syllables |
| oemer | 58.5 % (4 cells; 3 failed) | 0 of 4 | 54.3 % (1 cell) | not run | about 6 GB | none |

* Audiveris heap from 512 MB to 8 GB changed accuracy by at most 0.7 points on any cell, kept peak memory within 0.6 to 1.3 GB, and never ran out of memory. The lowest working heap was not found (the 384 MB failure was a harness option conflict).
* homr and Audiveris share some errors (vector PDF: 15 notes wrong in both, 17 only homr, 94 only Audiveris), so agreement is weak evidence.
* PlayScore 2 and ScanScore are **Untested**; only vendor claims were read.
* **No evidence yet on real phone photos.**

**Design and AI (Observed and Documented).**

* A general vision-language model failed a one-bar test (1 of 4 notes), and published zero-shot results are 0.4 % to 4.0 %. General models are not judges of notes.
* A canonical layer **upstream of `RawScore`**, with an equivalence test `buildScore(toRawScore(canonical)) == buildScore(parseMusicXml(xml))`, lets the existing musical rules stay untouched.
* Original files stay immutable; corrections are separate typed patches in IndexedDB version 2.

## 3. Key decisions proposed (all need owner approval)

1. **Fix the reader first** (Phase 1): D1 to D7 plus validation findings and four missing end-to-end tests.
2. **Add the canonical layer behind the equivalence test** (Phase 2), with the original immutable and corrections kept separate.
3. **MuseScore only as a development-time differential test** (GPL-3.0; never bundled, never a pre-processor).
4. **OMR: homr as the primary candidate, Audiveris for lyrics and `.omr` bounding boxes**, both run locally or by the owner through adapters. Both are AGPL-3.0 (service use triggers a source offer); homr weights are CC BY-SA 4.0. oemer is not adopted (MIT code, unlicensed weights, weak accuracy, 6 GB). **A real 30 to 50 page photo and scan benchmark is required before any user promise.**
5. **AI verification by evidence package:** the AI must see the original page image or region, never changes music silently, and its output is a proposed patch kept separate from the original. Cloud AI is optional, off by default, needs per-upload consent, uses the user's own key, never receives private hymns, and is never required. No paid or mandatory cloud service.
6. **Verovio (LGPL-3.0) stays out of the practice bundle.**
7. **Sol-fa convention unchanged:** naturals `d r m f s l t`; raised `de ri me fi se le`; lowered `moh loh toh`; duration marks `.` `:` `:.` `:-` `:-:` `:-:-`; rests `_`. The canonical layer stores staff pitch; sol-fa stays a render-time derivation from the sounding pitch against the active key.

## 4. Owner environment: Windows 10, older laptop, 8 GB RAM

* **The app itself** runs in a browser and needs none of the OMR or AI tools. Unaffected.
* **Audiveris** (0.6 to 1.3 GB at every heap tried) and **homr** (1.5 to 2.2 GB) fit in 8 GB (Inference from Linux measurements). A 2 GB heap is the suggested start for Audiveris. **oemer** (about 6 GB) does not fit.
* Speed on an older laptop is Untested. The test host needed 25 to 205 CPU-seconds per input, so a one-page hymn is plausibly tens of seconds to a few minutes (Inference).
* Installing Audiveris and homr on Windows 10 is Untested and needs a trial by the owner.
* Large local models do not fit (a 7B model needs about 5 to 6 GB for weights alone).

## 5. What the investigation cannot say

* Anything about real phone photos, real scans, handwriting, or pages from real hymn books (simulated degradations only).
* Anything about the owner's cross-staff carol file (private hymn X was not available).
* Anything about PlayScore 2, ScanScore, newer MuseScore builds, quantised local models, mobile browsers, Firefox, Safari or Windows.
* Statistical significance: nine OMR sheets, one run per cell.

## 6. Where to go next

Start with Phase 1 of the IMPLEMENTATION-ROADMAP (small, independent, valuable on its own), and answer the first four questions in OPEN-QUESTIONS-AND-BLOCKERS: the real-photo benchmark, the missing carol file, approval of the canonical layer, and the cross-staff policy.

## 7. Method notes and discrepancies reconciled

* The audit stream's vitest run counted 175 test files (169 passed, 6 skipped). The design stream counted 173 test files by directory scan. This report uses the runner's count.
* The audit stream's defect table says "77 of 87" for cross-staff rejections; that counts only the `UNSUPPORTED_VOICE_STRUCTURE` code. Counting every rejection in the sample gives 83 of 87 (77 voice-structure, 3 chord, 3 other notation), of which 79 come from the two cross-staff rules. This report gives both.
* The MuseScore comparison used two different tallies: 14 473 notes (source reader against model, 178 files) and 14 999 notes (source reader against MuseScore re-export, 205 identical files). They are different comparisons and are not expected to match.
* OMR "practice-ready" is strict and excludes lyrics.
* "Local benchmark run, not committed" is the citation for all raw data. Reproduction requires the local harness.
