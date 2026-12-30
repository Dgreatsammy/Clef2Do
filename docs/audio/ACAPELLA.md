# ACAPELLA (production instrument)

ACAPELLA is the user-facing name of the approved "Phrase (recorded transitions)" baseline, the instrument that PR #27 added as
"Recorded Choir (Baseline)". Internal identifiers are unchanged: instrument id `recorded-choir-baseline`, source in
`src/audio/recordedChoir/`, bank `public/audio/recorded-choir/recorded-choir-baseline.bin` (8,257,334 bytes, 22.05 kHz, lossless),
cache `solfa-recorded-choir-baseline-v1`. The sound was not changed.

The production selector lists exactly **ACAPELLA, Pipe Organ, Synth (triangle)** (D-107). The default stays Synth. Choir Voice remains in the
code and tests but is not offered. A stored preference that names a hidden or unknown instrument opens on Synth.

## The exact baseline

It is `docs/audio/tools/recorded/ceiling.py` `build_voice(sg, notes, 'phrase', seed)` (`experiment/recorded-choir`, cc2af50), run unchanged on whole
passages by `render_baseline.py` (PR #25). It is not the Improved Phrase renderer, Choir Samples, Choir Voice 2 or the original Choir Voice.
Everything below is kept (port: `src/audio/recordedChoir/baseline.ts`).

- **Recordings.** VocalSet (CC BY 4.0), the scale and arpeggio files ("ah") of eight singers. Long tones and excerpts are not used.
- **Singers per part**, two each, summed: soprano f3 + f1, alto f8 + f5, tenor m9 + m7, bass m3 + m10. Seed per singer
  `1000 × part + 10 × singer + 7`, using CPython's Mersenne Twister (`choice`, `uniform`) as ported.
- **Selection, note by note.** A recorded run in the same file is a candidate if it starts within 1.5 semitones (`MAX_SHIFT`) of the note, its steps
  match the hymn's next steps within 0.35 semitone (`STEP_TOL`) and its gaps are 0.3 s or less (`MAX_GAP`). The longest run wins, chosen at random
  among the first 6 of that length; a run of 2 or more notes is cut from its first note to its last plus 0.1 s, shifted by the mean shift of its notes.
  Otherwise the note is an isolated note: one of the 12 recorded notes nearest in pitch (best + 0.3 semitone, 0.25 s or longer), with no limit on the shift.
- **Pitch.** Resampling only (`resample_poly`, ratio `Fraction(2^(st/12)).limit_denominator(400)`), so formants move with the pitch.
- **Length.** Whole pitch periods are removed or repeated; splices of at most 0.12 s with a 3-period cross-fade at the best-correlation offset.
- **Fades and level.** 30 ms in, 100 ms out (raised cosine); loudest 200 ms window at RMS 0.1; each singer starts the note time plus a random ±12 ms.
- **Mix.** Four parts, each the sum of two singers. One fixed output gain (`OUTPUT_GAIN = 0.35092`) applies the −22 dBFS rule to *Lift Every Voice and Sing*.
  No reverb, no tempo handling, no repeated-note dip, no silencing.
- **In the app:** the notes are the scheduler's exact list for the pass (`plan.ts`); each unit is its own `AudioBufferSourceNode` on the part's gain
  (so Solo, My Part and volume act as for every instrument); tempo, loop and seek re-plan the same baseline.

Full detail, fidelity numbers and listening notes: `RECORDED-CHOIR-REPORT.md` §13 on PR #27 (`feat/recorded-choir-baseline`).

## Loading and preparing (what changed for production)

- Choosing ACAPELLA fetches the bank at once (not at first Play). It is stored in its own Cache API cache, so it is downloaded once and works
  offline. The service worker does not precache it (`build/serviceWorkerPlugin.ts`).
- The bytes are transferred (not copied) to a module worker, decoded once, and the decoded bank stays in the worker while ACAPELLA is the chosen instrument. Later plays,
  tempo changes and scores reuse it. Choosing another instrument, closing the engine or leaving the page cancels a load in flight, terminates the worker and drops the
  decoded bank (about 13 MB); the file stays in Cache Storage, so choosing ACAPELLA again decodes it from there (about 0.4 s at 1x, measured).
- The file is checked before it is cached: exact size (8,257,334 bytes), the bank's structure and its SHA-256 (where `crypto.subtle` exists). A truncated or wrong
  download is never stored; a cached copy that fails the check is deleted and downloaded once more. If the worker cannot start or does not answer in 15 s, the page decodes the bank itself.
- Every wait has a limit: no response or no bytes for 20 s ends a download; a builder that delivers nothing for 20 s ends the preparation; the wait before a Play's first sound ends after 25 s and a catch-up inside a hymn after 11 s when the builder is too slow.
  Each ends with a message and a **Try again** button. ACAPELLA never plays another instrument in its place.
- A preparation that was replaced by a newer one (another tempo, position or instrument) is ended quietly. Before this change it left a timer
  that rewrote the status to "Preparing the choir: n%" for ever (see the decision entry).

## Playback never prepares again (D-109)

- The plan and its units are kept per score, tempo, loop on or off, loop region and part types. Pause, Resume, Stop then Play, Replay, Solo, My Part and loop passes reuse
  them: no new plan, no build job, no loader call, no "Preparing the choir". A tempo or loop change, a new score or leaving ACAPELLA plans again (a change while paused frees the old plan at once).
- A plan up to 48 MB of units (`FULL_BUILD_BYTES`; Lift Every Voice and Sing at 72 BPM is about 41 MB at 48 kHz, all four parts) is built whole and kept. A longer
  one (Where You Lead, 267 s) is built 40 s ahead of the playing note and played units are let go; its Replay plans again before the first sound. A loop over such a region plans
  and builds the next pass while the end of this one plays and lets the pass that has played go: at most two plans, about two windows of memory.
- "Preparing the choir" shows only while a Play waits for its first sound. The wait grows when the device builds slowly (3 s plus the share of the hymn that the measured
  builder speed cannot make up), but ends after 25 s at the latest: a builder slower than about 0.25 times real time ends it with "this device is too slow to prepare the choir in time" and **Try again**; a faster one starts with 3 s ready.
- Inside a hymn, a late unit (or a tempo or loop change) makes the music wait for a short lead (3 s plus at most 6 s). After 1 s the page says "Waiting for the choir to catch up…" (a polite live status, no "Preparing"). The wait ends after 11 s at the latest:
  a builder slower than about 0.25 times real time ends it with the same error and Try again. More than 4 such waits in 15 s also end with the error. ACAPELLA never plays another instrument in its place.
- Pause and Stop end a wait that is still going (its status clears) and keep the plan; the builder goes on building an unfinished plan so that Resume has material.
- Browser check: `docs/audio/tools/acapella/noreprepare.mjs ROOT SCENARIOS [slowFactor] [desktop|phone]` records every status change with timestamps and slows the worker for real.
  `memory.mjs ROOT hymn|stress|loop` measures page heap, worker heap and renderer RSS (`LOW_MEMORY=1` makes `navigator.deviceMemory` read 1), and `oom.mjs ROOT [N]` makes `createBuffer` throw a `RangeError` after N buffers in the real page and checks the message, Try again and that no other instrument sounds.
  The unit hashes are asserted by `src/audio/__tests__/recordedChoirUnitHash.test.ts` (Lift at 72 BPM: 507 units, `b8d35940ec24c59f79fc6c37`; the low-alto probe at 60 BPM: 140 units, `d96b85c333e2d4fdc497976d`).

## Memory (measured on the production build)

Headless Chromium 1232, desktop viewport, `docs/audio/tools/acapella/memory.mjs` (page JS heap after `gc()`, worker heap by CDP, renderer RSS by `ps`).

- **Where it goes.** The units are the memory: 16-bit samples at the context's rate, 8 voices (4 parts, 2 singers each). *Lift Every Voice and Sing* at 72 BPM is 507 units and 41.08 MB
  (hash of the units `b8d35940ec24c59f79fc6c37`); the page heap rises by 38 to 40 MB, so nothing else of size is held (no second copy of the bank, no float copies). A unit becomes an `AudioBuffer`
  (float, twice the bytes) only while its sources are scheduled, and the buffer is dropped when they end; forcing `gc()` every half second lowered the RSS peak by about 6 MB on Lift and by about 50 MB on Where You Lead (one run each), so unreclaimed
  buffers add to the peak of a long, rolling hymn but not of a whole-plan one. The decoded bank is 13.8 MB in the worker (about 19 MB while building); the 8.26 MB download is transferred to the worker, not copied, and the
  page keeps no copy.
- **Strategy and caps (unchanged, documented).** A plan of at most `FULL_BUILD_BYTES` (48 MB) is built whole and kept; a longer one is rolling: 40 s ahead of the playing note, played units let go, Replay plans again before the first
  sound. Measured page heap (MB above the heap with ACAPELLA chosen, 72 BPM; estimated plan size from the notes):
  Lift 52 s, 8 voices, 38.8 MB estimated (41.08 MB of units at 72 BPM, 39.6 MB page heap measured): whole; Amazing Grace 36 s, 4 voices, 13.5 MB: 11.2 (whole); At Calvary 317 s, 4 voices, 47.9 MB, just under the cap: 45.0 (whole); Where You Lead 267 s, 2 voices, 76.3 MB: 12.6 (rolling, 60 s played). Renderer RSS peaks 49 to 102 MB above the value with ACAPELLA chosen
  (it also holds the audio engine, scheduling and garbage; it varies between runs by about 20 MB).
- **Not reduced, and why.**
  - *Int16 instead of float:* the units are already 16-bit. There is nothing to convert, so no audio comparison was needed.
  - *Not building muted parts:* only Solo mutes a part completely (gain 0); My Part leaves the others at 0.25 and must keep their units. A part built on demand after un-muting would be silent for the time it needs and, built from
    the middle, would not be the voice the plan chose (the choice of segments depends on the notes before). Un-muting must be instant, so muted parts are still built.
  - *Releasing played units of a whole plan:* Replay would then plan again and show "Preparing the choir" in front of its first sound. For Lift it would save at most the 10 MB between a whole plan and a rolling window, so it is not done.
  - *Storing the units at the 16 kHz grid they are built on (a third of the bytes, 41 to about 14 MB):* the builder would have to hand over 16 kHz units and the page would have to upsample each unit before it is scheduled (1.9 ms per second of unit on a desktop core,
    several times that on a phone, 8 units at a chord). This changes the builder and the worker, which are approved as they are, and needs its own decision and listening test.
- **A device that reports little memory.** `navigator.deviceMemory <= 1` (GB; a cautious signal, absent in Firefox and Safari) only adds a note under the credit. The limits are the same as on every device: a plan of up to 48 MB is built whole and kept,
  so Lift (about 41 MB, 507 units) is planned once and a Replay or a backward seek reuses it with no "Preparing the choir". An earlier version used a 24 MB whole-plan cap and a 24 s window on such devices; it was removed because it turned a hymn of
  about 31 to 62 s into a rolling plan (units let go, Replay planning again mid-hymn, on the devices most likely to be slow), and it did not lower the renderer RSS peak (320 MB against 283 MB). No smaller window is kept for hymns above 48 MB.
  Such a hymn rolls as on any device, and a Replay or backward seek in it plans again with "Preparing the choir" (the quiet catch-up path is used only for the engine's own re-plans). `memory.mjs` still accepts `LOW_MEMORY=1` to check that the page behaves the same.
- **A failed allocation** (`isMemoryFailure`: a `RangeError` whose message names an allocation (Chromium "Array buffer allocation failed" or "Failed to allocate", Firefox "allocation size overflow" or "out of memory", WebKit "Out of memory"; the Firefox and WebKit wordings are from their documentation and were not run here), a `QuotaExceededError`, a `NotSupportedError` that names an allocation or is Chromium's `createBuffer(1, n, rate) failed.`, or the same message relayed by the worker as text; a `TypeError` or a message such as "Invalid typed array length: -5" is a bug and is reported as an ordinary error. Measured in Chromium 1232: a real failed allocation is `RangeError: Array buffer allocation failed`; `new ArrayBuffer(2**40)` gives `Invalid array buffer length`, `new Float32Array(2**33)` gives `Invalid typed array length: 8589934592` (both too large, not classified), and `createBuffer` that cannot allocate gives `NotSupportedError ... createBuffer(1, 2147483647, 22050) failed.` It happens while a note is scheduled, a unit arrives, the plan is made or the bank is decoded) stops playback, frees the plan and every unit, drops the worker and the decoded bank, and shows: "ACAPELLA ran out of memory on this device, so playback was stopped and the choir was
  released. Press Try again, close other tabs or apps first, or choose Synth or Pipe Organ yourself." with **Try again**. The instrument is never changed. The cached bank file is kept (a new download would not help; a damaged bank is forgotten instead). A failure while paused frees the plan and the worker but keeps the position and the paused state. Tests: `recordedChoirMemory.test.ts`, `recordedChoirMemoryLoader.test.ts`.
- **Lifecycle (30 switches, `memory.mjs stress`).** 30 cycles of a score change (5 library scores, in the open page, answering "Load") and an instrument change (ACAPELLA, Pipe Organ, Synth) with Play and Stop: one AudioContext, one worker per choice of ACAPELLA (10), the worker is gone after leaving ACAPELLA,
  no "Preparing the choir" after any first sound, heap 6.4 MB at the start and 9.5 MB at the end (the last score is on screen), RSS 176 MB at the start and 232 MB at the end, with the in-between ACAPELLA readings at 272 to 299 MB and no upward trend (the baseline run, 30 cycles of instrument changes alone, ended at 216 MB).
  A loop over 9 measures at 144 BPM for 240 s (4,009 sources): heap 15.8 to 16.1 MB, RSS 233 to 228 MB.

## Attribution (shown in the app whenever ACAPELLA is selected)

> ACAPELLA uses recordings from VocalSet by J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo (ISMIR 2018), licensed CC BY 4.0.
> Changes: the recordings were cut, resampled to 22.05 kHz, pitch-shifted, joined with cross-fades, lengthened by repeating pitch periods and
> mixed. Vowel "ah" only. Each part is two solo singers, not a choir; low alto and low bass notes rely on large pitch shifts.

Links: https://doi.org/10.5281/zenodo.1193957 and https://creativecommons.org/licenses/by/4.0/ .

## Licensing and permissions

**No legal clearance exists for ACAPELLA. A qualified lawyer's review is pending.** What follows is the state of the facts, not a legal opinion.

- **Source.** VocalSet: A Singing Voice Dataset, J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo, ISMIR 2018 (https://doi.org/10.5281/zenodo.1193957). The scales and arpeggios ("ah") of eight singers.
- **Licence.** Creative Commons Attribution 4.0 International (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/).
- **Attribution in the app.** The panel under the instrument selector shows the credit text (`RECORDED_CHOIR_CREDIT_TEXT` in `src/audio/recordedChoir/status.ts`) with links to VocalSet and to the licence, whenever ACAPELLA is selected (checked in the production build at 1280 and 360 px: displayed, 14 px, contrast about 7:1).
  It names the authors and ISMIR 2018, says "licensed CC BY 4.0", links the licence and lists the changes.
- **Changes made to the recordings** (as the credit says): cut into segments, resampled (to 22.05 kHz in the bank, then to 16 kHz and the device's rate when played), pitch-shifted (by resampling), joined with cross-fades (spliced), lengthened by repeating pitch periods and mixed.
- **What CC BY 4.0 covers and does not cover.** It is the dataset creators' licence for the recordings as a copyright work: copying, adapting and using them, including commercially, with credit, a link to the licence and a note of changes. It does **not** give anything on the singers' side:
  the licence does not cover the singers' personal rights, rights in their voices (for example publicity, privacy or personality rights, which depend on the country), or their consent to the way the recordings are now used (sung material of a hymn they never sang, shown in an app that may be sold).
  What the singers agreed to when they were recorded for the dataset has not been checked.
- **Status.** No legal clearance. The use of the VocalSet singers' voices in ACAPELLA has not been reviewed by a lawyer.
- **What the owner must do**
  1. Have a qualified lawyer review (a) the VocalSet singers' consent and the dataset's terms for this use, and (b) the volunteer release form (`VOLUNTEER-RELEASE-FORM-TEMPLATE.md`, a template that has not been reviewed).
  2. Run the volunteer pilot recordings (`RECORDING-PLAN.md`, `VOLUNTEER-RECORDING-CHECKLIST.md`) only with a reviewed form signed first.
  3. Do not add or redistribute any further recordings (including volunteers' recordings and the VocalSet files themselves beyond the bank that is in the app) before that review.
- **In this repository:** `RECORDING-PLAN.md`, `VOLUNTEER-RECORDING-CHECKLIST.md` and `VOLUNTEER-RELEASE-FORM-TEMPLATE.md` came from the closed PR #25 (`experiment/phrase-choir`) unchanged. They refer to files that stay on that branch (`RECORDED-CHOIR-REPORT.md` and the tools).

## Limitations

- No true low alto: nothing is recorded below B3 for the altos, so F3 to A3 is reached by shifts of up to 6.9 semitones. Bass below about B2 is shifted
  (A♭2 by up to 3.9 semitones). The app lists the notes outside the recorded range for the chosen score.
- Two solo singers per part, "ah" only, no words. Long notes are made by repeating pitch periods. Only 35% of steps use recorded transitions.
- One fixed output gain, so scores other than Lift are not exactly at −22 dBFS.
- Solo and My Part mute by part gain; the muted parts are still built (CPU and memory), so that un-muting is instant.
- The first use needs the 8.26 MB download.
- **Legal review pending:** the rights of the VocalSet singers' voices. CC BY 4.0 attribution is shown, but there is no legal clearance and the review has not been done (see Licensing and permissions).
