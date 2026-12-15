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

## Manual checklist

Run on a production build (`pnpm run build`, then `pnpm preview`) at desktop width (1280 px) and phone width (360 px).

- [ ] **Import:** a `.mxl`, a `.musicxml` and a `.xml` file open. A `.txt` file shows a clear error and the previous score stays.
- [ ] **Sol-fa:** four measures per line; rows S, A, T, B where the score has them; syllables, octave marks, rests and ties look right against the notation.
- [ ] **Staff:** the staff view and the "Staff and sol-fa" view draw the same music.
- [ ] **Playback:** Play, Pause and Stop work; playback reaches the end; the highlight follows.
- [ ] **Solo / My part:** pressing Solo Alto makes the other voices silent. Choosing a part with "My part" does the same (the other voices are muted, D-098). A practice link (`#sample=…&part=…` or `#library=…&part=…`) plays the other voices quieter, at 0.25.
- [ ] **Tempo:** changing BPM changes the speed.
- [ ] **Transpose:** the key label changes and the syllables stay the same.
- [ ] **Print:** the print preview is black on white with controls hidden.
- [ ] **Share:** a practice link opens the same sample, key and part. For a library score, "Copy link" gives `#library=<entry id>&shift=…&part=…`; opening it in a fresh browser loads that score (needs internet the first time), applies the key and plays the chosen part at full level and the others at 0.25. An unknown id or part shows a short notice and the app still works. A score imported from a file shows no "Copy link" (D-101).
- [ ] **Offline:** after one visit, turn the network off and reload; the app opens and a library score you opened before still opens.
- [ ] **Mobile:** buttons are reachable, the floating toolbar does not hide content, and the footer build marker and "Import statistics on this device" panel are readable.
- [ ] **Footer:** it shows `Clef2Do v<version> · <short commit>`. Opening "Import statistics on this device" shows counts, says they stay on the device, and Clear empties them.

## Known limitations

- Mobile file picker: User-reported that it was tested on a real device and works. The owner did not state which device or browser, so this is not a claim for all phones or browsers. The organ playback sound has not been heard by a person in any recorded test.
- Church choir pilot: User-reported as started. No numbers, feedback or results are recorded yet.
- Staff notation lacks tuplet brackets, grace notes, C and cut-time symbols and slanted beams. More than two voices on one staff can overlap.
- Playback does not hold fermatas.
- Local-first and reload: an imported score is processed in the browser, never uploaded, and the original file is never modified. An imported local score file is kept after a page reload, only in this browser's IndexedDB (`clef2do-scores`, D-100), and listed under "Saved scores on this device"; it can be removed there, and clearing site data also removes it. Nothing opens by itself on load. Manual check: import a file, reload, open it from the list, remove it, reload, and confirm it is gone; with the network off a saved score still opens. Library scores you opened before open offline through the service-worker runtime cache.
- Browser checks so far use headless Chromium only. Safari and Firefox are untested, including their IndexedDB behaviour for saved scores.
- Real-hymn tests cannot run from this repository alone (see above).
- The analytics beacon is covered by build-output tests (`src/__tests__/beaconBuild.test.ts`, `beaconPlugin.test.ts`), not by a live Cloudflare account. They check the built `index.html` for exactly one beacon script and no beacon in any JavaScript chunk. To verify a real build, run `VITE_CF_BEACON_TOKEN=<token> pnpm run build` and grep `dist/index.html` for `static.cloudflareinsights.com`.
