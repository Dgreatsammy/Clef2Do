# Implementation Plan: score-presentation

Requirements: `requirements.md` in this folder. Decisions: D-004, D-005, D-013, D-016, D-018, D-019 (superseded by D-058), D-034, D-035; unresolved U-002, U-003, U-005, U-006, U-008, U-010, U-011, U-012, U-017.

## Tasks

- [x] 1. Presentation layer (pure)
  - [x] 1.1 `src/music/solfa/syllables.ts`: diatonic display table with Sol (D-035)
  - [x] 1.2 `src/presentation/conventions.ts`: `SolfaConventions` with status, decision or U-number, and fallback for every convention (Req 5.7)
  - [x] 1.3 `src/presentation/formatNote.ts`: note label from engine result, pitch and conventions, incl. enharmonic rule and letter-name fallbacks (Req 5.2–5.6)
  - [x] 1.4 `src/presentation/scoreViewModel.ts`: summary, notices and measure-by-measure grid with accessible labels (Req 3, Req 4)
  - [x] 1.5 Unit tests incl. both bundled samples and the no-"So" check (Req 5.8)
- [x] 2. Import state
  - [x] 2.1 `src/state/importState.ts`: pure reducer (idle, loading, loaded, error; keeps the previous score on failure; ignores stale results) and error-guidance mapping (Req 1.3–1.6)
  - [x] 2.2 Unit tests
- [x] 3. Components and app
  - [x] 3.1 `src/components/ScoreImport/ImportPanel.tsx`: file picker, drop zone, sample list, status and errors (Req 1, Req 2)
  - [x] 3.2 `src/components/ScoreView/ScoreView.tsx` (+ small subcomponents): summary, notices, grid (Req 3, Req 4)
  - [x] 3.3 `src/App.tsx` wiring with `useReducer`; remove the static `ScorePreview` mock-up
  - [x] 3.4 Styles: mobile-first, 44 px targets, light/dark (Req 6)
- [x] 4. Verification
  - [x] 4.1 Offline: strict type check (with React declarations), unit tests
  - [x] 4.2 Real browser: import each sample, a `.mxl` file, a rejected file; check no horizontal scroll at 320 px; screenshots
    - Evidence (2026-11-14, HeadlessChrome 151): the app compiled with `tsc` and rendered with a React-compatible verification runtime (React itself cannot be installed offline). Both samples and a `.mxl` imported through the file picker rendered 8 measures with Sol on degree 5 and no "So"; a chord file and a `.txt` file were rejected with guidance while the previous score stayed shown; minor-key and assumed-mode notices appeared; beats lay on one row per part with cells of at least 44 px; no horizontal page scroll at 320, 390 or 1280 px; no runtime errors. Not covered: rendering with real React, drag-and-drop, screen readers, other browsers.
  - [x] 4.3 Independent review by `solfa-reviewer`; fix material findings
    - Verdict: approve with fixes. Fixed: custom-property `style` typing that real `@types/react` rejects (the offline React declarations were tightened to catch it); focus kept on controls during loading (`aria-disabled`); no duplicate error announcement; conventions now drive the view model through exhaustive switches; Alto colour darkened (6.22:1 on white); unused accessible text removed; enharmonic and chromatic screen-reader labels in words; drag counter, drop feedback, sample-specific error heading, separate microtonal notice, singular/plural, list roles, keyboard-scrollable wide measures, SVG logo. Re-verified in HeadlessChrome: focus retained, `.mxl` drag-and-drop and multi-file message, single error announcement with the previous score kept, light and dark schemes, no horizontal scroll at 320 px.
  - [x] 4.4 With dependencies installed: `pnpm exec tsc -b`, `pnpm run lint`, `pnpm test`, `pnpm run build` — all pass (2026-11-14; see implementation-manifesto §6 release gate status)
