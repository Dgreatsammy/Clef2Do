# Implementation Plan: transpose-print

Requirements: `requirements.md` in this folder. Decisions: D-005, D-015, D-035, D-037.

## Tasks

- [ ] 1. `src/music/transpose.ts` and tests (Req 1, Req 4.1)
- [ ] 2. Transposition state, Key control and summary text; playback uses the transposed score (Req 2)
- [ ] 3. Print control, print part selection and print stylesheet (Req 3)
- [ ] 4. Verification
  - [ ] 4.1 Offline type checks and unit tests
  - [ ] 4.2 Real-browser check: transposed display and playback pitch; print media screenshot and PDF (Req 4.2)
  - [ ] 4.3 Independent review; fix material findings
- [ ] 5. Release gate (`implementation-manifesto.md` §6): real `tsc -b`, lint, Vitest and build with installed dependencies — blocked while the npm registry is unreachable
