# Solfa Studio

Solfa Studio is a browser-only app for choir practice. It reads a MusicXML score and shows it in movable-do sol-fa, bar by bar and beat by beat, with one row per SATB voice, playback of each part, transposition and printing. It is built with React, Vite and TypeScript. There is no backend, no account and no upload: score files are read and processed on the device.

This is a beta. Read the known limitations below before relying on it.

## Setup

Requirements: Node `^22.12.0 || >=24.0.0` (see `engines` in `package.json`) and [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm dev            # development server
pnpm test           # unit tests (vitest)
pnpm run lint       # eslint
pnpm run build      # type-check (tsc -b) and build into dist/
pnpm preview        # serve the production build locally
```

Some tests read real-world score collections that are not part of this repository. They skip themselves unless the matching environment variable points to a local directory: `SOLFA_CORPUS_DIR` and `SOLFA_MAIALIB_DIR` (importer compatibility), `SOLFA_COMPACT_CORPUS_DIR` (compact notation and markings) and `SOLFA_W3C_SUITE_DIR` (markings). The hand-written tests always run.

## Importing scores

- Accepted files: `.mxl`, `.musicxml` and `.xml`, up to 20 MB. Empty files are refused.
- PDF files are refused and never read. The app explains how to convert a PDF to MusicXML on your own computer with Audiveris.
- Some MusicXML structures are rejected with a message that names the part and measure, for example voices that move between staves, more than four voices on a staff, unpitched notes and notes without a duration.
- A "Find music to practise" guide in the import panel explains MusicXML and links to sources and starter scores. Only OpenScore Lieder on GitHub has been checked. Its starter songs are for voice and piano. No verified SATB or hymn starter set exists yet.

## Features

- Octave-aware sol-fa in both styles: marks after the syllable show the register (`d'` one octave up, `d,` one octave down, unmarked = the tonic pitch nearest the median sounding pitch of that voice (a tie picks the lower tonic), so each part has its own reference and the same music in another key reads identically), taken from the sounding pitch (D-058, amended and clarified 2026-11-19).
- Selectable themes (Appearance section): the standard theme plus Christmas, Halloween, Easter and Holiday, each with light and dark colours that follow the device. You choose the theme; it is saved on this device and never changes by date. Decorations are small inline graphics, and print stays black on white.
- Standard and compact sol-fa notation styles. Compact style uses Tonic Sol-fa symbols, the chromatic syllables `de ri fi se le moh loh toh`, rests, tie arcs, and fermata, barline, repeat, ending and navigation markings shown as annotations.
- Transposition that keeps movable-do relationships.
- Playback with tempo, solo (select several parts to hear them together; none selected plays all) and "My part" (D-063).
- A floating practice toolbar (Play, Pause, Stop, Import) at the bottom right, or centred above the transport bar on phones. It shares the playback state and the import panel and hides while a phone keyboard is open (D-059).
- A Back to Top button at the bottom left appears after scrolling down (D-063).
- Print layout.
- Practice links.
- "Suggest a Feature" link in the footer to [https://tally.so/r/4a7O8r](https://tally.so/r/4a7O8r). It opens in a new tab and needs internet. The form itself was not opened from the development sandbox.

## Offline behaviour

A service worker caches the app shell, so the app can open and be used offline after a first visit. Imported scores stay on the device and are not saved across reloads, so a score must be imported again after reloading. External links (the Tally form, source sites, Audiveris) need internet.

## Known limitations

- Playback follows repeat signs (with counts), first and later endings, D.C., D.S., Fine and To Coda/Coda (D-062), and does not hold fermatas (U-022). Double and final barlines are drawn but never repeat.
- In the standard style, chromatic and minor-key notes keep their letter names. Only the compact style has the chromatic syllables (D-054).
- Compact style shows a pitch with no approved syllable (for example a lowered Re) by its letter name, with a notice.
- Some MusicXML structures are rejected (see Importing scores).
- Barlines inside a measure are named but not drawn at their place in the compact style.
- Fourscoreandmore.org, musicxml.com and musescore.org were not reachable when the guide was written, so they are listed as not checked (D-056, U-023).

## Project documentation

`.kiro/steering/` holds the project's steering documents: product, technology, structure, sol-fa rules, the decision log (`decisions.md`) and the implementation manifesto. `.kiro/specs/` holds the specification documents for the import, presentation, playback, transposition and printing, and offline features, plus the real-score compatibility records.

## Deployment

The site is static. `wrangler.jsonc` configures Cloudflare Workers Static Assets with `./dist` as the asset directory and no Worker script. Production is deployed from the `main` branch by Cloudflare's Git integration.

## Licence

No licence has been chosen yet.
