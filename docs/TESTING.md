# Testing

## Commands

```sh
pnpm install --frozen-lockfile   # exact dependencies from pnpm-lock.yaml
pnpm exec tsc -b                 # type-check
pnpm run lint                    # eslint
pnpm test                        # vitest --run (all hand-written tests)
pnpm run build                   # tsc -b and vite build into dist/
pnpm preview                     # serve dist/ locally
git diff --check origin/main HEAD
```

A plain `pnpm test` runs the hand-written suite. Tests that need external files skip themselves and are reported as skipped.

## Corpus environment variables

These point at local collections that are not in the repository. Each is optional; the matching tests skip when it is unset.

| Variable | Used for |
|---|---|
| `SOLFA_CORPUS_DIR` | Importer compatibility over a folder of MusicXML and MXL files |
| `SOLFA_MAIALIB_DIR` | Importer compatibility over a Maialib example set |
| `SOLFA_COMPACT_CORPUS_DIR` | Compact notation and marking checks over a folder of scores |
| `SOLFA_W3C_SUITE_DIR` | Markings checked against the W3C MusicXML test suite |
| `SOLFA_REAL_HYMNS_DIR`, `SOLFA_REAL_HYMNS_NEW_DIR`, `SOLFA_REAL_HYMNS_CORRECTED_DIR` | Real-hymn regression tests (see below). The third holds the corrected copies (`private-hymn-P-corrected.xml`, `private-hymn-Q-corrected.mxl`) |
| `SOLFA_LIBRARY_SRC_DIR`, `SOLFA_LIBRARY_WRITE` | Library maintenance scripts, not normal runs |

Example:

```sh
SOLFA_CORPUS_DIR=/path/to/corpus SOLFA_MAIALIB_DIR=/path/to/maialib \
SOLFA_COMPACT_CORPUS_DIR=/path/to/compact SOLFA_W3C_SUITE_DIR=/path/to/w3c pnpm test
```

## Private real-hymn fixtures

The real-hymn tests (`src/import/__tests__/realHymns.test.ts`) read hymn files that belong to the project owner. They are **not in this repository** and must never be committed. They skip unless `SOLFA_REAL_HYMNS_DIR` (and `SOLFA_REAL_HYMNS_NEW_DIR`, `SOLFA_REAL_HYMNS_CORRECTED_DIR`) is set. In this public repository the tests refer to the files by neutral names (`private-hymn-A` and so on), so they will not match the original files by name. Running them against the originals needs the private repository's version of the test files, or a renamed copy of the files. This is known and left as is.

## Real-hymn status

Private hymn files (not in the repository), by title. "Automated" means a script compared the app with an independent reading of the XML; "visual" means someone looked at a rendering; "listening" means someone heard it. **Listening: none, for every row.** Visual: one rendering of the double-dot fix (Hark! The Herald Angels Sing, large arrangement) was looked at; nothing else was reviewed by eye. The stage 2 scripts are not committed; the committed checks are `realHymnStaff.test.ts` (noteheads, dots, verification attributes) and the existing real-hymn tests.

| Title | Imports | Parts | Measures | Sounding notes | Sol-fa verified | Staff verified | Playback verified | Remaining limitations |
|---|---|---|---|---|---|---|---|---|
| Regent Square | yes | 4 | 12 | 187 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Dix | yes | 4 | 12 | 181 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Away in a Manger | yes | 4 | 17 | 176 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Yorkshire | yes | 4 | 48 | 482 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Ding Dong Merrily on High | yes | 7 | 16 | 594 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Voices 3 and 4 on one staff are drawn approximately (notice shown). Repeats are followed in playback. |
| St Catherine | yes | 4 | 24 | 202 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Joy to the World | yes | 5 | 26 | 252 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 11 cue notes are shown and played as rests (D-046). Importing since stage 1 (D-103, four lyric lines kept). |
| Glory to God | yes | 10 | 56 | 1116 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Measure rests in 6/8 are drawn as dotted-half rests (D-069). 8 grace notes not drawn or played. 8 fermatas not held. Two parts are senza misura and take the 6/8 beat grid. |
| God Rest You Merry, Gentlemen | yes | 7 | 20 | 284 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Bar 7 is read as written (D-090). |
| Good King Wenceslas (arrangement 1) | yes | 5 | 85 | 1031 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Voices 3 and 4 drawn approximately. |
| Good King Wenceslas (arrangement 2) | yes | 15 | 85 | 1788 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 19 fermatas not held. Chord notes written in another voice join the voice of the note they are stacked on (D-048). |
| Hark! The Herald Angels Sing (large arrangement) | yes | 27 | 671 | 5874 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Measure rests in 6/8 and similar are drawn as note-value rests (D-069). 42 grace notes not drawn or played; 372 cue notes drawn and played as rests; 27 fermatas not held. Staff highlight during playback was not sampled (124 systems). |
| Hark! The Herald Angels Sing (SATB) | yes | 4 | 20 | 289 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Joyful, Joyful | yes | 4 | 16 | 248 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| Faith of Our Fathers | yes | 4 | 24 | 412 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | None found beyond the general limits below. |
| I Am Happy in Him (original, .xml) | yes | 4 | 17 | 267 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | Tie F4 in measure 9 skips a chord: drawn and played as a tie to nothing plus an unmatched stop. The original does not state the 6/8 at measure 10 (see the corrected copies); the meterChange notice from stage 1 applies. |
| I Am Happy in Him (original, MuseScore .mxl) | yes | 4 | 17 | 267 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 10 hidden rests (print-object="no") are not drawn. Same as the .xml original. |
| I Am Happy in Him (corrected, .xml) | yes | 4 | 17 | 267 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 6/8 stated at measure 10 is drawn and the beat grid follows it. |
| I Am Happy in Him (corrected, .mxl) | yes | 4 | 17 | 267 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 6/8 stated at measure 10 is drawn and the beat grid follows it; 10 hidden rests not drawn. |
| Lift Every Voice and Sing (library) | yes | 4 | 32 | 388 | earlier stages (not re-run in stage 2) | automated (stage 2): noteheads, accidentals, durations, dots, rests, clefs, key and time signatures, barlines | automated (stage 2): note onset and length at 120 BPM, Synth and Pipe Organ, play order, solo and My part | 4 fermatas not held. |

What the stage 2 numbers mean: for all 20 files, every XML notehead was found in the staff at the right pitch, with the right accidental, duration and dots (100 %); every XML rest was drawn, except hidden rests; every sounding note was scheduled once, at the expected onset and length within 1 ms, with tied notes not re-struck and no extra events. Notes followed by the same pitch are 70 ms shorter by design (D-094). Fermatas are not held (U-007), a documented difference, not a bug. The staff of the two I Am Happy in Him originals and the corrected copies differ only by the 6/8 time signature at measure 10 and the matching beat grid.

Defect found by the staff check: a double-dotted note or rest was drawn with one dot (found on 224 rests of the large Hark! arrangement). Fixed, with synthetic and real-hymn tests.

Not verified: the owner's private WAV renders of I Am Happy in Him were not used as a reference. Only their length agrees with the scheduler (43 beats at 80 BPM is 32.25 s; the files are 33.3 s). A coarse spectral probe of the note frequencies was inconclusive in four-voice polyphony, so no note-level claim is made.

## Audio checks (Choir Voice prototype, D-105)

No person has listened to the Choir Voice sound. Everything below is objective, and the automated parts run in `pnpm test`.

**Automated (vitest, no sound):**

- `src/audio/__tests__/choirVoice.test.ts`: the vowel tables against the Csound values, the Mm model, voice-range selection, the loudness model, the envelope (no step, silent at both ends, ends at the written end, legato crossover sums to one), the bank per part, vibrato, the voice cap.
- `src/audio/__tests__/choirVoiceEvents.test.ts`: the real engine and scheduler drive a recording fake of the audio graph (`fakeAudio.ts`). For Lift Every Voice and Sing (`public/library`) and both built-in samples, Choir Voice starts exactly the notes Synth starts (pitch, onset within 1 ms, end), ties are one note, rests and repeated-note gaps are silent, chords start together, Solo and My part set the part gains, and Synth and Pipe Organ build no filters.
- `src/state/__tests__/choirVowelPreference.test.ts` and `src/components/PlaybackControls/__tests__/choirVowelControl.test.ts`: the stored vowel, and the select that appears only for Choir Voice.

**Rendered audio (manual, headless Chromium, not part of `pnpm test`):** the voice code is rendered with an `OfflineAudioContext` (22.05 kHz mono for analysis files) from notes taken from the real scheduler, and analysed with Python's standard library. Checks and last results (D-105, section 8.4 of `docs/research/voice-feasibility.md`):

| Check | Result |
|---|---|
| Fundamental error, 12 sustained notes (target within 5 cents, vibrato averaged) | -1.5 to 0.0 cents |
| Spectrum against the intended formants | 0.2 to 0.9 dB RMS difference; Ah, Oo and Mm differ in centroid, low-frequency share and 1.0 to 1.4 kHz level |
| Clicks (largest sample step at attack and release against steady state) | at most 1.01 times |
| Peak level, four parts and a chord | at most 0.82, no clipped sample |
| RMS against Synth | 0.8 to 1.1 dB lower (chord), 1.7 to 2.5 dB lower (hymn passage) |
| Render speed, four parts, 48 kHz | 40 times real time (Synth 235, Organ 80), one desktop-class core |

Browser checks at 360 and 1280 px (production build, `vite preview`): the instrument and vowel selects are 44 px high, labelled and inside the viewport with no sideways page scroll; the AudioContext is created only inside the Play click; Alleluia plays to the end at 240 BPM and the highlight visits all 128 beat cells; with the service worker active, after one visit and then going offline and reloading, choosing Choir Voice is served from the service worker cache (the `choirVoice-*.js` chunk is in the precache list) and playback runs to the end. Main-thread task time while playing four parts is 16 ms per second at normal speed and 56 ms per second with the CPU throttled 4 times (Synth: 54), measured with the Chrome DevTools Protocol. That is emulation of the page's main thread only, not a real phone, and it does not slow the audio render thread.

Not done: any listening test, a real phone, Safari or Firefox. The manual checklist above should be extended with a listening step once choir members can judge the sound.

## Manual checklist

Run on a production build (`pnpm run build`, then `pnpm preview`) at desktop width (1280 px) and phone width (360 px).

- [ ] **Import:** a `.mxl`, a `.musicxml` and a `.xml` file open. A `.txt` file shows a clear error and the previous score stays.
- [ ] **Sol-fa:** four measures per line; rows S, A, T, B where the score has them; syllables, octave marks, rests and ties look right against the notation.
- [ ] **Staff:** the staff view and the "Staff and sol-fa" view draw the same music.
- [ ] **Playback:** Play, Pause and Stop work; playback reaches the end; the highlight follows. Try each instrument; with Choir Voice try Ah, Oo and Mm, and listen for clicks, wrong notes, pumping at note joins and a harsh or buzzy sound (not yet listened to by anyone).
- [ ] **Solo / My part:** pressing Solo Alto makes the other voices silent. Choosing a part with "My part" does the same (the other voices are muted, D-098). A practice link (`#sample=…&part=…` or `#library=…&part=…`) plays the other voices quieter, at 0.25.
- [ ] **Tempo:** changing BPM changes the speed.
- [ ] **Transpose:** the key label changes and the syllables stay the same.
- [ ] **Print:** the print preview is black on white with controls hidden.
- [ ] **Share:** a practice link opens the same sample, key and part. For a library score, "Copy link" gives `#library=<entry id>&shift=…&part=…`; opening it in a fresh browser loads that score (needs internet the first time), applies the key and plays the chosen part at full level and the others at 0.25. An unknown id or part shows a short notice and the app still works. A score imported from a file shows no "Copy link" (D-101).
- [ ] **Offline:** after one visit, turn the network off and reload; the app opens and a library score you opened before still opens.
- [ ] **Mobile:** buttons are reachable, the floating toolbar does not hide content, and the footer build marker and "Import statistics on this device" panel are readable.
- [ ] **Footer:** it shows `Clef2Do v<version> · <short commit>`. Opening "Import statistics on this device" shows counts, says they stay on the device, and Clear empties them.

### Navigation checklist (D-106)

- [ ] **Links:** Home, Practise, Find a Score, Hymns and Help each open their page; the current link has `aria-current="page"`; the title in the browser tab changes; keyboard focus lands on the page heading. The first Tab on a page reaches "Skip to main content".
- [ ] **Back and Forward** move between the pages visited, including from a practice link. An unknown address such as `#/nothing` opens Home.
- [ ] **Home** has no score list or catalogue, names only MusicXML and MXL, says PDF and photo reading is planned and that scores stay on the device. The Quick start guide sits behind a "Quick start" button on Home. Measured on the built site in headless Chromium (document height; "first screen" is the bottom of the Start practising button):

  | Viewport | Before (4a6ce4b), first visit / guide dismissed | After, first visit / guide dismissed | Start practising ends at | Footer |
  |---|---|---|---|---|
  | 360×740 | 1,612 / 1,267 px | 946 / 894 px | 378 px (before: 774 first visit) | 407 → 288 px |
  | 1280×800 | 1,255 / 1,054 px | 913 / 853 px (1.14 / 1.07 viewports) | 339 px (before: 540 first visit) | 438 → 298 px |

  At 1280 the name, purpose, Start practising and the navigation are above the fold. The first-visit height is larger than the dismissed one by the Quick start button only.
- [ ] **State:** import a file on Practise, choose My part, press Play, open Find a Score. Playback pauses and no floating toolbar shows. Return to Practise: the same score, part and tempo are there, and Play continues from the position.
- [ ] **Find a Score:** opening it loads nothing. Cards show a title and "Load into Clef2Do". Search narrows the list. Loading opens Practise with that score; with a score already loaded, a line says it will be replaced. "Sources and licences" at the bottom lists each score's credit. A file that fails to load keeps you on the page, names the previous score and offers Try again.
- [ ] **Hymns:** search by title, number, tune and metre. Only Lift Every Voice and Sing says "SATB score (4 parts)" and offers "Practise SATB"; piano arrangements say "not SATB" and offer "Open score"; hymns without a score offer nothing.
- [ ] **Help** has nine topics. **Quick start** shows on a first visit, stays closed after "Got it", and reopens from Help and from the "Quick start" link.
- [ ] **Offline:** after one visit, each route reloads with the network off. No page scrolls sideways at 360 px.
- [ ] **Practice link in an open tab:** with no score loaded, paste `#library=lift-every-voice-and-sing&part=Tenor` into the address bar of an open tab: Practise opens with that score and Tenor chosen. With a score loaded, paste another link: a line says it would replace the score, with Load and Cancel. Cancel keeps the score; Load replaces it. A route such as `#/find` never asks.
- [ ] **Print (D-086, D-095):** with a score loaded, in each view (Sol-fa, Staff, Staff and sol-fa), print to A4 portrait. Only the score title, its facts (measures, time, key, parts), the notices and the notation print; the navigation, skip link, page heading, guide, "Currently loaded" line, link notices, footer (theme, feedback, import statistics, build marker), buttons, saved scores, the library, the floating toolbar, the transport and Back to top do not. No measure or staff system is cut by a page break, and sol-fa prints four measures per line even from a phone. Headless Chromium (A4, `emulateMedia print`, `page.pdf`) on Lift Every Voice and Sing, loaded from Find a Score and as an imported file, from 360 and 1280 px windows: Sol-fa 2 pages, 8 systems of 4; Staff 6 pages, 11 systems; Staff and sol-fa 7 pages; nothing outside the score visible, no box taller than a page. Not checked on a physical printer or in a PDF viewer.

## Review resolution (site navigation branch)

Findings from the independent review of the first navigation commit, and where each is covered.

| # | Finding | Resolution and test |
|---|---|---|
| 1, 2 | A practice link still loading, or an older import, could replace a newer score; a stale import was saved and opened Practise | Every link and user load bumps a sequence number that a waiting link checks after each await; a link waits for an import in progress; `run()` returns true only when its result was accepted. `src/__tests__/appLinkRace.test.ts` (26 cases, each checked to fail with its guard disabled) |
| 3, 4, 5 | Print from another page printed that page; `.page` stayed a flex column | Print hides every page but Practise, shows Practise even when it is hidden on screen, and makes `.page` a block. `src/print/__tests__/printPages.test.ts` runs the selectors on real elements; the rendered page counts are in the Print checklist item |
| 6 | No length cap in `parsePracticeLink`; an unknown `#sample` was silent | One shared 400-character limit; an unknown sample name shows the same notice as an unknown library id |
| 7, 8, 9 | Duplicate ids, skipped heading levels, dead CSS, Quick start did nothing when the guide was open | `useId`; h2 then h3 with the old sizes kept; the rule removed; Quick start scrolls to the guide and focuses its heading |
| 10 | Find or Hymns Load replaced a microphone melody with one press | A question (Load or Cancel) appears on the page first. Every score-loading route asks before replacing a microphone melody: file picker, drop and folder, retry, saved score, sample, new recording, open-tab link, Find and Hymns. The first-load link does not, because a fresh page has no melody. This is a design choice for the owner to confirm (D-106 item 11) |
| 11, 12 | Test gaps; a hidden page was measured at width 0 | New race, Back, same-hash, StrictMode, `suspended` and zero-width tests. A page that is not shown keeps its earlier cut and refits when shown, before the scroll position is restored |
| 13 | D-106 items out of order | Renumbered 1 to 11 |

## Known limitations

- Mobile file picker: User-reported that it was tested on a real device and works. The owner did not state which device or browser, so this is not a claim for all phones or browsers. The organ playback sound has not been heard by a person in any recorded test.
- Church choir pilot: User-reported as started. No numbers, feedback or results are recorded yet.
- Staff notation lacks tuplet brackets, grace notes, C and cut-time symbols and slanted beams. More than two voices on one staff can overlap.
- Playback does not hold fermatas.
- Local-first and reload: an imported score is processed in the browser, never uploaded, and the original file is never modified. An imported local score file is kept after a page reload, only in this browser's IndexedDB (`clef2do-scores`, D-100), and listed under "Saved scores on this device"; it can be removed there, and clearing site data also removes it. Nothing opens by itself on load. Manual check: import a file, reload, open it from the list, remove it, reload, and confirm it is gone; with the network off a saved score still opens. Library scores you opened before open offline through the service-worker runtime cache.
- Browser checks so far use headless Chromium only. Safari and Firefox are untested, including their IndexedDB behaviour for saved scores.
- Real-hymn tests cannot run from this repository alone (see above).
- The analytics beacon is covered by build-output tests (`src/__tests__/beaconBuild.test.ts`, `beaconPlugin.test.ts`), not by a live Cloudflare account. They check the built `index.html` for exactly one beacon script and no beacon in any JavaScript chunk. To verify a real build, run `VITE_CF_BEACON_TOKEN=<token> pnpm run build` and grep `dist/index.html` for `static.cloudflareinsights.com`.
