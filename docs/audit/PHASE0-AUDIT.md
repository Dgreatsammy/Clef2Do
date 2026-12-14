# Clef2Do Phase 0 audit

**Scope:** an audit of the repository `Dgreatsammy/Clef2Do` at `main` commit `2f49e5b`, the live production site, the legacy private repository, and desk research on competitors, a CAC hymn catalogue and a choir voice instrument. No application behaviour was changed by the audit or by this document.

**Evidence labels.** Every finding carries one of these:

| Label | Meaning |
|---|---|
| Verified by source code | Read in the repository, or read from the XML of a test file |
| Verified by automated test | Produced by a test or script run against the app's own code |
| Verified manually in running app (headless Chromium) | Driven in a real browser engine against the live site. Chromium only; Safari and Firefox were not used |
| User-reported | Stated by the project owner; not independently checked |
| Documented but not tested | Stated in project documents; no check was run |
| Competitor marketing claim | A vendor's own statement about its product |
| Unknown | Could not be established |

**Private material.** The owner's private real-hymn set (17 files) was read in place and is never copied into the repository. This document names hymns by common title only, never by file name.

---

## A. Executive summary

Clef2Do is a lightweight, local-first PWA that converts MusicXML and MXL scores into movable-do tonic sol-fa for choir practice. It has no backend, no account and no upload. The audit found the product in a sound state for a small pilot. The main points:

1. **Production is correctly wired.** The live site is built from `Dgreatsammy/Clef2Do` `main` at `2f49e5b` (Verified by source code and manually: footer, check-run, identical asset hashes). The traffic percentage in the Cloudflare dashboard is not visible to us; the owner confirms it.
2. **The code gates are green.** Type-check, lint and the default test run pass: 2354 passed, 137 skipped. With the private corpora attached, 2457 passed, 34 skipped, 0 failed (Verified by automated test).
3. **Sol-fa output matched an independent reader** for the first 4 and the first 16 measures of every part of all 16 importable real hymns (Verified by automated test). Transposing parts were skipped by the independent reader.
4. **One real hymn fails to import** (Joy to the World): two unnumbered lyrics on one note. The app refuses and names the measure. Nothing is guessed.
5. **"I Am Happy in Him" shows 9/8 throughout.** Neither source file states 6/8. The chorus bars hold six eighths, so the app marks them as irregular 9/8 and does not guess a time signature. The default recommendation is to fix the source files (section E.4).
6. **Imported scores are not kept after a reload.** This is the largest friction found for singers. Library scores opened before do work offline.
7. **At 360 px every 4-measure sol-fa line scrolls sideways inside itself**, so about one measure is visible at a time. The page itself does not scroll sideways (Verified manually).
8. **Documents were out of date** and are corrected by the commits on this branch: the deployment guide, the "no choir has tested" statements, a README reference to a sample that no longer exists, the sol-fa rules tables, and a missing decision on "My Part".
9. **The market is not empty.** MusicXML-to-sol-fa conversion is already offered by other tools. The gap Clef2Do can own is free, private, offline, exact-from-the-score, with per-part practice and a CAC hymn workflow (Competitor marketing claims; section H).
10. **Pilot status (User-reported):** a church choir pilot has started. There are no numbers, feedback or results yet, and none are invented here.

**Recommended next assignment:** a short pilot-hardening increment followed by local persistence of imported scores, then a rights-cleared seed of the CAC catalogue (section L).

---

## B. Repository reconciliation

| Repository | Role | Head | Evidence |
|---|---|---|---|
| `Dgreatsammy/Clef2Do` (public) | Authoritative; deploy source | `main` = `2f49e5b` | Verified by source code |
| `Dgreatsammy/solfa-studio` (private) | Historical archive and private mirror of Clef2Do `main` | `main` = `398fae6` | Verified by source code (read-only `git show` and `git diff`) |

- The legacy repository's last deploy was before the cutover (Build `ccbbc412`, Version `d17e9915`).
- The legacy `main` is behind Clef2Do by the beacon-in-HTML fix (pull request #7) and `docs/ops/cloudflare-analytics-deployment.md`. Apart from that it differs only in files where private hymn names were replaced in the public history: six test files, `docs/real-hymns-licensing.md`, `decisions.md`, `music-library-sources.md`, `real-world-corpus.md`, and the Kiroween documents.
- The legacy repository holds many branches, including private investigation branches. **They must never be copied to the public repository.** They are not described here.
- Two unmerged legacy branches were compared with Clef2Do `main`:
  - PDF conversion guidance (one version): the equivalent is already in `main` through a sibling branch (`readFile.ts` PDF check, `ImportErrorBox.tsx`, the Audiveris link, tests). The old branch still says two parts on one staff cannot be imported, which is no longer true. **Superseded.**
  - Import cursor error message: `<backup>` and `<forward>` are now supported by voice splitting (D-042), and neither old message exists in `main`. **Superseded.**
- **Decision recorded as D-099:** Clef2Do is authoritative and the only deploy source. The legacy repository is an archive and mirror, kept in sync by pull request from Clef2Do, must not be connected to Cloudflare Workers Builds, and nothing flows from it to Clef2Do except through review. The sync procedure is in `docs/DEPLOYMENT.md`, section "Legacy repository", and starts with a check that the legacy repository has no Workers Builds connection.
- `package.json` `name` is changed from `solfa-studio` to `clef2do` on this branch. Nothing reads the name at runtime or in the build: `vite.config.ts` reads only `version`; the service-worker cache prefix, storage keys and Worker name are separate constants; the lockfile has no package-name entry. `pnpm install --frozen-lockfile` still passes. (Verified by source code and automated check.)

---

## C. Production deployment

| Item | Finding | Evidence |
|---|---|---|
| Deploy source | `Dgreatsammy/Clef2Do` `main`, Cloudflare Workers Builds, Worker `solfa-studio` | Verified by source code (check-run) |
| Check-run on `2f49e5b` | "Workers Builds: solfa-studio", success. Build `32f70653-4b6e-4f67-b32b-67802ea37aec`, Version `a3bb4b41-624a-4910-a622-aee9ffa67094` | Verified by source code (GitHub check-run) |
| Live footer | `Clef2Do v0.0.0 · 2f49e5b` | Verified manually in running app |
| Fresh requests | 40 of 40 served that build | Verified manually (orchestrator check) |
| Asset hashes | The local build's `index-*.js` and `index-*.css` have the same hashes as the live files | Verified manually in running app |
| Dashboard traffic 100% | Not seen by us | Unknown (owner to confirm) |
| Analytics | One beacon script in the HTML, written at build time; page views only; a `cdn-cgi/rum` POST returns 204 | Verified manually in running app |
| Backend | None. `wrangler.jsonc` configures static assets only | Verified by source code |
| Domain | `clef2do.app` is unregistered (DNS returns NXDOMAIN) | Documented but not tested in this audit |

How to verify a future deploy is in `docs/DEPLOYMENT.md`, section "Verifying a deploy".

---

## D. Technical audit

### D.1 Stack and size (Verified by source code)

- Two runtime dependencies: React 19.3.1 and React DOM 19.3.1. Nothing else ships. Parsing uses the browser's `DOMParser`; `.mxl` uses `DecompressionStream`. There is no MusicXML, staff-engraving or audio library. The staff is drawn by custom SVG code.
- Dev tools: Vite 8.3.7, Vitest 5.1.0, TypeScript 6.0.3, ESLint 10.14.0. Node `^22.12.0 || >=24`, pnpm 12.23.0.
- Domain code (music, import, audio, presentation, staff layout) imports no React.
- Build output: main JS 372 kB (119 kB gzip), CSS 40 kB (8.4 kB gzip), lazy chunks for the parser (26.6 kB), staff view (36 kB), audio engine (6.9 kB), samples and the microphone recorder (27 kB).
- Live first load, cold: 157.8 kB transferred including 10.5 kB for the third-party analytics beacon (Verified manually in running app).

### D.2 Checks run (Verified by automated test)

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | Lockfile is up to date |
| `pnpm exec tsc -b` | exit 0, no output |
| `pnpm run lint` | exit 0, no output |
| `pnpm test` (default) | **Test files: 138 passed, 5 skipped (143). Tests: 2354 passed, 137 skipped (2491).** 0 failed |
| `pnpm run build` | exit 0 |
| Corpus run: `SOLFA_CORPUS_DIR=<dir> SOLFA_MAIALIB_DIR=<dir> SOLFA_COMPACT_CORPUS_DIR=<dir> SOLFA_W3C_SUITE_DIR=<dir> pnpm test` | **Test files: 142 passed, 1 skipped (143). Tests: 2457 passed, 34 skipped (2491). 0 failed.** About 21 minutes |

Skips in the corpus run: 32 of the 50 tests in `realHymns.test.ts` (its fixtures use neutral names and cannot find the owner's files by their original names; `docs/TESTING.md` already says so), one maintenance script, and one compact-corpus test. The default run's 137 skips are the same corpus-gated suites with their variables unset, plus a few not itemised. Because the in-repo real-hymn test cannot run here, the audit re-implemented its checks in a scratch test outside the repository.

### D.3 Live-app journeys (Verified manually in running app, Chromium only)

- **Load:** title and footer correct, 0 page errors, one beacon script.
- **Import:** `.mxl`, `.musicxml` and `.xml` open. Bad inputs give clear messages and keep the previous score: a text file, a non-XML file, XML that is not a score, a corrupt `.mxl`, an empty file and a 21 MB file (limit 20 MB).
- **Views:** sol-fa, staff and combined views render at 1280 px and 360 px. Transposition changes the key label and keeps the syllables.
- **Playback:** all parts, solo, multi-solo, tempo (240 BPM took 8.16 s, 120 BPM 16.30 s), loop and highlight work. Synth plays one oscillator per note; the Pipe Organ plays four partials per note.
- **Sharing:** "Share score" sends the original file (identical byte size). A built-in sample also gets "Copy link". **An imported score has no link**, and a recipient cannot open an imported score from a link.
- **Offline:** the service worker activates; the app shell reloads offline; a library score opened earlier reloads offline; a library score never opened fails with "It needs internet the first time". Play offline works, with no audio-file requests (the sound is synthesised).
- **Reload persistence:** an imported score is gone after a reload. `localStorage` holds only theme, view mode, instrument and anonymous import counts. There is no IndexedDB and no score cache (also Verified by source code).
- **Accessibility spot checks:** every control has an accessible name; the first 12 tab stops show a visible focus outline; errors use `role="alert"`; the status line is a polite live region; no heading levels are skipped among visible headings; measured text contrast is at least 4.5:1 in the default theme. The Christmas, Halloween, Easter and Holiday themes were not measured here (`src/themes.test.ts` checks token contrast for all themes by code). There is no skip link and no `nav` landmark.
- **Mobile at 360 px:** the page never overflows (all 17 imports). Every sol-fa line (4 measures) scrolls sideways inside its own box: the box is about 306 px wide and the content 1050 to 1124 px, so about one measure is visible at once. Two controls are smaller than 44 px: the Loop checkbox (22 × 22) and the footer "Import statistics" summary (21 px high).
- **Performance (one run per condition, no variance measured):** unthrottled, the file picker is visible at about 250 ms. With slow 3G and 4× CPU throttling, first paint is about 3.3 s, a sample opens in about 1.4 s and Play starts in about 0.5 s.

### D.4 Bugs and inconsistencies found

| # | Finding | Evidence | Status |
|---|---|---|---|
| 1 | "My Part" isolates the chosen part (others at gain 0) while `src/audio/mix.ts` and D-036 item 6 describe a 0.25 mix. A practice link gives 0.25. | Verified by source code and manually | **Recorded as D-098** (owner instruction). No code change |
| 2 | A singer who copies a practice link while "My Part" is chosen shares a different mix from the one they hear. | Verified by source code | Documented in D-098; open for a decision |
| 3 | A stale red error can remain visible after a later success (observed offline after a failed library load). | Verified manually, low confidence on severity; not screenshotted | Open; verify and fix |
| 4 | The import summary names split voices "Staff 2, voice 1 ..." while rows are labelled S, A, T, B. | Verified manually | Open, cosmetic |
| 5 | README mentioned a "Lacrimosa sample" that does not exist (built-in samples are Alleluia and Evening Song). | Verified by source code | **Fixed in README** |
| 6 | `solfa-rules.md` section 3 listed `Li` for raised La and `Le` for lowered La, contradicting approved D-054. | Verified by source code | **Fixed in `solfa-rules.md`** |
| 7 | The deployment guide described the old private connection. | Verified by source code | **Fixed in `docs/DEPLOYMENT.md`** |
| 8 | "No choir has tested" statements and the unrecorded mobile picker test were out of date. | User-reported | **Fixed in README, TESTING, ROADMAP and Phase 2 kit** |
| 9 | Transient git status: twice during the audit two build files showed as deleted, then reappeared with a clean tree. Cause not found. | Unknown | Not reproduced; watch for it |

### D.5 Known limitations, checked

| Documented limitation | Check | Result |
|---|---|---|
| Playback does not hold fermatas | No fermata handling in the audio code | True (Verified by source code) |
| Imported scores are not kept across reloads | Reload test | True (Verified manually and by source code) |
| Repeats, endings and navigation are followed in playback | The repeat corpus passes 20 of 20 | True for the corpus (Verified by automated test); not exercised in the live app (Unknown) |
| A pitch with no approved syllable is shown by letter name with a notice | Mapping run for every pitch class | True (Verified by automated test) |
| Staff has no tuplet brackets, grace notes, C or cut-time symbols or slanted beams | Decision text and renderer | Consistent (Verified by source code); overlap of more than two voices not tested (Unknown) |
| The staff ignores the mixer; in "both" mode only the sol-fa follows playback | `App.tsx` | True (Verified by source code) |
| Wide scores scroll sideways on phones | 360 px check | True, and wider than stated: every sol-fa line scrolls inside itself (Verified manually) |
| Mobile file picker not tested on a real device | | **Superseded by a User-reported test on a real device that worked** (device and browser not stated; not generalised) |
| Organ sound not heard by a person | | Documented but not tested; no recorded listening test |
| Melody recorder ignores the instrument choice | No instrument use in `src/transcribe` | True (Verified by source code) |
| Only headless Chromium was used | | Still true for this audit. Safari and Firefox: Unknown |

---

## E. Musical accuracy

### E.1 Sol-fa convention against the code (Verified by source code and automated test)

The mapping lives in `src/music/solfa/syllables.ts` and `src/presentation/compactNotation.ts`. A syllable depends on the written spelling (letter distance from the tonic) as well as the semitone.

| Item | In code | Matches the owner's list? |
|---|---|---|
| Naturals | `d r m f s l t` | Yes |
| Raised Do, Re, Fa, Sol | `de ri fi se` | Yes |
| Raised La | `le` (raised La, not raised Sol; raised Sol is `se`) | Yes |
| Raised Mi | **No `me`.** Raised Mi is read as `f`. `me:` is a parse error. | **Mismatch: the owner's list included `me`.** D-054 says `me` is not a syllable. Needs the owner's confirmation. |
| Lowered Mi, La, Ti | `moh loh toh` (`tah` and `te` are errors) | Yes |
| Lowered Re, lowered Sol, double alterations | No approved syllable. Shown by letter name with "Not yet supported — under consideration" | Owner's list is silent |
| Enharmonic readings | raised Mi = `f`, raised Ti = `d`, lowered Fa = `m`, lowered Do = `t` | Consistent with D-054 |
| `.` `:` `:-` `:-:` `:-:-` | ½, 1, 2, 3, 4 crotchets | Yes |
| `:.` | 1½ crotchets (dotted crotchet) | **In code, tested, and not in the owner's list** |
| `_` rest | Followed by a duration (`_:`); a bare `_` has no duration | Yes, with that nuance |
| Other lengths | Bracket fallback, such as `(5)` or `(1/4)`, flagged unsupported | Not in the list |

A crotchet is a quarter note in every time signature, including 6/8 and 2/2. The steering document `solfa-rules.md` now matches this table.

### E.2 Real-hymn matrix (the owner's private real-hymn set, 17 files, by title only)

**Method.** The app's own pipeline (import, sol-fa, view model, timeline) ran in a scratch test outside the repository. An independent reader (Python `ElementTree`, no app code) read the same XML, tracked the key per measure, computed degree, alteration and register, and compared note-by-note tokens for the first 4 and the first 16 measures of every app part. Rests and chord tones beyond the first are not compared. For 5 files the XML processing instructions were removed in memory because the test DOM rejects them (as the repo's own real-hymn test does); real Chromium imported all 17 files unmodified with the same outcome.

**Verification levels used in the table**

- **Import:** Verified by automated test and manually in running app.
- **Sol-fa:** Verified by automated test (app against the independent reader). "4 / 16" means the first 4 and the first 16 measures matched.
- **Staff notation:** **not verified for any hymn.** The staff was rendered and screenshotted but not independently read.
- **Playback:** Verified manually in running app for 3 files only (oscillator recording against the XML). The rest are not verified.
- **360 px:** Verified manually in running app: no page overflow, 4 measures per line, each line scrolls sideways inside itself.

| # | Hymn (title only) | Import | Parts | Measures | Key (Do =) | Sol-fa (4 / 16) | Playback | 360 px | Irregular bars flagged |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Regent Square | OK | 4 | 12 | B♭ | match / match | **Verified** (187 of 187 notes, pitch and onset) | OK | none |
| 2 | Dix | OK | 4 | 12 | G | match / match | not verified | OK | none |
| 3 | Away in a Manger | OK | 4 | 17 | G | match / match | not verified | OK | none (a pickup is inferred) |
| 4 | Yorkshire | OK | 4 | 48 | B♭ | match / match | not verified | OK | none |
| 5 | Ding-dong | OK | 7 | 16 | B♭ | match / match | not verified | OK | none |
| 6 | St Catherine (Faith of Our Fathers) | OK | 4 | 24 | G | match / match | not verified | OK | none |
| 7 | Joy to the World | **Fails** (`UNSUPPORTED_NOTATION`) | n/a | n/a | n/a | n/a | n/a | the previous score stayed on screen | n/a |
| 8 | A carol in 6/8 with 10 parts (two parts state "senza misura") | OK | 10 | 56 | B♭ | match / match | not verified | OK | none |
| 9 | God Rest | OK | 7 | 20 | C | match / match (3 transposing parts skipped) | not verified | OK | 1 (m7) |
| 10 | Good King Wenceslas (full-score arrangement) | OK | 5 | 85 | A♭ | match / match | not verified | OK | none |
| 11 | Good King Wenceslas (second arrangement) | OK | 15 | 85 | A♭ | match / match (2 transposing parts skipped) | not verified | OK | none |
| 12 | Hark (27-part orchestral and choral score) | OK | 27 | 671 | F | match / match (10 transposing parts skipped) | not verified | OK | 64 |
| 13 | Joyful Joyful | OK | 4 | 16 | G | match / match | not verified | OK | 2 (m12, m16) |
| 14 | Hark (SATB) | OK | 4 | 20 | G | match / match | not verified | OK | none |
| 15 | I Am Happy in Him (NWC-exported XML) | OK | 4 | 17 | E♭ | match / match | **Verified** for every non-tied written note (see E.5) | OK | 12 |
| 16 | Faith of Our Fathers (second tune and arrangement, one sharp, mode not specified) | OK | 4 | 24 | G | match / match | not verified | OK | none |
| 17 | I Am Happy in Him (MuseScore-exported MXL) | OK | 4 | 17 | E♭ | match / match | **Verified** (see E.5) | OK | 12 |

Irregular-bar counts match the expected lists in the repository's real-hymn test (Verified by automated test).

Other points:

- **Time signatures stated in the files** match the app's time runs in all 16 importable files. Hidden placeholder parts in several files state a different or repeated time signature and are dropped with the part (notice "hiddenEmptyPart"). In the carol, two parts state "senza misura"; the app borrows the 6/8 beat grid for them and draws no time signature for those parts (notice `noFixedMetre`).
- **Part labels.** Files with S, A, T, B parts get the rows S, A, T, B. Multi-voice files (Ding-dong, God Rest, Good King Wenceslas, Hark, I Am Happy in Him) get generic names (`1a`, `1b`, …) and a notice that roles are not assigned (D-043, U-020).
- **Joy to the World** fails with: "A note in part P1 (SOPRANO), measure 1, voice 1 has two lyrics for verse 0. Nothing was merged; number each lyric line." This is the known, documented expected failure. The import error appears with a "Next step" and the previous score is kept.
- One apparent mismatch during the audit (a transposing trumpet part) was a bug in the independent checker, not in the app. Transposing parts are therefore skipped by the checker, not judged.
- **Notation (staff) correctness was not verified for any hymn.**

### E.3 Playback (Verified manually in running app, 3 files)

An oscillator recording in the live app was compared with the notes computed from the XML (tolerance 0.03 quarter).

| File | Expected | Scheduled | Extra | Missing |
|---|---|---|---|---|
| Regent Square | 187 | 187 | 0 | 0 |
| I Am Happy in Him (XML) | 261 | 267 | 6 | 0 |
| I Am Happy in Him (MXL) | 262 | 267 | 5 | 0 |

The extra notes are tie-stop notes whose same-voice predecessor is not a tie start of the same pitch. The app re-sings such notes by rule (`ties.ts`, D-036 item 3). Pitch and onset of everything written are right. Whether re-singing those notes is what the singer wants is a source-data question.

### E.4 "I Am Happy in Him": the 6/8 finding

**What the source files state (Verified by source code).** Each of the two files has exactly two time-signature elements, both `9/8`, at measure 1 of each part, and nothing later. The text "6/8" occurs 0 times in either file. The word "Refrain" appears at measure 10 of the first part. Measure 9 ends with a double barline.

**What the notes add up to (Verified by source code).**

| Measures | Eighth notes per bar |
|---|---|
| 1 | 1 (pickup) |
| 2 to 8 | 9 in most bars; 12 in measures 2, 6 and 8 in some voices |
| 9 | 9 |
| 10 to 16 (chorus) | **6** |
| 17 | 5 |

**What the app shows (Verified manually in running app and by automated test).**

- Time `9/8` (stated), key E♭ major, 17 measures, **irregular bars: 1, 2, 6, 8 and 10 to 17** (12 bars, the same list for both files).
- The staff view draws `9/8` once per staff and never 6/8.
- In the sol-fa view, bars 10 to 16 carry the label "6 eighth notes, not 9"; bar 17 says "5 eighth notes, not 9"; bar 1 says "1 eighth note, not 9".
- The chorus bars are grouped as **two beats of three eighths each**, which looks like 6/8 grouping but is labelled irregular 9/8.
- A warning says the bars do not add up and that no time signature was guessed. A second warning says playback is incomplete where voices write nothing.
- Playback schedules the chorus bars as six eighths of audio, not nine.

**Conclusion.** The app does not show 6/8 for the chorus, and neither source states it. This follows D-090: the app never infers a time signature. Whether 6/8 is correct for this hymn depends on the printed score, which the audit did not have (Unknown).

**Options.**

| Option | What changes | Effect on D-090 |
|---|---|---|
| **1. Fix the source files (recommended default).** Add a 6/8 time change at measure 10 in the source and re-export. | Nothing in the app | None. The app then shows 6/8 because the source states it |
| 2. Approve an explicit, documented inference rule (for example: when a run of bars all add up to a compound-time bar that differs from the stated one, offer or show that time signature) | App behaviour and tests | **Weakens D-090's "never infer a time signature".** It needs an owner decision, a written rule, a visible notice, and a way to see the original |

Recommendation: Option 1. If the owner prefers Option 2, record it as a new decision first.

### E.5 Other musical-data findings

- Whether a singer wants re-sung tie stops (section E.3) is open.
- The sol-fa display for the voice-2 rows of "I Am Happy in Him" is mostly `?` (unresolved), because the files omit notes there. This is accurate to the file, but playback and display are partial for those rows.
- Lowered Re and lowered Sol have no approved syllable and show by letter name with a notice.
- The owner's `me` item needs a decision (section E.1).

---

## F. CAC catalogue architecture

**Summary.** The design keeps the catalogue local-first. A static JSON catalogue is shipped like the current library (9 scores, about 0.7 MB). The entities are HymnEdition, Hymn, Tune, HymnTuneAssociation, Arrangement, Topic, CommunityRequest and AssetRights. Key rules:

- The pair (edition, number) is the key. No single authoritative "1,000+ hymn" list is assumed; the ViroSoft listing's 1100 hymns is a Competitor marketing claim.
- A hymn-tune association is many-to-many, with primary or alternative role, applicable verses, edition, source, verification status and editorial notes. Metre compatibility is never proof of an association.
- A community request moves through requested, triaged, sourcing, rights review, musical verification, then published or rejected. It never publishes itself.
- Rights are tracked separately for lyrics, tune, arrangement, transcription or encoding, and compilation, with evidence. There is no scraping and no redistribution without permission. Who owns the CAC book's texts, tunes and arrangements is Unknown.

Full design, mermaid diagram and storage options: [`docs/architecture/cac-catalogue.md`](../architecture/cac-catalogue.md).

---

## G. Voice synthesis feasibility

**Summary (desk research; nothing was run or listened to; naturalness and CPU are Unknown for every candidate).**

- The existing engine can take another instrument with one more branch in `engine.schedule()`; each part already has its own gain node (Verified by source code).
- **Recommended first step (Stage A):** an in-house formant "Voice" instrument (sawtooth source through five band-pass filters per part, using published vowel tables for bass, tenor, alto and soprano), in a lazily loaded module, with a few KB of code. It covers "Ah" and "Oo". "Mm" has no sourced model and would be tuned by ear (Unknown).
- **Fallback (A2):** choir samples from a General MIDI soundfont, only if a listening test rejects the formant sound. Licences conflict between sources for some soundfonts, one sample player is GPL-3.0 (the app is MIT), and one choir library is not freely redistributable, so a legal read is needed before any sample ships.
- **Not recommended now:** OddVoices (English only, three voices, early project), Pink Trombone-based tools, neural singing (model size, speed and Yoruba support are Unknown).
- Competitor marketing claim: DomiSol offers paid, server-side AI sung tracks in English, Mandarin and Cantonese. Clef2Do has no backend, so any lyric-singing stage must run on the device.
- Twelve measurable acceptance criteria are defined (pitch within ±3 cents, timing within ±10 ms, added download at most 50 KB gzip, offline use, CPU on a named low-end Android phone, and a listening test where at least 4 of 5 choir members find it usable).

Full report: [`docs/research/voice-feasibility.md`](../research/voice-feasibility.md).

---

## H. Competitive intelligence

**Summary (all app facts come from public listings and pages; fetches of several sites failed and are listed in the report).**

- **MusicXML-to-sol-fa already exists elsewhere.** DomiSol offers it free in the browser (vendor claim, "no upload, no AI"), and NoteFusion reads MusicXML, MIDI and ABC. Conversion alone is not a moat (Competitor marketing claim).
- **Paywalls at the leaders:** DomiSol puts staff PDF, MusicXML and MIDI export, unwatermarked PDF, per-voice MP3s, photo import and sung tracks behind a paid plan or credits. NoteFusion limits free use to about one transcription a week (Competitor marketing claim).
- **cori** is a choir-organisation app with per-member pricing; it does not mention sol-fa on the pages read (Unknown).
- **CAC apps on Google Play are text-first** (number, title and phrase search; keyboard-synth tunes). None of those read mentions sol-fa or SATB playback. One iOS listing claims both and its own release notes say they are "coming soon". A reviewer of another CAC app asks for audio (User review, quoted only in short form in the report).
- **No competitor found offers a free choir-like voice** for part learning.
- Models worth learning from: the Hymn Tune Index (scale-degree incipits and computed tune metre), Hymnary (a text-and-tune "instance" per hymnal), Open Hymnal (per-item rights notices).
- **Unknown:** install counts for every Android app, ViroSoft's sol-fa content, NoteFusion prices, real user numbers.

Positioning that follows from this: free, private, offline, exact from the score, with per-part practice and print, built for the CAC hymn-number workflow, leaving organisation and chat to other apps.

Full report: [`docs/research/competitors.md`](../research/competitors.md).

---

## I. Product UX and market strategy

All of this section is analysis and hypothesis. **No usage numbers exist.** The only pilot fact is User-reported: a church choir pilot has started, with no results yet.

### I.1 Personas (hypotheses to test in the pilot)

| Persona | Goal | What they need from Clef2Do | What blocks them today |
|---|---|---|---|
| **Singer** | Learn their own part between rehearsals, on a phone, often on limited data | Find the hymn fast, hear only their part, read their line in sol-fa, work offline | Imported scores vanish on reload; one measure visible at a time at 360 px; no link to share an imported hymn |
| **Choir director** | Get the whole choir learning the same hymn the same way | A hymn the whole choir can open from one message, a known key, a print-out, trust that the notes are right | No link for imported or library hymns; no catalogue by CAC number; uncertain correctness for unusual files |
| **Instructor (sol-fa teacher or music-department lead)** | Teach reading and check accuracy | Exact sol-fa shown beside the staff, transposition that keeps syllables, slow tempo and loop | Staff view is not verified against sources; some chromatic cases have no approved syllable |

### I.2 User journey and friction points

Journey: **find or import → select part → see staff and sol-fa → play → follow highlight → practise sections → share.**

| Step | What happens now | Friction found in the audit | Evidence |
|---|---|---|---|
| Find or import | "Browse files", a folder picker where supported, a 9-score library, two samples | No CAC catalogue or number search. The library has 9 scores. The guide on finding MusicXML is the route to more files. PDFs and images cannot be read | Verified by source code |
| Import | Local, private; clear errors | Joy to the World fails on duplicate lyrics. The error names the measure but the singer must fix the file elsewhere | Verified manually |
| Select part | Part buttons, Solo, "My part" | "My part" mutes the others while the practice link plays them quietly; the two behaviours differ (D-098) | Verified manually |
| See staff and sol-fa | Sol-fa by default; staff views optional | At 360 px about one measure is visible per line and each line scrolls sideways | Verified manually |
| Play | Synth or Pipe Organ, tempo, loop | Sound is synthetic; the organ has not been heard by a person in any recorded test | Documented but not tested |
| Follow highlight | Highlight follows; "both" view follows only the sol-fa | The staff highlight can be out of view in the combined view | Verified by source code |
| Practise sections | Loop between measures, tempo | The Loop checkbox is 22 px, below the 44 px target | Verified manually |
| Share | File share, or copy link for samples | No link for an imported or library score; the recipient must have the file | Verified by source code and manually |
| Return | Nothing is kept | The singer must import again after every reload | Verified manually |

### I.3 Usability opportunities (ordered by likely value; none is committed)

1. **Keep recent imported scores on the device** (local only), so the singer does not re-import. Needs an owner decision, because it adds IndexedDB storage of score content (the original file would still never be modified or uploaded).
2. **Practice links for library hymns** by id (the library files are public and carry hashes). This gives the director a one-message way to point the choir at a hymn without uploading anything.
3. **Condensed small-screen layout** so more than one measure is visible at 360 px. Test two layouts with pilot singers before building.
4. **44 px tap targets** for the Loop checkbox and the statistics summary.
5. **Clear stale error messages** after a later success.
6. **A CAC number and title search** (section F), once rights allow content.
7. **A "Voice" instrument** for part learning (section G), after a listening test.

### I.4 Acquisition strategy (hypotheses, Unknown until tried)

- **Choir directors first.** One director brings 20 to 60 singers. The pilot already has a church choir (User-reported); its director is the first reference user.
- **WhatsApp groups.** Choirs coordinate by messaging groups. A link that opens a hymn with the right part chosen fits this. A competitor claims the same channel ("WhatsApp-optimised" links, Competitor marketing claim), which suggests the channel matters.
- **Church music departments and instructors.** Offer a one-page "how to practise your part" sheet and a print-friendly sol-fa page. Ask each to nominate a few hymns to add to the catalogue.
- **Do not claim** numbers of users, choirs or reach until real data exists.

### I.5 Growth loop (hypothesis)

Singer opens a hymn and picks their part → practises → sends the link to the choir's group → other singers open it and practise → the director sees the choir arriving prepared → the director asks for more hymns (request form) → hymns are added after rights and musical checks → the choir has more to practise. Today the loop breaks at "sends the link", because only samples have links (I.3 item 2).

### I.6 Retention metrics and privacy-respecting measurement

Metrics to understand: successful imports; hymns opened; parts selected; playback sessions; practice-link opens; repeat users; repeat choir usage; hymn requests.

| Option | What it can measure | Privacy | Cost and facts |
|---|---|---|---|
| **Existing Cloudflare Web Analytics** (already built, by `VITE_CF_BEACON_TOKEN`) | Page views only. It has no custom events (D-097) | Cookieless, page view only | Free (per `docs/DEPLOYMENT.md`) |
| **Existing local-only import counts** | Attempts, successes and failures by format and error code, on that device only (D-097). Library and sample opens are not counted | Never leaves the device | Free. Shown in a footer panel |
| **Extended local-only counts** (hymns opened, parts selected, plays), shown to the user, who may copy them into pilot feedback | Per-device usage, volunteered | Nothing is transmitted unless the user chooses to share it | Needs a decision to extend D-097. Small code change |
| **Cookieless aggregate endpoint on Workers Analytics Engine** (later) | Anonymous event counts across devices (opens, parts, plays, link opens) | No identifiers; needs a privacy review and a new decision, because it adds a Worker script (the project currently has none, D-001) | Pricing and free-tier limits: **to verify** against current Cloudflare documentation before any decision |
| **Pilot interviews and the feedback form** | Why people return or stop; hymn requests | Voluntary | Free; needs the director's help |

Repeat users and repeat choir usage cannot be measured without an identifier. The privacy-respecting approach is to ask the choir director in the pilot, and to treat any identifier as a separate decision.

### I.7 Monetisation: only after repeat usage

Not before the pilot shows singers returning. Possible directions, to test only then: a free core that stays free (conversion, part practice, print), with optional paid extras that do not need a backend for the core path (a choir pack of hymns, or support from churches). Competitors paywall exports and AI features (Competitor marketing claim). Pricing is Unknown and no figure is proposed here.

---

## J. Risk register

Severity and likelihood are the auditor's judgement on a High, Medium or Low scale.

| # | Risk | Severity | Likelihood | Mitigation | Evidence |
|---|---|---|---|---|---|
| R1 | Wrong sol-fa reaches singers and erodes trust | High | Low | The independent reader matched 16 of 16 importable hymns; run it on each new catalogue score; name a verifier | Verified by automated test |
| R2 | An unmarked time-signature gap (as in "I Am Happy in Him") is read as a bug | Medium | Medium | Fix source files; keep the notice; decide the inference option explicitly | Verified manually |
| R3 | Singers lose their imported score on reload and give up | High | High | Local persistence (P1) | Verified manually |
| R4 | Phone layout hides the music (one measure at a time) | Medium | High | Test a condensed layout with pilot singers | Verified manually |
| R5 | Copyright: distributing CAC texts, tunes or arrangements without permission | High | Medium | AssetRights per asset, no publication without evidence, owner decision on scope | Unknown (owner of CAC content) |
| R6 | Private hymn files or private branches leak into the public repository | High | Low | Hard rules, grep checks before commit, D-099 | Verified by source code |
| R7 | Legacy repository connected to Cloudflare by mistake and deploys unreviewed content | High | Low | D-099; check Workers Builds before any merge to the legacy repository | Documented but not tested |
| R8 | Cloudflare traffic split leaves part of the traffic on an old version | Medium | Low | Owner confirms 100% in the dashboard | Unknown |
| R9 | Safari and Firefox behaviour differs (Web Audio, file picker, service worker) | Medium | Medium | Test on the pilot's real phones and browsers | Unknown |
| R10 | Low-end Android performance or audio glitches | Medium | Medium | Measure on a named device; keep the first-load size small | Unknown (one headless run only) |
| R11 | Synthetic sound makes part learning harder | Medium | Medium | Voice instrument after a listening test | Documented but not tested |
| R12 | Competitors close the gap (free tiers, MusicXML import) | Medium | Medium | Stay free, private, offline and CAC-focused | Competitor marketing claim |
| R13 | Single maintainer and heavy reliance on agent-written code | Medium | Medium | Keep the test suite, decision log and checks; prefer small increments | Verified by source code |
| R14 | Analytics cannot answer retention questions | Low | High | Pilot interviews; consider extended local counts | Verified by source code |
| R15 | `clef2do.app` is unregistered; another party may take it | Low | Medium | Owner decision to register | Documented but not tested |
| R16 | Fermatas are not held in playback; a director expects them | Low | Medium | Known limitation (U-022); document in the guide | Verified by source code |

---

## K. Prioritised roadmap

Each task lists the user benefit, technical work, dependencies, complexity (S, M, L), risk and acceptance criteria. None is started; each needs approval before work, and any change to an accepted decision needs a new decision.

### P0: before or alongside the pilot (small, no new features)

**P0-1. Merge the documentation corrections and confirm the deploy.**
- *Benefit:* the documents tell the truth about deploys, tests and status.
- *Technical work:* review and merge this branch; follow "Verifying a deploy".
- *Dependencies:* owner review; owner checks 100% traffic in the dashboard.
- *Complexity:* S. *Risk:* Low.
- *Acceptance:* check-run succeeds on the merge commit; footer sha equals the merge sha; view-source shows one beacon; the dashboard shows 100%.

**P0-2. Decide the "I Am Happy in Him" time-signature policy.**
- *Benefit:* the owner's key hymn reads correctly.
- *Technical work:* default is to fix the two source files (add 6/8 at measure 10). Option 2 (inference rule) needs a new decision.
- *Dependencies:* the printed score; owner decision.
- *Complexity:* S for Option 1. M for Option 2. *Risk:* Low for Option 1; Option 2 weakens D-090.
- *Acceptance:* the app shows 6/8 from measure 10 with no irregular-bar notice, and the source states it.

**P0-3. Confirm the owner's raised-Mi item.**
- *Benefit:* the sol-fa list in the steering documents is final.
- *Technical work:* confirm that raised Mi reads `f` and that `me` is not wanted; update D-054 if the owner wants a syllable. No change if confirmed.
- *Complexity:* S. *Risk:* Low.
- *Acceptance:* a one-line owner answer recorded in the decision log.

**P0-4. Capture pilot results as they arrive.**
- *Benefit:* real evidence replaces hypotheses in sections I and J.
- *Technical work:* none in the app. Fill the Phase 2 tables only from real sessions; record device, browser and score for each finding.
- *Dependencies:* the pilot director.
- *Complexity:* S. *Risk:* Low.
- *Acceptance:* each entry has a date, device and what was seen; nothing is inferred.

### P1: pilot hardening and the largest friction

**P1-1. Stale error clean-up and 44 px tap targets.**
- *Benefit:* fewer confusing messages and easier taps on phones.
- *Technical work:* clear the import alert after a later success; enlarge the Loop checkbox and the statistics summary hit areas. Add tests.
- *Dependencies:* reproduce the stale alert first (section D.4, item 3).
- *Complexity:* S. *Risk:* Low.
- *Acceptance:* a failed library load followed by a successful load leaves no alert; both controls have at least 44 × 44 px targets at 360 px; existing tests pass.

**P1-2. Keep recent imported scores on the device.**
- *Benefit:* singers do not re-import after a reload; the biggest friction found.
- *Technical work:* store the original file bytes in IndexedDB (local only), with a visible "Recent on this device" list, a size cap, and a Clear control; the original file is still never modified or uploaded. Update the privacy text.
- *Dependencies:* **owner decision** (it changes the "not kept after a reload" behaviour stated in the README and `docs/TESTING.md`). Record as a new decision.
- *Complexity:* M. *Risk:* Medium (storage limits on phones, private-browsing modes, user privacy expectations).
- *Acceptance:* an imported hymn opens after a reload and offline; storage failure falls back to today's behaviour without an error; Clear removes everything; tests cover failure paths.

**P1-3. Practice links for library hymns.**
- *Benefit:* a director can send one link and the choir opens the right hymn with the right part.
- *Technical work:* extend the fragment (`#library=<id>&part=…`) to library entries; keep the fragment free of score content; validate ids; reuse the library fetch and hash check.
- *Dependencies:* none beyond D-098's question about the mix in a shared link.
- *Complexity:* S to M. *Risk:* Low.
- *Acceptance:* the link opens the named library hymn offline after first use; unknown ids show a clear message; tampered values fall back to defaults.

**P1-4. Decide Joy to the World.**
- *Benefit:* a hymn in the owner's set imports.
- *Technical work:* default is to fix the lyric numbering in the source. An app rule that reads unnumbered duplicate lyrics as verses would change what the app accepts and needs a decision.
- *Complexity:* S (source) or M (app). *Risk:* Low or Medium.
- *Acceptance:* the hymn imports and verse lyrics are attached to the right verses, or the error stays as now.

**P1-5. Test on the pilot's real phones.**
- *Benefit:* real-device evidence replaces headless-Chromium assumptions.
- *Technical work:* run the Android checklist; record model, OS and browser; include Safari or Firefox where the choir uses them.
- *Dependencies:* pilot participants. *Complexity:* S. *Risk:* Low.
- *Acceptance:* a filled device record per phone; findings entered in the Phase 2 documents.

### P2: discovery and reach

**P2-1. Small-screen sol-fa layout.**
- *Benefit:* more than one measure visible at 360 px.
- *Technical work:* prototype a condensed layout (for example two measures per line below a width, or a smaller column width); compare with pilot singers.
- *Dependencies:* P1-5 evidence. *Complexity:* M. *Risk:* Medium (changes D-095, "four measures per line").
- *Acceptance:* at least two measures visible at 360 px with readable text; the page still never scrolls sideways; pilot singers prefer it.

**P2-2. CAC catalogue seed (rights-cleared only).**
- *Benefit:* number and title search for CAC hymns.
- *Technical work:* implement the static JSON catalogue and search from `docs/architecture/cac-catalogue.md` for a handful of hymns whose rights are cleared.
- *Dependencies:* owner decisions on edition scope and rights (the design's section 11). *Complexity:* M. *Risk:* High if rights are unclear.
- *Acceptance:* each published asset has a rights record with evidence; search by number, title and first line works offline; verification status is visible.

**P2-3. Hymn request flow.**
- *Benefit:* choirs can ask for hymns without email.
- *Technical work:* point the existing feedback form at a "hymn request" question set; maintainers triage by the documented states. No backend.
- *Complexity:* S. *Risk:* Low.
- *Acceptance:* a request can be traced from requested to published or rejected in a maintained list.

### P3: sound and verification

**P3-1. Voice instrument, Stage A (formant).**
- *Benefit:* a choir-like sound that helps singers learn a part.
- *Technical work:* the module and tests described in `docs/research/voice-feasibility.md`; listening test.
- *Dependencies:* a named reference phone; choir listeners. *Complexity:* M. *Risk:* Medium (naturalness unknown).
- *Acceptance:* the twelve criteria in the research report, including at least 4 of 5 listeners rating it usable.

**P3-2. Independent staff-notation check and wider real-hymn checks.**
- *Benefit:* the staff view can be trusted next to the sol-fa.
- *Technical work:* read the drawn staff for a sample of hymns against the XML; add a private runner outside the repository for the owner's set.
- *Complexity:* M. *Risk:* Low.
- *Acceptance:* a documented comparison for at least four hymns; the private runner reproduces the audit's sol-fa matrix.

### P4: later

- **Anonymous aggregate analytics** on Workers Analytics Engine, only after a privacy decision and the cost check (section I.6).
- **Lyric singing (Stage B)**, after Stage A and a one-week spike.
- **Fermata holding**, staff-notation gaps (tuplets, grace notes), SATB role assignment for multi-voice files (U-020).
- **Domain** `clef2do.app` and a redirect from the workers.dev address.
- **Monetisation**, only after repeat usage is shown (section I.7).

---

## L. Recommended next implementation assignment

One ordered plan. Steps 1 and 2 are not code.

1. **Review and merge this branch.** Owner confirms the Cloudflare Deployments page shows 100% for the new version (P0-1).
2. **Owner decisions in one sitting:** the "I Am Happy in Him" policy (P0-2), the raised-Mi item (P0-3), whether imported scores may be kept on the device (P1-2), and what a shared practice link should sound like (D-098). Record each in `decisions.md`.
3. **Implement the pilot-hardening increment** (P1-1): reproduce and fix the stale alert, enlarge the two small tap targets, add tests. One small pull request, no new dependency.
4. **Implement local persistence of recent imported scores** (P1-2), if approved. This is the highest-value change for singers.
5. **Implement practice links for library hymns** (P1-3).
6. **Run the real-phone check with the pilot choir** (P1-5) and record real results (P0-4). Use the findings to choose between the small-screen layout work (P2-1) and the catalogue seed (P2-2).
7. **Start the CAC catalogue seed** (P2-2) only after the rights decision for at least one edition.
8. **Spike the Voice instrument** (P3-1) after the pilot gives listening feedback on the current synth and organ.

---

## Appendix 1. Known limitations after this audit

- Chromium headless only for manual checks; Safari and Firefox untested.
- Staff notation not independently verified for any hymn.
- Playback verified for 3 files; the rest not verified.
- Joy to the World does not import.
- Imported scores are not kept after a reload.
- At 360 px each sol-fa line scrolls sideways inside itself.
- Fermatas are not held in playback.
- No approved syllable for lowered Re, lowered Sol or double alterations.
- Repeat and navigation playback not exercised in the live app (the corpus tests pass).
- The traffic percentage in the dashboard has not been seen by us.
- Pilot results: none recorded (User-reported that a pilot has started).

## Appendix 2. Related documents

- [`docs/DEPLOYMENT.md`](../DEPLOYMENT.md), [`docs/TESTING.md`](../TESTING.md), [`docs/ROADMAP.md`](../ROADMAP.md)
- [`docs/architecture/cac-catalogue.md`](../architecture/cac-catalogue.md)
- [`docs/research/competitors.md`](../research/competitors.md), [`docs/research/voice-feasibility.md`](../research/voice-feasibility.md)
- `.kiro/steering/decisions.md` (D-098, D-099) and `.kiro/steering/solfa-rules.md`
