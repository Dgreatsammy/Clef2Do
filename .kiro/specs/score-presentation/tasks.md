# Implementation Plan: score-presentation

Requirements: `requirements.md` in this folder. Decisions: D-004, D-005, D-013, D-016, D-018, D-019, D-034, D-035; unresolved U-002, U-003, U-005, U-006, U-008, U-010, U-011, U-012, U-017.

## Tasks

- [ ] 1. Presentation layer (pure)
  - [ ] 1.1 `src/music/solfa/syllables.ts`: diatonic display table with Sol (D-035)
  - [ ] 1.2 `src/presentation/conventions.ts`: `SolfaConventions` with status, decision or U-number, and fallback for every convention (Req 5.7)
  - [ ] 1.3 `src/presentation/formatNote.ts`: note label from engine result, pitch and conventions, incl. enharmonic rule and letter-name fallbacks (Req 5.2–5.6)
  - [ ] 1.4 `src/presentation/scoreViewModel.ts`: summary, notices and measure-by-measure grid with accessible labels (Req 3, Req 4)
  - [ ] 1.5 Unit tests incl. both bundled samples and the no-"So" check (Req 5.8)
- [ ] 2. Import state
  - [ ] 2.1 `src/state/importState.ts`: pure reducer (idle, loading, loaded, error; keeps the previous score on failure; ignores stale results) and error-guidance mapping (Req 1.3–1.6)
  - [ ] 2.2 Unit tests
- [ ] 3. Components and app
  - [ ] 3.1 `src/components/ScoreImport/ImportPanel.tsx`: file picker, drop zone, sample list, status and errors (Req 1, Req 2)
  - [ ] 3.2 `src/components/ScoreView/ScoreView.tsx` (+ small subcomponents): summary, notices, grid (Req 3, Req 4)
  - [ ] 3.3 `src/App.tsx` wiring with `useReducer`; remove the static `ScorePreview` mock-up
  - [ ] 3.4 Styles: mobile-first, 44 px targets, light/dark (Req 6)
- [ ] 4. Verification
  - [ ] 4.1 Offline: strict type check (with React declarations), unit tests
  - [ ] 4.2 Real browser: import each sample, a `.mxl` file, a rejected file; check no horizontal scroll at 320 px; screenshots
  - [ ] 4.3 Independent review by `solfa-reviewer`; fix material findings
  - [ ] 4.4 With dependencies installed: `pnpm exec tsc -b`, `pnpm run lint`, `pnpm test`, `pnpm run build` (pending registry access)
