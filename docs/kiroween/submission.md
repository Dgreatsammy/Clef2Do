# Devpost submission text

Fill `[VIDEO URL]` and `[BLOG URL]` before submitting. Rules details are secondhand; see `submission-checklist.md`.

## Project name

Clef2Do (formerly Solfa Studio)

## Tagline

Turn Sheet Music into Sol-fa

## Category

Resurrection

## Inspiration

Tonic sol-fa is a 19th-century notation system, associated with John Curwen and the 1840s. It is still used by choirs in Africa, the UK and elsewhere. Printed sol-fa hymnals are scarce, while MusicXML staff scores are common and free to export from tools such as MuseScore. A singer who reads sol-fa often has to transcribe a staff score by hand. Clef2Do does that conversion and brings the older notation back for current digital scores.

## What it does

Target users: choir members and leaders who read tonic sol-fa and have a score on a staff.

- Opens MusicXML (`.musicxml`, `.xml`) and compressed `.mxl`, by Browse files, drag and drop, or "Choose a folder" where the browser supports it.
- Converts to compact movable-do sol-fa: `:` beats, `.` half beats, `,` quarter beats, `-` holds, beat dividers, octave marks by actual pitch (Do nearest each part's median pitch).
- Shows the key, and states the mode only when the file states it (otherwise, for example, "2 flats, mode not specified").
- Reads bars as written, the way MuseScore plays them, with notices for irregular bars. Pickups and meter changes are handled. Errors name the rejected file.
- S/A/T/B labels where the source supports it.
- Staff notation (custom SVG renderer) and a combined staff plus sol-fa view. In the combined view the sol-fa follows playback.
- Playback with Synth or Pipe Organ (Web Audio), part mixer and solo, tempo and transpose.
- Melody recorder: sing into the microphone and get sol-fa (tested with synthetic audio only).
- Print / save as PDF with staff systems kept whole, share score, light and dark themes.
- Music Practice Library of 9 clear-rights scores, each with source, licence and attribution: Amazing Grace, Silent Night, Good King Wenceslas, Deck the Halls and We Wish You a Merry Christmas (OpenTiles, CC0, simple arrangements without words); At Calvary and Where You Lead (public domain); For a Thousand Tongues (CC BY 3.0, (c) 2020 C. Michael Pilato); Lift Every Voice and Sing (public domain, encoding CC0; SATB).
- Browser only: React, Vite and TypeScript on Cloudflare Workers Static Assets. It works offline as a PWA after the first load. Nothing is uploaded to a server.

Live app (free, no account): https://solfa-studio.oluwaseunsdr.workers.dev/

## How we built it

A static React + Vite + TypeScript app. A MusicXML importer builds an internal score model. Sol-fa, staff drawing, playback, transposition and printing all read from that one model. Staff notation is drawn by a custom SVG renderer. Audio is synthesised with Web Audio. There is no backend.

Testing: 2279 automated tests pass (137 skipped in the default run). A corpus run over real-world scores (Bach chorales, OpenScore Lieder, maialib, the W3C MusicXML test suite and the owner's private test hymns, which are not in the repository) gives 2414 passed, 0 failed. Of the owner's 17 private hymn files, 16 import and play to the end; one fails with a clear error caused by a fault in the file (two lyrics numbered verse 0 on one note).

## How Kiro was used

The owner's own account is in the README section "How Kiro Powered Development". In short, quoting it: the project was developed with Kiro IDE and later Kiro Web Autonomous, which let the owner continue after power cuts and data shortages on modest hardware; Kiro's autonomous agents "helped carry out implementation tasks, testing, code changes and Git operations"; and steering files and specifications were used "to maintain project direction, structure requirements and guide iterative development."

Artefacts in the repository you can inspect:

- `.kiro/steering/`: `product.md`, `tech.md`, `structure.md`, `solfa-rules.md`, `implementation-manifesto.md` and `decisions.md`.
- `.kiro/steering/decisions.md`: 111 headed entries (94 numbered D-entries and 17 U-entries, counted from the headings), recording choices, reasons and owner approvals.
- `.kiro/specs/`: 16 files across `score-model-import` (requirements, design, tasks, compatibility matrix, real-world corpus record), `score-presentation`, `playback`, `offline-share`, `transpose-print` and `melody-transcription`. The score-model import spec follows a requirements-first workflow.
- Agent-driven implementation with planner, coder and reviewer subagents, one pull request per change, and corpus regression tests.

## Challenges

- Real-world MusicXML varies widely. Exporters disagree on voices, staves, repeats and pickups, so the importer reads bars as written and reports irregular bars instead of guessing.
- Sol-fa needs rules that staff notation does not: movable Do, octave marks, chromatic syllables. These are written down in `solfa-rules.md` and `decisions.md`.
- Development on limited hardware and unreliable power, handled with Kiro Web Autonomous.

## Accomplishments

- A working conversion from staff scores to sol-fa in the browser, with offline use and no upload.
- A corpus run over real-world scores with 0 failures, and 16 of 17 private hymn files importing and playing to the end.
- A documented decision trail.

## What we learned

Writing the rules down first (steering, specs, decisions) kept agent work consistent across many changes. Testing against real files found problems that hand-made examples did not.

## Known limitations

- The staff view ignores the mixer; in the combined view only the sol-fa follows playback.
- Tuplets, grace notes and slanted beams are not drawn. More than 2 voices on a staff can overlap.
- Wide bars scroll sideways on phones. The mobile picker has not been tried on a real phone. The folder picker has only been tested in Chromium.
- Fermatas are not held.
- Transcription was tested with synthetic audio only.
- Playback was verified by analysis and offline render. Owner listening is a pending step.
- Only one SATB score is in the library.

## What's next

Draw tuplets and grace notes, make the staff follow the mixer and playback, test on real phones and with real singers, and add more SATB library scores.

## Built with

React, Vite, TypeScript, Web Audio API, SVG, Vitest, Cloudflare Workers Static Assets, a service worker (PWA), Kiro (IDE and Web Autonomous).

## Pre-existing code disclosure

No code existed before 2026-11-12, when the repository was created (first commit 47e147c). Third-party libraries come from the package manager (see `package.json` and `pnpm-lock.yaml`). Third-party data: the nine library scores, with sources and licences in `docs/music-library-sources.md`. Test corpora (Bach chorales, OpenScore Lieder, maialib, W3C MusicXML test suite) are used locally for testing and are not in the repository.

## Links

- Live app: https://solfa-studio.oluwaseunsdr.workers.dev/
- Repository: [REPO URL, public; see blocker in `submission-checklist.md`]
- Demo video: [VIDEO URL]
- Blog post: [BLOG URL]
- Licence: MIT (`LICENSE`)
