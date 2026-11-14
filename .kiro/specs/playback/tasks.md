# Implementation Plan: playback

Requirements: `requirements.md` in this folder. Decisions: D-012, D-013, D-036; unresolved U-007, U-014.

## Tasks

- [x] 1. Pure audio logic
  - [x] 1.1 `src/audio/types.ts`, `src/audio/timeline.ts` (Req 1) with tests
  - [x] 1.2 `src/audio/mix.ts` (Req 2) with tests
  - [x] 1.3 `src/audio/scheduler.ts` with injected clock and sink (Req 3) with tests
- [x] 2. Engine
  - [x] 2.1 `src/audio/synthesiser.ts` oscillator placeholder (Req 4.2)
  - [x] 2.2 `src/audio/engine.ts` AudioContext, part gains, scheduler wiring; lazy-loaded (Req 4.1, 4.3)
- [x] 3. UI
  - [x] 3.1 Playback state reducer in `src/state/` with tests (Req 5.3)
  - [x] 3.2 `src/components/PlaybackControls/*` (Req 5.1, 5.4)
  - [x] 3.3 Beat highlighting in the score view (Req 5.2)
- [ ] 4. Verification
  - [x] 4.1 Offline type checks and unit tests
  - [x] 4.2 Real-browser check (Req 6.2)
    - Evidence (2026-11-14, HeadlessChrome 151, real Web Audio, oscillator starts and gain targets instrumented): one AudioContext, created on the first Play and running; Alleluia at 80 BPM starts notes every 0.75 s with the first chord B4/G4/D4/G3 (Mi/Do/Sol/Do in G); tempo 160 gives 0.375 s beats; Pause and Stop leave nothing sounding and schedule nothing new; looping measure 1 at 240 BPM repeats exactly every 1.00 s with the highlight staying in measure 1; Solo Tenor gives gains 0/0/1/0 and My part = Alto gives 0.25/1/0.25/0.25; the highlight sits on the sounding beat in all four parts; no runtime errors. Not covered: real React, iOS Safari's user-gesture rule, background-tab timer throttling, ties (no tied notes in the samples; unit-tested).
  - [ ] 4.3 Independent review; fix material findings
