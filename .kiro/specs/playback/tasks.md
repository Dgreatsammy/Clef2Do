# Implementation Plan: playback

Requirements: `requirements.md` in this folder. Decisions: D-012, D-013, D-036; unresolved U-007, U-014.

## Tasks

- [ ] 1. Pure audio logic
  - [ ] 1.1 `src/audio/types.ts`, `src/audio/timeline.ts` (Req 1) with tests
  - [ ] 1.2 `src/audio/mix.ts` (Req 2) with tests
  - [ ] 1.3 `src/audio/scheduler.ts` with injected clock and sink (Req 3) with tests
- [ ] 2. Engine
  - [ ] 2.1 `src/audio/synthesiser.ts` oscillator placeholder (Req 4.2)
  - [ ] 2.2 `src/audio/engine.ts` AudioContext, part gains, scheduler wiring; lazy-loaded (Req 4.1, 4.3)
- [ ] 3. UI
  - [ ] 3.1 Playback state reducer in `src/state/` with tests (Req 5.3)
  - [ ] 3.2 `src/components/PlaybackControls/*` (Req 5.1, 5.4)
  - [ ] 3.3 Beat highlighting in the score view (Req 5.2)
- [ ] 4. Verification
  - [ ] 4.1 Offline type checks and unit tests
  - [ ] 4.2 Real-browser check (Req 6.2)
  - [ ] 4.3 Independent review; fix material findings
