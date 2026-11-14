# Implementation Plan: transpose-print

Requirements: `requirements.md` in this folder. Decisions: D-005, D-015, D-035, D-037.

## Tasks

- [x] 1. `src/music/transpose.ts` and tests (Req 1, Req 4.1)
- [x] 2. Transposition state, Key control and summary text; playback uses the transposed score (Req 2)
- [x] 3. Print control, print part selection and print stylesheet (Req 3)
- [x] 4. Verification (offline and real browser; the release gate is task 5)
  - [x] 4.1 Offline type checks and unit tests
  - [x] 4.2 Real-browser check: transposed display and playback pitch; print media screenshot and PDF (Req 4.2)
    - Evidence (2026-11-14, HeadlessChrome 151): key options follow D-037 (−1 → G♭ major, +1 → A♭, +6 → D♭); syllables identical before and after transposing; summary reads "A major · Do = A (from G major)"; at +2 the first chord sounds 554.4/440/329.6/220 Hz (C♯5 A4 E4 A3); a key change stops playback; single-part print marks the other parts only during `window.print()` and clears afterwards; print media hides import, playback, transport and tools, renders black on white, and produced a one-page A4 PDF of all 8 measures. Not verifiable here: the sandbox has no font with ♯/♭, so those glyphs render as boxes; symbol fonts were added to the fallback stack.
  - [x] 4.3 Independent review; fix material findings
    - Verdict: pass with concerns; fixed. Single-part print marks now act only in print media and are cleared on `afterprint` or at the next print (no timer race); held bars print as a border and rests print the word "rest", so no background graphics are needed; inline-block measure layout for page breaks; "Original key" keeps focus; exhaustive tests over all 30 starting keys × 13 shifts and B♯/C♭ wrap. Re-verified in HeadlessChrome: a 40-measure score prints as a 3-page A4 PDF and Tenor-only as 1 page, with the other parts hidden only in print media; dark-mode users still print black on white.
- [x] 5. Release gate (`implementation-manifesto.md` §6): real `tsc -b`, lint, Vitest and build with installed dependencies — passed 2026-11-14
  - Printing re-verified on the real `pnpm run build` output (2026-11-14): all parts, single part, a 64-measure score over 4 pages (2 for one part), light and dark schemes; no split measures; black on white. Details in `implementation-manifesto.md` §6, Final release-readiness status.
