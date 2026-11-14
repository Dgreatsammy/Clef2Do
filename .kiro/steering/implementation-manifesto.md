# Solfa Studio — Implementation Mandate

**Status:** Governing project document  
**Recorded:** 2026-11-14  
**Authority:** The project owner's execution directives of 2026-11-13 and 2026-11-14

> **Provenance note.** The owner referred to a "Solfa Studio Implementation Manifesto" provided in the project conversation. Its original text was not available in the repository or in the working session. This document records the binding content of the two execution directives that were given, in the owner's terms, so that the mandate is preserved in the repository. If the original manifesto text is supplied later, it should be added here and takes precedence where it differs.

---

## 1. Mandate

- The agent is implementing Solfa Studio, not planning it. It owns implementation and delivery.
- The goal is a complete V1, delivered in verified increments.
- The owner is informed at meaningful milestones, with a concise report of what was implemented, what was tested, what is usable and what remains.

## 2. Delivery order

1. Get the application to build, launch and display the real Solfa Studio interface.
2. Then the dependent features, in order:
   - MusicXML/MXL import and musical score parsing;
   - movable-do conversion and score presentation;
   - SATB practice and playback: solo, mute, tempo and looping;
   - transposition, printing and offline support;
   - the remaining V1 requirements.

## 3. Execution rules

- Do not create another planning exercise or repeat completed investigations.
- Do not ask the owner to supervise routine work, and do not stop after each task to request confirmation.
- Resolve routine technical and specification issues autonomously, using existing project decisions wherever possible. Record significant decisions in `decisions.md`; the owner may override them.
- Do not claim a feature works unless it has been verified. Report verification evidence accurately, including what has not been verified.
- Do not introduce unnecessary dependencies or architecture changes. Preserve the lightweight, browser-first, offline-capable design.
- Do not silently invent musical conventions. Unresolved display conventions stay isolated behind a configurable presentation layer until decided.
- Escalate only genuine blockers that need the owner's authority or access that cannot be obtained otherwise.
- If one approach fails, investigate and pursue a reasonable alternative instead of repeatedly retrying it. Do not repeat failed registry requests, and do not switch to unrestricted internet access without authorisation.
- Keep working across independent tasks wherever safe and useful.

## 4. Roles

- `solfa-builder` implements; `solfa-reviewer` independently reviews. The coordinating agent assigns work, avoids duplicating it, verifies results and fixes material review findings before declaring a milestone complete.

## 5. Verification

- Run the available tests, type checks, lint and production builds, and address failures rather than only reporting them.
- Maintain accurate task status and evidence of verification in the spec task lists.

## 6. Release gate (owner directive, 2026-11-14)

- V1 SHALL NOT be marked complete until the project's real dependencies install from the npm registry and the real React/Vite project passes, with no errors: `pnpm exec tsc -b`, `pnpm run lint`, `pnpm test` (Vitest 5.1.0 with happy-dom) and `pnpm run build` (including the chunk checks of score-model-import task 8).
- Offline evidence (the global `tsc`, the Vitest-compatible `node:test` shim, minimal React declarations and the React-compatible browser runtime) supports development but does not satisfy this gate.
- Dependency access uses only narrowly scoped npm registry access (the "Common dependencies" level or an allow-list entry for the registry). Unrestricted internet access is not requested.
- While the registry stays blocked, independent work continues, and each report states the precise blocker instead of claiming verification.

### Release gate status (2026-11-14)

**Passed.** With registry access restored, `pnpm install --frozen-lockfile` installed the locked dependencies (pnpm 12.18.0, Node v22.23.4; React 19.3.1, Vite 8.3.7, Vitest 5.1.0, happy-dom 21.0.4, TypeScript 6.0.3, ESLint 10.14.0). fast-check 4.10.2 was added with an exact pin (D-040).

First real run, before fixes: `tsc -b` passed; `lint` failed (1 error, `no-useless-assignment` in `src/share/shareScore.ts`); `pnpm test` failed (24 of 611 tests in 4 files). Causes and fixes (commit bac778e and later):
- happy-dom 21.0.4's `getElementsByTagNameNS('*', …)` matches nothing, and its XML parser does not emit `parsererror` for these inputs the way browsers do, so `.mxl` container lookup and malformed-XML detection failed. `src/import/xmlDom.ts` now walks the tree by `localName` (`findDescendant`, `hasParserError`); `validateXml.ts` and `decompressMxl.ts` use it. Behaviour in Chromium was re-verified against the real build (namespaced `.mxl` imported, malformed XML rejected).
- A test read its source with `new URL(..., import.meta.url)`, which is not a `file:` URL under Vitest 5; it now uses `import.meta.dirname`.
- The lint error was a redundant initial assignment.

Final run (all four commands separately, no settings or tests weakened): `pnpm exec tsc -b` exit 0; `pnpm run lint` exit 0; `pnpm test` 41 files, 643 tests passed (including the eight property-test files of score-model-import task 10); `pnpm run build` exit 0 with separate parser, sample and audio-engine chunks, and `dist/sw.js` lists every output file. Browser verification of the real build (offline reload, update notice, sharing, practice links, imports, playback, 320 px layout) is recorded in `offline-share/tasks.md` task 4.

### Final release-readiness status (2026-11-14)

**Printing verified on the real build.** Chromium headless shell (Playwright build 1232) loaded `dist/` from a local static server, used the app's own Print control (`window.print` replaced by a no-op so the app's part marks stay in place) and rendered A4 PDFs with `page.pdf`. Text positions were read back from each PDF with pdf.js in a scratch folder outside the repository (not a project dependency).

| Scenario | Pages | Result |
|---|---|---|
| Alleluia, all parts | 1 | measures 1–8 once each, S/A/T/B rows 8 each |
| Alleluia, Alto only | 1 | 8 measures, only A rows; 24 other rows marked hidden |
| 64-measure score, all parts | 4 | p1 m1–17, p2 m18–38, p3 m39–55, p4 m56–64; every page has as many S, A, T and B rows as measures |
| 64-measure score, Tenor only | 2 | p1 m1–50, p2 m51–64; only T rows |
| 64-measure score, all parts, dark colour scheme | 4 | same pagination as light |

On every page the four part rows of each measure are together, so no measure is split. All measures appear once, in order. Under print media in light and dark schemes, the body is white, all score text is `rgb(0, 0, 0)`, there are no non-white backgrounds (the rest hatching is decorative), the app chrome is hidden, measures use `break-inside: avoid`, and rests print the word "rest". `afterprint` cleared every part mark. Screenshots and PDFs are in the session artifacts.

**PR #1:** open, not a draft, base `main`, head `0fc8f75`, 27 commits, GitHub reports `mergeable: true`, `mergeable_state: clean`, no conflicts, `main` has no commits missing from the branch. The repository has no GitHub Actions workflows and the head commit has no check runs; reading legacy commit statuses returned HTTP 403. `main` is not protected. No reviews or review comments.

**Not verified:** physical printers and the print dialogs of Safari and Firefox (the PDF route uses Chromium's print layout); installability; `navigator.share` on a real phone; Safari and Firefox generally.

**Readiness:** V1 meets the release gate and the browser checks above. Merging PR #1 is the owner's decision.

## 7. Source control

- Preserve all existing work and do not overwrite unrelated changes.
- Commit approved work to the existing feature branch and keep its pull request (PR #1) up to date. The sandbox policy does not permit direct commits to `main`; work reaches `main` by merging the pull request.
