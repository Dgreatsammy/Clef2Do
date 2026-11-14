# Implementation Plan: transpose-print

Requirements: `requirements.md` in this folder. Decisions: D-005, D-015, D-035, D-037.

## Tasks

- [x] 1. `src/music/transpose.ts` and tests (Req 1, Req 4.1)
- [x] 2. Transposition state, Key control and summary text; playback uses the transposed score (Req 2)
- [x] 3. Print control, print part selection and print stylesheet (Req 3)
- [ ] 4. Verification
  - [x] 4.1 Offline type checks and unit tests
  - [x] 4.2 Real-browser check: transposed display and playback pitch; print media screenshot and PDF (Req 4.2)
    - Evidence (2026-11-14, HeadlessChrome 151): key options follow D-037 (−1 → G♭ major, +1 → A♭, +6 → D♭); syllables identical before and after transposing; summary reads "A major · Do = A (from G major)"; at +2 the first chord sounds 554.4/440/329.6/220 Hz (C♯5 A4 E4 A3); a key change stops playback; single-part print marks the other parts only during `window.print()` and clears afterwards; print media hides import, playback, transport and tools, renders black on white, and produced a one-page A4 PDF of all 8 measures. Not verifiable here: the sandbox has no font with ♯/♭, so those glyphs render as boxes; symbol fonts were added to the fallback stack.
  - [ ] 4.3 Independent review; fix material findings
- [ ] 5. Release gate (`implementation-manifesto.md` §6): real `tsc -b`, lint, Vitest and build with installed dependencies — blocked while the npm registry is unreachable
