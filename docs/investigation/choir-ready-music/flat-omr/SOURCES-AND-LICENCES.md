# Benchmark sources and licences

Per-file source and licence of everything in this folder and of every benchmark item. Nothing here is legal advice. "Confirmed" means the licence or public-domain status is recorded in a public source or in this repository's own history. Statuses were checked on 2026-12-21 against `origin/main` and `public/library/catalogue.json`.

Status values: **confirmed** (may stay in the PR), **withheld pending owner confirmation** (removed from the PR, staging regenerates it locally if you hold it), **excluded: licence unconfirmed** (never committed, skipped by every tool unless `--include-unconfirmed-licence` is passed).

## Inputs and ground truth

| Sheet | Item | Source of the notation | Licence | Status | What is committed |
|---|---|---|---|---|---|
| A | Alleluia (sample), SATB closed | `src/import/__tests__/fixtures/alleluia-closed-score.musicxml`, "Original composition for Solfa Studio", added in commit `34e0a60` | Repository licence (MIT, `LICENSE`), already published on `origin/main` | confirmed | `inputs/A-alleluia-closed.pdf` (verovio rendering). Ground truth is read from the `src/` path, not copied |
| B | Evening Song (sample), SATB closed | `src/import/__tests__/fixtures/evening-song-closed-score.musicxml`, same author line, commit `34e0a60` | MIT, already on `origin/main` | confirmed | `inputs/B-evening-closed.pdf` |
| C | Morning Song (hark-style test fixture) | `src/import/__tests__/fixtures/hark-style-closed-score.musicxml`, "Original composition for Solfa Studio tests", commit `0724758` | MIT, already on `origin/main` | confirmed | `inputs/C-morning-closed.pdf` |
| D | Amazing Grace (OpenTiles arrangement) | `public/library/amazing-grace-bb9eb274.musicxml`; OpenTiles catalogue commit `29c35d29` | CC0 1.0 | confirmed | `inputs/D-amazing-grace.pdf` |
| E | At Calvary (C. Michael Pilato) | `public/library/at-calvary-0a1954a2.musicxml`; github.com/cmpilato/worship-music commit `b09635b8` | Recorded in the catalogue as Public Domain | confirmed | `inputs/E-at-calvary.pdf` |
| F | Good King Wenceslas (OpenTiles arrangement) | `public/library/good-king-wenceslas-dfc9c0d0.musicxml`; OpenTiles commit `29c35d29` | CC0 1.0 | confirmed | `inputs/F-wenceslas.pdf` |
| G | Lift Every Voice and Sing (J. R. Johnson, SATB open score) | `public/library/lift-every-voice-and-sing-7606a3f0.mxl`; music21 corpus commit `40e95ae5` | Work public domain; encoding recorded as CC0 (MSAC) | confirmed | `inputs/G-levs.pdf` |
| H | Synthetic meter-change piece (original) | Written for this benchmark. Not on `origin/main`. Only provenance: this PR's first commit `18f1b00` | Intended project-owned, **not confirmed** | **withheld pending owner confirmation** | nothing. `ground-truth/synthetic-meter-change.musicxml` and `inputs/H-meter-synth.pdf` were removed in the cleanup commit |
| I | For a Thousand Tongues (C. Michael Pilato, Charles Wesley) | `public/library/for-a-thousand-tongues-2c60d5e3.musicxml`; cmpilato/worship-music commit `b09635b8` | **CC BY 3.0**, (c) 2020 C. Michael Pilato. Attribution required: see below | confirmed, with attribution | `inputs/I-thousand-tongues.pdf` (a rendering, so an adaptation: attribution and licence link below apply) |
| MP9 | Combined PDF of E, G and I (9 pages) | Rendered from E, G, I | As E, G, I (so CC BY 3.0 attribution applies) | confirmed, with attribution | `inputs/MP9-combined-E-G-I.pdf` |
| R1 | *Tryggare kan ingen vara*, De Ungas Sångbok, Chicago 1914 | Wikimedia Commons `File:Tryggare_kan_ingen_vara.jpg` | Public domain (1914 print) | confirmed | nothing. Read from git commit `1aafb76` on branch `experiment/ai-correction-comparison` |
| R2 | Japanese hymnal page, 1903 | Wikimedia Commons `File:Holy,_holy,_holy!_Lord_God_Almighty_Japan...` (full name in `manifest.json`) | Public domain (1903 print) | confirmed | nothing. Same commit `1aafb76` |
| X1 | W3C MusicXML test suite 43d, MultiStaff-StaffChange | github.com/w3c-cg/musicxml test suite | **No licence metadata found** | **excluded: licence unconfirmed** | nothing |
| X2 | *Aloha Oe* (Liliuokalani, 1878), music21 corpus | music21 corpus file `aloha_oe.mxl` | Composition public domain; file encoding has no `<rights>` text, **unconfirmed** | **excluded: licence unconfirmed** | nothing |

## Simulated images and generated files

| Files | Source | Licence | Committed |
|---|---|---|---|
| `<Sheet>-scan.pdf`, `<Sheet>-photo-p1.jpg`, `<Sheet>-photohard-p1.jpg` (simulated scans and phone photos) | Generated locally from the renderings above by `tools/render.mjs` and `tools/degrade.mjs` | Same as the source sheet (derived works) | No. 0.3 to 1.5 MB each; regenerate with the steps in `README.md`. Images for H follow H's status |
| `tools/*` (scripts) | Written for this research. `compare2.py` and `degrade.mjs` are copies of the investigation's local scripts, see their headers | Repository licence (MIT) | Yes |
| `manifest.json` | Written for this research | MIT | Yes |

PDF metadata (checked on 2026-12-21 by reading the raw PDF info dictionary): every committed PDF has `Creator: Chromium`, `Producer: Skia/PDF m151` and creation and modification timestamps only. No title, author, path or personal data. No change was needed.

## Attribution required by CC BY 3.0 (sheet I and MP9)

"For a Thousand Tongues": music by C. Michael Pilato, text by Charles Wesley. (c) 2020 C. Michael Pilato, licensed CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Source: https://github.com/cmpilato/worship-music (commit `b09635b8`). Changes: engraved to PDF with verovio for an OMR benchmark; simulated degradations are generated locally.

## Open licensing gaps

1. **H (synthetic piece):** release under MIT not confirmed by the owner. Withheld. The original commit `18f1b00` of this branch still contains H's files, so withholding is complete only if that commit is squashed away or the owner confirms release.
2. **A, B, C:** treated as confirmed because they are already on `origin/main` under the repository's MIT licence. The owner may still want to confirm who wrote them (the commits are by an AI agent on the owner's behalf). Question 7 in the report.
3. **X1 (W3C 43d) and X2 (*Aloha Oe*):** licence unconfirmed. Not committed, excluded by default, must not be sent to Flat or published.
4. **E:** "Public Domain" comes from the catalogue entry for a modern encoding of a hymn arrangement by a named living arranger. The catalogue states it; this research did not re-verify the upstream repository's licence file.
5. **R1, R2:** public domain by publication date; this research did not re-check the Commons file pages. They live only on branch `experiment/ai-correction-comparison`, not in this PR.
6. **Terms of Flat:** uploading any item to Flat is a separate question (Flat's terms make the account holder responsible for rights). Not applicable until the owner authorises a run.
