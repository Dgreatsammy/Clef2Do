# Implementation roadmap (proposed)

Part of the [choir-ready music investigation](MASTER-INVESTIGATION-REPORT.md). **This is a proposal. No phase has started and none may start without the owner's approval of its scope.** Each phase is meant to end with something visible and testable. Sizes (S, M, L) are the investigator's rough guess (Inference), not estimates in days.

Rules for every phase: follow the accepted musical decisions (movable do; naturals `d r m f s l t`; raised `de ri me fi se le`; lowered `moh loh toh`; duration marks `.` `:` `:.` `:-` `:-:` `:-:-`; rests `_`); preserve pitch, duration, rests, lyrics and part identity; never invent or silently discard music; add no dependency and no backend without approval; keep the practice path offline and free of AI; keep the bundle small for mobile.

## Phase 1. Fix the reader defects and add validation layers (M)

Goal: every accepted file is read faithfully, and everything that is not read is said so.

| Item | Change | Acceptance test |
|---|---|---|
| D1 | Read notation-only ties (`<tied>`) when no `<tie>` is present | A fixture with `<tied>` only plays one merged note and draws one tie arc. Private hymns G and L (3 and 36 affected notes) match their MuseScore round trip |
| D2 | Check the CRC-32 of each ZIP entry on extraction | A bit-flipped stored entry is refused with a clear code |
| D3 | Decode plain `.musicxml` and `.xml` from bytes with the same encoding logic as `.mxl` | A Latin-1 fixture keeps its accented lyric; both paths agree |
| D4 | **Blocked on a policy decision** (open question 4). Until decided: a clearer rejection that names the measure and the cross-staff cause | Message names part, measure, voice and staff. After the decision: tests for the chosen policy |
| D5 | Support additive meters, or reject them with a clear message (needs a decision on how a non-integer time signature flows into the beat grid) | Fixture imports or is refused with an accurate message |
| D6 | Support breve, 64th and maxima, or reject clearly (duration model change) | Same |
| D7 | Notice when tempo, dynamics, slurs, articulations or octave shifts were present and ignored, with counts | The import notice lists them; a fixture with none shows no notice |
| Validation | Add semantic and practice-readiness findings (layers 4 and 5 of the canonical design) as reported findings, not rejections | Findings appear in the import statistics; no accepted file changes behaviour |
| Missing tests (from the model-design stream, in this order) | (1) one **chain test** over the shipped library and samples: independent reader against the imported model for role, event list, sol-fa syllable plus register, and timeline note, with no environment variable needed. (2) **Part-index agreement** (mixer label = part voice = timeline part index = source part name). (3) **Highlight sync** (the highlighted cell at time t is the sounding note for every part, including inside a repeat, an ending and D.S.). (4) **Catalogue test** (each `satb: true` entry imports to exactly S, A, T and B) | All four pass in CI without corpus variables |

Also fix the two documentation slips found: the error-code count comment (23 against 24 codes) and the never-thrown `PARSER_NOT_IMPLEMENTED` (D12).

Exit gate: the existing suite (2 816 tests passing, 156 corpus-gated skipped at the start) still passes; the note-exact comparison against the independent reader still shows 0 missing and 0 extra on 14 473 notes; lint, type-check and build pass.

Approvals needed: D5, D6 (model changes), D4 policy, the exact notice wording for D7.

## Phase 2. Canonical model behind the equivalence test (L)

Goal: the canonical layer exists, produces identical scores, and reports every loss with a location. No user-visible behaviour change.

* Add the canonical types, rational time, a MusicXML-to-canonical reader, `toRawScore()` and validators in a new module that is not wired into production.
* **Equivalence test:** `buildScore(toRawScore(readCanonical(xml)))` equals `buildScore(parseMusicXml(xml))` for every fixture, sample, library file and corpus file.
* **Loss-report test:** for fixtures with grace, cue, tuplet, slur, dynamic and tempo, the canonical reader lists each as a located finding.
* Then, behind a flag, use the canonical reader in the pipeline and show the located loss list in the import notice.
* Exit gate: equivalence holds on all files; no change in the 2 816 existing tests.
* Needs: **owner approval of the canonical layer as a recorded decision** (open question 3). Without it, stop after Phase 1.

## Phase 3. MuseScore differential test as a development tool (S)

Goal: a repeatable second opinion that flags files where Clef2Do and an independent reference disagree.

* A script (outside the app bundle) re-exports a set of files with MuseScore and compares notes inside measures with the model, in the way done in this investigation. Classes: identical, defect, ambiguous source, reference changed the music, rejected by Clef2Do.
* Runs on a developer machine on copies of files; MuseScore is never bundled or distributed (GPL-3.0). Windows operation is Documented and Untested.
* Exit gate: it reproduces the investigation's result on the public files (205 of 231 identical at the time, with the 26 differences classified) and reports the same classes.
* Needs: approval for where the script lives and which language (the investigation used Python for the independent reader).

## Phase 4. OMR through local or owner-run adapters (L)

Goal: a PDF or photo can become a canonical score that is clearly marked "machine-read, not verified".

* **Gate before any user promise: a real-photo benchmark of 30 to 50 hymn pages** (phone photos, flatbed scans, photocopies, book pages) with a verified ground truth for each. Until it exists, state only the simulated-degradation numbers and label them as simulated.
* Adapters for **homr** (primary candidate, notes) and **Audiveris** (lyrics and `.omr` bounding boxes), run locally by the owner. Neither is bundled or linked (AGPL-3.0). The adapter reads their output files into the canonical model with `omr-engine:<name>` provenance.
* Benchmark harness in the repository: per-element accuracy against ground truth, with the calibration outputs described in the architecture document.
* Windows trial by the owner on the real laptop (8 GB): install steps, time per page, memory. Start Audiveris with a 2 GB heap.
* Exit gate: the harness reproduces the investigation's simulated-variant numbers for homr and Audiveris; the real-photo benchmark has been run and reported.

## Phase 5. Evidence-package AI verification (L)

Goal: engine disagreements and validator findings become reviewable questions, not silent edits.

* Build evidence packages (region crop from the original image, canonical context, engine readings, validator findings, one closed question). The AI must see the original page image or region.
* Local first. Optional cloud is off by default, needs per-upload consent, uses the user's own key, never receives private hymns, and is never required.
* Output is structured JSON patches (typed operations with the expected previous value). Nothing is applied automatically.
* Calibrate on the Phase 4 benchmark before any confidence is shown; show raw engine scores only as raw.
* Exit gate: measured precision, recall and harmful-proposal rate on held-out sheets, with the number of items stated.

## Phase 6. Correction UI (L)

Goal: a person reviews and accepts or rejects each proposal with the crop beside it.

* IndexedDB version 2 with a `scorePatches` store (upgrade only adds the store). The original bytes stay untouched; corrections are separate and exportable as JSON.
* A review screen on its own route, not in the practice path: crop, both readings, proposed value, accept or reject; stale patches shown, rejected patches kept.
* An unverified score is labelled "machine-read, not verified" wherever it plays.
* Exit gate: round-trip tests (apply patches, compare with expected), stale-patch tests, and a usability trial with the owner.

## Phase 7. SATB end-to-end validation (M)

Goal: show that the correct music reaches the correct choir part, for imported and for OMR-verified scores.

* Run checks C1 to C12 of the architecture (part identity, event equality, measures, transposition, sol-fa syllables, octave marks, playback events, mixer mapping, highlight sync, lyrics, catalogue facts, OMR against verified score) on a set of real SATB hymns.
* Combine with the existing choir-pilot plan (real singers, experienced sol-fa readers, inexpensive Android phones).
* Exit gate: a written pass or fail per check per hymn, and the defects found fixed or recorded.

## Dependencies and order

Phase 1 first (independent, low risk, valuable alone). Phase 2 needs the canonical-layer approval. Phase 3 can run beside Phase 2. Phase 4 needs the canonical layer and the real-photo benchmark. Phases 5 and 6 need Phase 4. Phase 7 needs the earlier phases for the OMR part, and can start for MusicXML scores after Phase 1.

## Not in scope

PDF or photo upload in the production app before Phases 4 to 6; any hosted OMR service; any AI that edits scores automatically; shipping MuseScore, Verovio, Audiveris, homr or oemer inside the bundle.
