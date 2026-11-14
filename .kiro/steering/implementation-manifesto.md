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

## 7. Source control

- Preserve all existing work and do not overwrite unrelated changes.
- Commit approved work to the existing feature branch and keep its pull request (PR #1) up to date. The sandbox policy does not permit direct commits to `main`; work reaches `main` by merging the pull request.
