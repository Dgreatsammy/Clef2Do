# Clef2Do

**Live application:** https://solfa-studio.oluwaseunsdr.workers.dev/

Clef2Do, formerly Solfa Studio. Clef2Do is a browser-only app for choir practice. It reads a MusicXML score and shows it in movable-do sol-fa, bar by bar and beat by beat, with one row per SATB voice, playback of each part, transposition and printing. It is built with React, Vite and TypeScript. There is no backend, no account and no upload: score files are read and processed on the device.

Supported score formats: MusicXML (`.musicxml`, `.xml`) and compressed MusicXML (`.mxl`). PDFs and images cannot be read; convert them to MusicXML first (the app explains how).

This is a beta. Read the known limitations below before relying on it.

## Setup

Requirements: Node `^22.12.0 || >=24.0.0` (see `engines` in `package.json`) and [pnpm](https://pnpm.io/).

```sh
pnpm install --frozen-lockfile
pnpm dev                 # development server
pnpm test                # unit tests (vitest)
pnpm exec tsc -b         # type-check
pnpm run lint            # eslint
pnpm run build           # type-check and build into dist/
pnpm preview             # serve the production build locally
```

See `docs/TESTING.md` for the corpus variables, the manual checklist and known limitations.

Some tests read real-world score collections that are not part of this repository. They skip themselves unless the matching environment variable points to a local directory: `SOLFA_CORPUS_DIR` and `SOLFA_MAIALIB_DIR` (importer compatibility), `SOLFA_COMPACT_CORPUS_DIR` (compact notation and markings) and `SOLFA_W3C_SUITE_DIR` (markings). The hand-written tests always run.

## Importing scores

- Accepted files: `.mxl`, `.musicxml` and `.xml`, up to 20 MB. Empty files are refused.
- The built-in samples are Alleluia and Evening Song.
- Some MusicXML structures are rejected with a message that names the part and measure, for example voices that move between staves, more than four voices on a staff, unpitched notes and notes without a duration.
- A prominent "Browse files" button opens a MusicXML or MXL file from your device. Where the browser supports it, "Choose a folder" lists the music files inside one folder you pick; Clef2Do sees only that folder. The Help page explains MusicXML and MXL, how to export from MuseScore, and that PDFs and images cannot be read yet (D-091). The Music Practice Library, on the Find a Score page, holds nine hymns and carols with clear licences (CC0, CC BY 3.0 or public domain), searched on the device and fetched only when you press "Load into Clef2Do"; each card shows the title and that button, and the sources and licences are in a collapsed section at the bottom of the page and in `docs/music-library-sources.md`. Some are simple piano arrangements, not choir scores.

## Pages and navigation (D-106)

The site has five pages, chosen with hash routes so no server setting is involved: Home (`#/`), Practise (`#/practise`), Find a Score (`#/find`), Hymns (`#/hymns`) and Help (`#/help`). Practice links such as `#sample=alleluia&part=Alto` and `#library=<id>` keep their format and open Practise. An unknown hash opens Home. The score you are practising, its playback settings and My part stay in memory when you visit another page; playback pauses when you leave Practise. A short quick-start card shows on a first visit (on Home behind a "Quick start" button, to keep the front page short) and can be reopened from Help or the navigation. A practice link pasted into a tab that is already open loads at once when no score is on screen, and asks "Load / Cancel" first when one is.

## Features

- Octave-aware sol-fa: marks after the syllable show the register (`d'` one octave up, `d,` one octave down, unmarked = the tonic pitch nearest the median sounding pitch of that voice (a tie picks the lower tonic), so each part has its own reference and the same music in another key reads identically), taken from the sounding pitch (D-058, amended and clarified 2026-11-19).
- Selectable themes (Appearance section): the standard theme plus Christmas, Halloween, Easter and Holiday, each with light and dark colours that follow the device. You choose the theme; it is saved on this device and never changes by date. Decorations are small inline graphics, and print stays black on white.
- One sol-fa layout, the compact notation (the Standard layout and its style control were removed, D-089). It uses Tonic Sol-fa symbols, the chromatic syllables `de ri me fi se le moh loh toh`, rests, tie arcs, and fermata, barline, repeat, ending and navigation markings shown as annotations.
- Transposition that keeps movable-do relationships.
- Instrument choice for playback: Synth, Pipe Organ and **Choir Voice (prototype, D-105)**. Choir Voice is a formant synthesis that sings one vowel (Ah, Oo or Mm, chosen next to the instrument) on every note, with a voice range chosen per part. It is vowel-only (no lyrics are sung), loads as a separate small file the first time it is chosen, works offline, and its quality has not been validated by listening: no person has heard it yet, and Mm is our own model.
- Playback with tempo, solo by voice name, Soprano, Alto, Tenor, Bass where the score has them (select several to hear them together; none selected plays all) and "My part" (D-063). Choosing a part with "My part" plays that part alone; a practice link with `part=` plays the others quieter (D-098).
- A floating practice toolbar (Play, Pause, Stop, Import) at the bottom right, or centred above the transport bar on phones. It shares the playback state and the import panel and hides while a phone keyboard is open (D-059).
- A Back to Top button at the bottom left appears after scrolling down (D-063).
- Sing or hum a melody (button above the score): record one voice from the microphone, see the detected notes, correct pitch and length, listen to the recording and to the notes, then open the melody in the normal score view or download it as MusicXML (D-065, D-066). The recording never leaves the device and the feature works offline. Sensitivity and tempo can be changed and the notes found again.
- Staff notation view (View control: Sol-fa, Staff and sol-fa, Staff). Drawn from the same transposed score, loaded only when chosen, works offline and prints (D-071).
- Print layout.
- Practice links for the built-in samples (`#sample=…`) and for Music Practice Library scores (`#library=<entry id>`), each with optional key (`shift=`) and part (`part=`, a voice such as `Tenor`, or a source part name that is unique in the score) (D-101). An imported or saved score has no link, because nothing is uploaded.
- Hymn catalogue, on the Hymns page (D-104, D-106, D-110). A growing, searchable catalogue of hymns and carols: it says "N hymns available; more coming" and is not the complete CAC hymnbook. It searches by hymn number, title, tune (a hymn can have several tunes, each with its own score), metre (such as 8.7.8.7, CM, LM, SM) and topic, with topic and metre filter chips, instantly on the device. Each hymn says whether its score is SATB (four parts), a piano or other arrangement, or not available. Only a small index is loaded for search (and precached for offline use); a hymn's details load when opened. A "Request or submit a hymn" form saves requests on your device only, lets you edit, delete and export them, and prepares a public GitHub issue (without your name or contact); Clef2Do sends nothing itself. **No CAC hymn numbers or titles are included yet: they need a verified source and rights from the owner.** Owner workflow: `scripts/catalogue-import.mjs`; batches of CAC hymns go through a private staging area (`stage`, `publish`, `report`; D-112) and only verified, authorised hymns reach the app. A tune without a score shows "score not yet available" and a "Request this score" button. What to send: `docs/architecture/CAC-DATA-GUIDE.md`; current state: `CAC-DATA-REPORT.md`. Design: `docs/architecture/CATALOGUE.md`, `cac-catalogue.md`, `cac-catalogue-prototype-data.md`.
- "Feature Requests & Feedback" link (formerly "Suggest a Feature") in the footer to [https://tally.so/r/4a7O8r](https://tally.so/r/4a7O8r). It opens in a new tab and needs internet. The form itself was not opened from the development sandbox.

## Offline behaviour

A service worker caches the app shell, so the app can open and be used offline after a first visit. An imported score is processed in the browser, is never uploaded, and the original file is never modified. A score file you import from your device is kept, as the original file, in this browser's own storage (IndexedDB) so you can open it again after a reload. It is listed under "Saved scores on this device" in the import panel, where you can remove one file or all of them; clearing the site's data in your browser also removes them. At most 20 files are kept (the least recently opened go first), and nothing is saved if the device's storage is full or the browser has no IndexedDB (the score still opens). Nothing opens by itself after a reload. Library scores you have opened before open offline again, because the service worker keeps them in a runtime cache; a library score you never opened needs internet the first time. External links (the Tally form, source sites, Audiveris) need internet.

## Known limitations

- Playback follows repeat signs (with counts), first and later endings, D.C., D.S., Fine and To Coda/Coda (D-062), and does not hold fermatas (U-022). Double and final barlines are drawn but never repeat.
- A pitch with no approved syllable (for example a lowered Re) is shown by its letter name, with a notice.
- Some MusicXML structures are rejected (see Importing scores).
- Barlines inside a measure are named but not drawn at their place in the sol-fa layout.
- The staff ignores the mixer selection and shows every part. On phones, each sol-fa line scrolls sideways inside itself.
- In "both" mode only the sol-fa follows playback; the staff does not.
- The staff has no tuplet brackets, grace notes, C or cut-time symbols or slanted beams. More than 2 voices on one staff can overlap.
- At 360 px every 4-measure sol-fa line scrolls sideways inside its own box (about one measure is visible at a time) while the page itself does not scroll sideways (Phase 0 audit, headless Chromium).
- Mobile file picker: User-reported as tested on a real device, where it works. The device and browser were not stated, so this is not a claim for all phones or browsers.
- A church choir pilot has started (User-reported). No numbers, feedback or results are recorded yet.
- The organ sound and the Choir Voice prototype have not been heard by a person in any recorded test. Choir Voice sings vowels only, and its Mm sound is an unvalidated design. Fermatas are not played.
- The melody recorder ignores the instrument choice.
- Fourscoreandmore.org, musicxml.com and musescore.org were not reachable when the guide was written, so they are listed as not checked (D-056, U-023).

## Microphone transcription: known limitations

- One voice, one note at a time, without accompaniment. Chords, choirs and instruments with several notes at once are not transcribed. There is no harmonisation.
- Recording needs a secure page (https or localhost), a browser with `MediaRecorder` and microphone permission. Without them the app shows a message and the rest still works. Recordings are limited to 60 seconds. Finding the notes runs on the page itself: about a second for a full recording on a computer and longer on a slow phone, during which the page may pause. The exported key signature has no major or minor label, so the score says "mode not specified".
- Use headphones if anything plays while you record, and a quiet room. Phone and laptop microphones differ; very quiet singing needs a higher sensitivity, which can add false notes.
- Tested only with synthesised voices (sine, harmonic-rich and weak-fundamental tones, vibrato up to 50 cents, drift, noise at roughly 20 dB signal to noise, silence, clicks) and a headless Chromium fake microphone. It has not been measured with real singers or on phones. Expect more errors with breathy, very low or very high voices, strong glides and heavy vibrato.
- The same pitch repeated with no gap is split when the voice gets clearly quieter between the notes (a dip of at least 6 dB lasting about 20 ms, as in "la la la"); a smooth legato on one pitch stays one long note, so leave a short pause or a consonant between repeated notes. Repeated notes closer than 0.2 s are not split. Notes shorter than 80 ms are dropped.
- Deep tremolo, where the voice gets about 40% louder and quieter than its average at 4 to 7 times a second, is read as repeated notes and splits one held note into several; up to about 30% it stays one note.
- Rhythm is rounded to sixteenths at one steady tempo guessed from your note lengths. Check the tempo, and expect to correct some lengths. Some lengths appear as ties across a barline. The time signature is always 4/4 and the key is guessed from the notes.
- Singing an octave low is common: use "All notes up an octave".

## Project documentation

`.kiro/steering/` holds the project's steering documents: product, technology, structure, sol-fa rules, the decision log (`decisions.md`) and the implementation manifesto. `.kiro/specs/` holds the specification documents for the import, presentation, playback, transposition and printing, and offline features, plus the real-score compatibility records.

## How Kiro Powered Development

Solfa Studio was developed using Kiro IDE and later Kiro Web Autonomous.

My development environment presented some unusual constraints. I worked on a Windows 10 laptop with an Intel Celeron N3060 processor, 8 GB RAM and a traditional HDD. The hardware limitations meant I could not effectively run Kiro Crew on my device.

There were also recurring power outages and periods when I ran out of mobile data. These interruptions made development particularly challenging when using Kiro IDE. If electricity went out during an implementation, I could be left stranded with unfinished work, waiting for power to return, restarting my computer and spending additional time getting the development environment running again.

**Kiro Web Autonomous became a turning point.**

Its cloud-based working environment allowed me to return to development without depending entirely on my laptop's local resources. After interruptions, I could reopen the workspace, recover the previous working context and continue from where the work had reached. In some cases, completed work from an earlier chat was available to continue from rather than having to restart the implementation.

Kiro's autonomous agents also helped carry out implementation tasks, testing, code changes and Git operations, including commits, pushes and merges used in the deployment workflow.

I used Kiro's steering files and specifications to maintain project direction, structure requirements and guide iterative development. The score-model import specification, for example, follows a requirements-first workflow.

For me, Kiro Web was more than an alternative interface to the IDE. It made sustained software development possible under conditions where unreliable electricity, limited internet data and modest hardware could otherwise have repeatedly interrupted progress.

Solfa Studio is a practical example of how accessible, cloud-based AI development tools can help an individual developer build and deploy a meaningful software product despite significant resource constraints.

Hackathon submission materials (Kiroween, Resurrection category) are in `docs/kiroween/`.

## Deployment

The site is static: Cloudflare Workers Static Assets serves `./dist` (see `wrangler.jsonc`; Worker name `solfa-studio`, no Worker script). The build command is `pnpm run build`. Production is https://solfa-studio.oluwaseunsdr.workers.dev/ and is built by Cloudflare Workers Builds from the `main` branch, with preview builds for other branches. The footer shows `Clef2Do v<version> · <short commit>` so a deployed build can be identified. There are no secrets. Production deploys from `Dgreatsammy/Clef2Do` `main`. Verification, rollback, analytics, the role of the private legacy repository and the custom-domain plan are in `docs/DEPLOYMENT.md`; planned work is in `docs/ROADMAP.md`; the Phase 0 audit is in `docs/audit/PHASE0-AUDIT.md`.

## Privacy, analytics and import statistics

Scores are read on the device and never uploaded. Imported score files are kept only in this browser's storage (IndexedDB database `clef2do-scores`, D-100): they never leave the device, you can remove them in the import panel, and clearing site data also removes them. The app records no analytics by default. A Cloudflare Web Analytics page-view beacon is added only if the site is built with `VITE_CF_BEACON_TOKEN` set. The footer's "Import statistics on this device" panel shows anonymous counts (files tried, opened and failed, by format and by error code) kept in this browser's `localStorage` under `solfa-studio.import-stats`. They hold no file names or contents, are never sent anywhere and can be cleared there (D-097).

## Licence

Clef2Do is released under the MIT licence. See [LICENSE](LICENSE).

## Credits and third-party data

- Choir Voice formant values (bass, tenor, alto and soprano, vowels a and u): Csound manual, Appendix D "Formant Values" ([csound.com/docs/manual/MiscFormants.html](https://csound.com/docs/manual/MiscFormants.html)). The page states no licence; the values are measurements, credited here.
