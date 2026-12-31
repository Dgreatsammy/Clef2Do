# Dataset register

Benchmark of **28 items** (23 rendered from known sources, 5 real public-domain scans). Rights are recorded per source below and per item in the tables. No private hymns, church scores, personal uploads or copyrighted material are used. Total committed image size is about 2.8 MB (`dataset/images/`).

What a provider would receive for each item: the page image, the crop image, the app reading JSON (`dataset/claims/CD-xxx.json`) and the shared prompt. Nothing else. Titles, composers, source names and ground truth are never sent. Item order in a run is shuffled with a fixed seed.

## Origin types

- **rendered_from_known_source (23 items):** a public-domain / CC0 / project-owned MusicXML file was rendered with verovio 6.4.1 (headless Chromium for PNG). The image is therefore exactly what the source says, so the correct reading is known by construction. The app reading was extracted from the same XML by `tools/build_dataset.py`, and for 15 items one controlled mutation was applied to it. These are rendered images, not scans, so they test reading of clean engraving, not scan noise.
- **real_scan (5 items):** cropped from two real public-domain hymnal pages on Wikimedia Commons (rows below). The app reading was written by hand from a close reading by the preparing agent, which is not a trained music reader. All five need human review (four) or are inconclusive (one).

## Sources of the rendered items

| Source file | Title | Provenance | Rights basis | SHA-256 of file used |
|---|---|---|---|---|
| `good-king-wenceslas-dfc9c0d0.musicxml` | Good King Wenceslas | OpenTiles catalogue (KunalGehlot/OpenTiles) @29c35d29, catalogue/pieces/good-king-wenceslas/score.musicxml | CC0 1.0 (file says 'CC0 1.0: no rights reserved'); original simplified arrangement of a public-domain carol | `dfc9c0d0020264ec…` |
| `amazing-grace-bb9eb274.musicxml` | Amazing Grace | OpenTiles catalogue @29c35d29, catalogue/pieces/amazing-grace/score.musicxml | CC0 1.0; original simplified arrangement of a public-domain hymn | `bb9eb27407e608a0…` |
| `silent-night-8d818d66.musicxml` | Silent Night | OpenTiles catalogue @29c35d29, catalogue/pieces/silent-night/score.musicxml | CC0 1.0; original simplified arrangement of a public-domain carol | `8d818d66ef33ab36…` |
| `levs.musicxml` | Lift Every Voice and Sing | music21 corpus (cuthbertLab/music21) @40e95ae5, music21/corpus/johnson_j_r/lift_every_voice.mxl (unzipped; same bytes as public/library/lift-every-voice-and-sing-7606a3f0.mxl) | Public domain work (1905); file rights text 'Public Domain (Encoding by MSAC: CC0)' | `9849e58e8c57a486…` |
| `where-you-lead-8f016518.musicxml` | Where You Lead (hymn: Father, hear the prayer we offer) | cmpilato/worship-music @b09635b8, Where_You_Lead/Where_You_Lead.musicxml | File rights text 'Public Domain'; repository README: PD or CC BY 3.0 per file | `8f0165180ede84b1…` |
| `at-calvary-0a1954a2.musicxml` | At Calvary | cmpilato/worship-music @b09635b8, At_Calvary_I_Am_Free/At_Calvary_(I_Am_Free).musicxml | File rights text 'Public Domain' (Newell/Towner, 1895) | `0a1954a2174be8cb…` |
| `evening-song-closed-score.musicxml` | Evening Song (sample) | Project-owned test fixture, 'Original composition for Solfa Studio' (derived from src/import/samples/evening-song.musicxml) | Owner's own work; no third-party rights. Owner confirmation of release under the repo MIT licence recommended | `7487b1217ce05192…` |
| `hark-style-closed-score.musicxml` | Morning Song (hark-style test fixture) | Project-owned test fixture, 'original hymn-like piece written for Solfa Studio' | Owner's own work; no third-party rights. Owner confirmation recommended | `8f3d134308bcadd5…` |
| `synthetic-meter-change.musicxml` | Meter Change Test (SYNTHETIC) | Project-owned synthetic piece, 'Synthetic benchmark piece (original)' | Owner's own work; no third-party rights. Owner confirmation recommended | `f2033e869e519df0…` |

Licence evidence for the library files is in `docs/music-library-sources.md` (repository root). Layout settings (paper size, scale) follow `/projects/sandbox/.compat4/omr/sheets.json` of the earlier OMR benchmark; the page images are rendered at 150 dpi with the page height trimmed to the music, and crops at 160 dpi.

## Real scans

| File | Source | Rights basis | Retrieved |
|---|---|---|---|
| `dataset/images/real/tryggare-page.jpg` (unmodified original, sha256 `a9e08988…`), `tryggare-natural-crop.jpg`, `tryggare-bass-crop.jpg` | Wikimedia Commons, File:Tryggare kan ingen vara.jpg (https://commons.wikimedia.org/wiki/File:Tryggare_kan_ingen_vara.jpg), a page of *De Ungas Sångbok: utgiven för Söndagsskolan Ungdomsmötet och hemmet*, Chicago 1914, hymn no. 150 'Guds barns trygghet', words Lina Sandell, Swedish folk melody | Published 1914, so public domain in the US (published before 1929); Commons tag 'Public domain'. Melody and text are also old (Sandell d. 1903) | 2026-12-19 (system clock) |
| `dataset/images/real/holy-page.jpg` (0.6x downscale of the original, original sha256 `c8be408e…`), `holy-key-crop.jpg` | Wikimedia Commons, File:Holy, holy, holy! Lord God Almighty Japanese.JPG (https://commons.wikimedia.org/wiki/File:Holy,_holy,_holy!_Lord_God_Almighty_Japanese.JPG), page of 『讃美歌』(Japanese hymnal), 1903, tune Nicaea by J. B. Dykes (1861), words R. Heber (1827), with a tonic sol-fa line | Published 1903 (before 1929, so US public domain); Commons tag 'Public domain'; underlying music and words by authors who died in 1876 and 1826. The Japanese-law status of the 1903 editorial work was not separately checked | 2026-12-19 |

Fetching: one Commons API metadata call and four file downloads (two files, 'Hark! The Herald Angels Sing Japanese.JPG' and 'The Shining Shore hymn.png', were downloaded, not used and not committed), identified user agent, 3 s between requests. `hymnary.org/robots.txt` (crawl-delay 5, no scan fetched) and `imslp.org/robots.txt` were looked at; no page was fetched from either site. Crops are rectangles of the original with a rescale (x2 for the Tryggare crops); the page of the Holy scan is downscaled 0.6x; nothing else was edited.

## Items

Status: V = verified by construction; H = needs human review; I = inconclusive (excluded from accuracy scoring). 'Hard' = in the repeat subset (`dataset/hard-subset.json`, fixed before any run).

| Item | Origin | Source | Measures | Features | Crop (px) | Page (px) | Status | Hard |
|---|---|---|---|---|---|---|---|---|
| CD-001 | rendered | Lift Every Voice and Sing | 1–2 | SATB open score; naturals; flats; 6/8 | 615×696 | 1241×973 | V | yes |
| CD-002 | rendered | Good King Wenceslas | 1–4 | key-signature accidental; grand staff | 946×327 | 1241×603 | V |  |
| CD-003 | rendered | Evening Song (sample) | 4–5 | SATB closed score; rests | 529×361 | 1241×487 | V | yes |
| CD-004 | rendered | Morning Song (hark-style test fixture) | 5–7 | SATB closed score; accidentals; voice 2 rest | 834×305 | 1241×1008 | V | yes |
| CD-005 | rendered | Lift Every Voice and Sing | 5–6 | SATB open score; part identity; flats | 547×708 | 1241×973 | V | yes |
| CD-006 | rendered | Silent Night | 1–4 | dotted notes; 6/8; grand staff | 716×327 | 875×772 | V |  |
| CD-007 | rendered | Where You Lead (hymn: Father, hear the prayer we offer) | 3–6 | control; ties; dotted notes; 6/8 | 736×189 | 875×903 | V |  |
| CD-008 | rendered | Good King Wenceslas | 5–8 | control; grand staff; key-signature accidental | 851×303 | 1241×603 | V |  |
| CD-009 | rendered | Lift Every Voice and Sing | 7–8 | SATB open score; ties; accidentals; 6/8 | 669×692 | 1241×973 | V | yes |
| CD-010 | rendered | Meter Change Test (SYNTHETIC) | 7–9 | key change; meter change; SATB closed score | 725×361 | 1241×510 | V | yes |
| CD-011 | rendered | Evening Song (sample) | 4–6 | control; SATB closed score; rests; flats | 651×361 | 1241×487 | V |  |
| CD-012 | rendered | Amazing Grace | 0–3 | dotted notes; grand staff; flats; pickup bar | 703×327 | 1241×434 | V |  |
| CD-013 | rendered | Lift Every Voice and Sing | 3–4 | control; SATB open score; flats; 6/8 | 614×696 | 1241×973 | V | yes |
| CD-014 | rendered | Morning Song (hark-style test fixture) | 8–9 | control; SATB closed score; ties | 525×320 | 1241×1008 | V |  |
| CD-015 | rendered | Amazing Grace | 4–7 | control; grand staff; flats; dotted notes | 674×303 | 1241×434 | V |  |
| CD-016 | rendered | At Calvary | 5–8 | control; lyrics; flats; verse number | 1321×260 | 875×907 | V |  |
| CD-017 | rendered | Silent Night | 5–8 | 6/8; grand staff | 586×303 | 875×772 | V |  |
| CD-018 | rendered | Evening Song (sample) | 1–3 | SATB closed score; dotted notes; octave | 780×361 | 1241×487 | V |  |
| CD-019 | rendered | Where You Lead (hymn: Father, hear the prayer we offer) | 9–10 | chords; 6/8; lyrics | 480×271 | 875×903 | V | yes |
| CD-020 | rendered | Morning Song (hark-style test fixture) | 3–4 | SATB closed score; pitch step | 623×327 | 1241×1008 | V |  |
| CD-021 | rendered | Meter Change Test (SYNTHETIC) | 4–5 | control; ties; meter change; SATB closed score | 577×368 | 1241×510 | V |  |
| CD-022 | rendered | Evening Song (sample) | 6–8 | SATB closed score; lyrics | 646×363 | 1241×487 | V |  |
| CD-023 | rendered | Meter Change Test (SYNTHETIC) | 9–10 | accidentals; SATB closed score; 6/8 | 496×365 | 1241×510 | V |  |
| CD-024 | real scan | Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914) | crop | real scan; naturals; chords; grand staff; SATB on two staves; sharps in key signature | 760×340 | 1447×1079 | H | yes |
| CD-025 | real scan | Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914) | crop | real scan; control; naturals; chords; grand staff; paired with the mutated reading of the same crop | 760×340 | 1447×1079 | H |  |
| CD-026 | real scan | Tryggare kan ingen vara (De Ungas Sångbok, Chicago 1914) | crop | real scan; visually ambiguous accidental; bass staff; chords | 760×290 | 1447×1079 | I | yes |
| CD-027 | real scan | Holy, Holy, Holy (Japanese Hymnal 讃美歌, 1903) | crop | real scan; control; lyrics/symbols that could be mistaken for notation; tonic sol-fa line printed above staff; poor print quality; grand staff | 820×430 | 925×1388 | H |  |
| CD-028 | real scan | Holy, Holy, Holy (Japanese Hymnal 讃美歌, 1903) | crop | real scan; key signature; lyrics/symbols that could be mistaken for notation; tonic sol-fa line printed above staff; poor print quality; grand staff | 820×430 | 925×1388 | H |  |

The `Features` column lists tags the benchmark was designed to cover; 'control' means the app reading is correct and must not be corrected. Coverage against the B1 list is in `EXPERIMENT-PLAN.md`.

## Known gaps in the collection

- Only 5 of 28 items are real scans, and only 2 real pages. The rendered items cannot show scan noise, show-through, worn print or hand-engraving quirks. This is a deliberate trade for ground truth that is checkable by construction. More real scans with human-read ground truth would make the result more realistic.
- 'Cross-staff notes' are not covered: none of the nine source files has cross-staff beaming or notes moved between staves.
- Slurs (as distinct from ties) are not covered by the rendered items; the Holy scan has slurs/ties but no reading of them was prepared.
- Rendered items by Solfa Studio's own fixtures (CD items from `evening`, `hark`, `synth`) are the project's own compositions. Three of the 23 sources are in that category.
