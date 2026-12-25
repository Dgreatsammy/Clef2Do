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

## Attribution (shown in the app whenever ACAPELLA is selected)

> ACAPELLA uses recordings from VocalSet by J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo (ISMIR 2018), licensed CC BY 4.0.
> Changes: the recordings were cut, resampled to 22.05 kHz, pitch-shifted, joined with cross-fades, lengthened by repeating pitch periods and
> mixed. Vowel "ah" only. Each part is two solo singers, not a choir; low alto and low bass notes rely on large pitch shifts.

Links: https://doi.org/10.5281/zenodo.1193957 and https://creativecommons.org/licenses/by/4.0/ .

## Limitations

- No true low alto: nothing is recorded below B3 for the altos, so F3 to A3 is reached by shifts of up to 6.9 semitones. Bass below about B2 is shifted
  (A♭2 by up to 3.9 semitones). The app lists the notes outside the recorded range for the chosen score.
- Two solo singers per part, "ah" only, no words. Long notes are made by repeating pitch periods. Only 35% of steps use recorded transitions.
- One fixed output gain, so scores other than Lift are not exactly at −22 dBFS.
- Solo and My Part mute by part gain; the muted parts are still built (CPU).
- The first use needs the 8.26 MB download.
- **Legal review pending:** the rights of the VocalSet singers' voices. CC BY 4.0 attribution is shown, but the review has not been done.
