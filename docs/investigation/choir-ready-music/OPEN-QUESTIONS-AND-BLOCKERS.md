# Open questions and blockers

Part of the [choir-ready music investigation](MASTER-INVESTIGATION-REPORT.md). Each item says what it blocks and the smallest decision needed. **Evidence labels:** Observed, Documented, Inference, Untested.

## Questions for the owner

| # | Question | Why it matters | Blocks | Smallest decision needed |
|---|---|---|---|---|
| 1 | **A real-photo and scan benchmark of 30 to 50 hymn pages.** Will the owner (or the choir) supply real phone photos, flatbed scans and photocopies, with a verified MusicXML or a checked transcription for each? | All OMR numbers come from nine verovio-engraved sheets with **simulated** degradation. homr scored 98.3 % on the simulated photo and 36.4 % on the harsh one. Nothing is known about real photos (Untested) | Any promise to users about photo upload; calibration of confidence (Phase 4 and 5) | Yes or no, and who prepares the ground truth. Private hymns stay local and are never uploaded |
| 2 | **The missing cross-staff carol file (private hymn X).** The owner's cross-staff carol file was **not present** in the test environment, so nothing could be run on it. Whether and why it fails is Inference only | The most likely cause is the cross-staff rule (Inference): a chord tone on a different staff from the note before it, or a voice that moves staff. Unconfirmed | Confirming that D4 is the owner's real problem | Provide the file (it stays local), or import it in the app and report the error code and message. The code says "UNSUPPORTED_CHORD ... is on staff" or "UNSUPPORTED_VOICE_STRUCTURE ... never at the same time" if the cause is cross-staff writing |
| 3 | **Approve the canonical layer** upstream of `RawScore` as a recorded decision | It is the foundation for patches, located loss reports, and OMR input. It adds a module and a migration path but no behaviour change in Phases 1 and 2 | Phases 2 to 6 | Approve, reject, or ask for a smaller first step (for example only the loss report without the patch layer) |
| 4 | **Cross-staff handling policy.** What should a score with cross-staff chords or voices do in practice? Options: (a) keep rejecting, with a clearer message naming the measure; (b) read the voice as one stream and keep a per-note staff; (c) split a cross-staff chord into per-staff notes with a visible notice | 83 of 87 sampled cross-staff documents are rejected today (Observed, sample weighted towards keyboard music). A choir part must not gain or lose notes, so option (c) changes which part holds which note | D4 fix in Phase 1; the equivalence claim for cross-staff files | Choose (a), (b) or (c). Option (a) is the smallest and is safe |
| 5 | **PlayScore 2 and ScanScore are untested.** Should the owner run them on the same real pages as a comparison? | Only vendor claims exist (Documented). Both are commercial. PlayScore 2's MusicXML export is documented as non-commercial only | Nothing in the plan depends on them | Optional: yes or no. If yes, run them on the real-photo benchmark pages and share results |
| 6 | **No cloud AI keys were used.** Is cloud AI wanted at all, even as an optional tool? | Cloud AI is optional, off by default and per-upload consented in the design. No key, account or call was used or tested. Published results show weak note reading by general models (0.4 % to 4.0 % zero-shot) | Phase 5 cloud path only. Local path unaffected | Confirm "local only for now" or approve designing the consent screen for a later optional cloud tool |
| 7 | **AGPL position for Audiveris and homr.** Local owner use only, or might a hosted service ever be wanted? | A hosted service triggers the AGPL source-offer duty (Documented licence text; legal reading is Inference and not legal advice) | Phase 4 design | Confirm "local, owner-run only". A hosted service needs a separate decision and a source-offer plan |
| 8 | **Confirm "no auto-accepted AI categories."** | Prevents any AI change reaching the score without a human decision | Phase 5 and 6 policy | Confirm |
| 9 | **MusicXML schema licence.** Confirm the licence text before copying the XSD into the repository | Redistribution terms were not confirmed (Untested) | Schema validation in tests | Confirm, or reference by URL only |
| 10 | **Spikes:** a Sheet Music Transformer model as a third reader; a quantised local model for text and lyric checks | Promising for a third independent reader but unproven on choir scores with lyrics (Untested) | Optional | Approve or decline each spike |
| 11 | **Cue notes.** Hymn L loses 372 and hymn G 11 notes to cue-to-rest conversion (Observed). Do cue notes in these files carry another verse or part? | Accepted decision D-046 makes cue notes rests; the investigation only flags it | None | Owner check of those two files |
| 12 | **Range limits per voice** for the practice-readiness check | Needed for a "plausible range" finding | Phase 1 validation layer 5 | Provide the ranges the choir uses |

## Blockers by phase

| Phase | Blocked until |
|---|---|
| 1 | Nothing for D1, D2, D3, D7 and the missing tests. D4 needs question 4. D5 and D6 need a model-change approval |
| 2 | Question 3 |
| 3 | Approval of where the tool lives |
| 4 | Question 1 (real-photo benchmark), question 7, a Windows trial on the owner's laptop |
| 5 | Phase 4 benchmark, questions 6 and 8 |
| 6 | Phases 4 and 5 |
| 7 | Phase 1 for MusicXML; earlier phases for OMR |

## Known unknowns (not questions, but not measured)

* **Owner hardware.** Nothing ran on Windows 10 or on an 8 GB machine. Memory figures transfer (Audiveris 0.6 to 1.3 GB, homr 1.5 to 2.2 GB, oemer about 6 GB, all Observed on a 30 GB Linux host); speed does not.
* **Mobile browsers, Firefox and Safari.** Only desktop Chromium was tested. The importer's memory cost for a very large archive (D8) and the 12.5 s load of a 27-part score (D9) are unknown on phones.
* **Real input quality.** See question 1.
* **Audiveris minimum heap.** The lowest working setting was not found; 512 MB worked, below that is Untested (the one failure at 384 MB came from a conflicting start option in the test harness, not from memory).
* **Quantised local model speed** and in-browser model use: Untested.
* **Error causes.** The same 4 notes of one sample sheet are missed by both engines. The cause was not inspected.
* **Newer MuseScore.** The reference was 4.4.4; 4.7.x may import differently.
* **Sol-fa input.** No OMR test used sol-fa notation pages; all test pages are staff notation.
