# Music Practice Library sources and licences

This page records where every score in the Clef2Do Music Practice Library (`public/library/`) came from, which sources were looked at and left out, and why. It is the evidence behind `public/library/catalogue.json`. The 24 OpenScore Lieder scores that used to be here were removed (D-091): they were art songs for voice and piano, not music to practise in a choir.

## What the library is

- 9 individual scores, 710,038 bytes of score files in total (a test keeps the library under 2 MB). Plain `.musicxml` files are served as they are; the host compresses them in transit.
- Hymns and carols only. Each file is copied byte for byte from a public GitHub repository at a pinned commit. Nothing was transcribed, re-engraved or edited by Clef2Do.
- A file is included only if: its licence is stated both in its own `<rights>` text and by the repository, the licence allows redistribution, it imports with Clef2Do's importer, and its notes play to the end (a test checks all four for every file; a run in a headless browser also played each one to the end; headless Chromium has no audio, so sound was not checked).
- **Not every score is a choir score.** The nine below are what passed. One is SATB, three are hymn encodings with a melody line, words and chord symbols, and five are simple two-hand piano arrangements without words by the OpenTiles project. The guide says so.
- The library is small on purpose. No backend and no web search are involved: the catalogue and the files are same-origin static files, searched on the device.

## Per-score provenance

The permalink is the file at the pinned commit. Origins and commits:

| Origin | Repository | Pinned commit |
| --- | --- | --- |
| music21 corpus | https://github.com/cuthbertLab/music21 | `40e95ae567fe8b8e35317447dc74d5cdbb2fb83d` |
| Worship Music by C. Michael Pilato | https://github.com/cmpilato/worship-music | `b09635b8887afab8a01936d22ddb1e9341f7b654` |
| OpenTiles catalogue | https://github.com/KunalGehlot/OpenTiles | `29c35d29d8edd6bcc0406af753fe93acfd341f79` |

| Title | Credited to (from the file) | Format | Source path (pinned file) | Licence | Origin | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| Lift Every Voice and Sing | J. Rosamond Johnson | MXL | [music21/corpus/johnson_j_r/lift_every_voice.mxl](https://github.com/cuthbertLab/music21/blob/40e95ae567fe8b8e35317447dc74d5cdbb2fb83d/music21/corpus/johnson_j_r/lift_every_voice.mxl) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | music21 corpus | `7606a3f0797dc1c3917627411146af82fd1a161dae7ae5c1616bdc5615a600fb` |
| At Calvary | William Reed Newell; Daniel Brink Towner; C. Michael Pilato | MusicXML | [At_Calvary_I_Am_Free/At_Calvary_(I_Am_Free).musicxml](https://github.com/cmpilato/worship-music/blob/b09635b8887afab8a01936d22ddb1e9341f7b654/At_Calvary_I_Am_Free/At_Calvary_(I_Am_Free).musicxml) | [Public domain](https://creativecommons.org/publicdomain/mark/1.0/) | Worship Music by C. Michael Pilato | `0a1954a2174be8cb2917410e5a0c3882f02bf1e667ad8c67b241a81166812978` |
| For a Thousand Tongues | C. Michael Pilato; Charles Wesley | MusicXML | [For_a_Thousand_Tongues/For_a_Thousand_Tongues.musicxml](https://github.com/cmpilato/worship-music/blob/b09635b8887afab8a01936d22ddb1e9341f7b654/For_a_Thousand_Tongues/For_a_Thousand_Tongues.musicxml) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | Worship Music by C. Michael Pilato | `2c60d5e37e113d156e524cb441025486b7f9cfb872da658e2b4239043f2d38da` |
| Where You Lead | Love Maria Willis; Samuel Longfellow; C. Michael Pilato | MusicXML | [Where_You_Lead/Where_You_Lead.musicxml](https://github.com/cmpilato/worship-music/blob/b09635b8887afab8a01936d22ddb1e9341f7b654/Where_You_Lead/Where_You_Lead.musicxml) | [Public domain](https://creativecommons.org/publicdomain/mark/1.0/) | Worship Music by C. Michael Pilato | `8f0165180ede84b10b7f158314539aff30937b582f78246b260e0b24c77e530e` |
| Amazing Grace | Traditional | MusicXML | [catalogue/pieces/amazing-grace/score.musicxml](https://github.com/KunalGehlot/OpenTiles/blob/29c35d29d8edd6bcc0406af753fe93acfd341f79/catalogue/pieces/amazing-grace/score.musicxml) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | OpenTiles catalogue | `bb9eb27407e608a067701045c9bd7cd1c43b8c36da55c93ae59cc0a9069cd240` |
| Silent Night | Franz Xaver Gruber | MusicXML | [catalogue/pieces/silent-night/score.musicxml](https://github.com/KunalGehlot/OpenTiles/blob/29c35d29d8edd6bcc0406af753fe93acfd341f79/catalogue/pieces/silent-night/score.musicxml) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | OpenTiles catalogue | `8d818d66ef33ab36baee49203a2ab98aab47b960318787d68795d87ce2df3508` |
| Good King Wenceslas | Traditional | MusicXML | [catalogue/pieces/good-king-wenceslas/score.musicxml](https://github.com/KunalGehlot/OpenTiles/blob/29c35d29d8edd6bcc0406af753fe93acfd341f79/catalogue/pieces/good-king-wenceslas/score.musicxml) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | OpenTiles catalogue | `dfc9c0d0020264ec852c64c46433c7b43ecb27054092b3d8b2a2854a016ded14` |
| Deck the Halls | Traditional | MusicXML | [catalogue/pieces/deck-the-halls/score.musicxml](https://github.com/KunalGehlot/OpenTiles/blob/29c35d29d8edd6bcc0406af753fe93acfd341f79/catalogue/pieces/deck-the-halls/score.musicxml) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | OpenTiles catalogue | `ffad11eae61efe79ed4f0f9930563f0bd9764d35bc67e97fa2430b92d629b327` |
| We Wish You a Merry Christmas | Traditional | MusicXML | [catalogue/pieces/we-wish-you-a-merry-christmas/score.musicxml](https://github.com/KunalGehlot/OpenTiles/blob/29c35d29d8edd6bcc0406af753fe93acfd341f79/catalogue/pieces/we-wish-you-a-merry-christmas/score.musicxml) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | OpenTiles catalogue | `93cb6c610f45014e17a09fc5c059bac4541a9b2fbe9a96fe2dd7856dd73cc5ae` |

## Licence evidence

- **Lift Every Voice and Sing** (music21): the file says `Public Domain (Encoding by MSAC: CC0)`. The music21 `corpus/license.txt` says each file carries its own licence and that some may restrict commercial use, so only this file with an explicit CC0 encoding statement was taken.
- **Worship Music by C. Michael Pilato**: the repository README says "All musical compositions in this repository carry a Creative Commons Attribution 3.0 Unported (CC BY 3.0) license or are in the Public Domain." Each file repeats its own status: `License: CC-BY-3.0` for For a Thousand Tongues, and `Public Domain` for At Calvary and Where You Lead. CC BY 3.0 requires credit, which the library shows in "About this score".
- **OpenTiles catalogue**: `catalogue/LICENSE` is CC0 1.0 Universal, the catalogue README says it lists only verified public-domain or CC0 scores, and each piece has a `provenance.json` with `source_licence: CC0-1.0`, `verified: true` and an edition note saying it is an original simplified arrangement of a public-domain melody, not copied from a published edition. The files say `CC0 1.0: no rights reserved`. The OpenTiles repository as a whole is AGPL-3.0 for code; only the `catalogue/` folder, which has its own CC0 licence, was used.
- A test checks that the rights text in each file equals the text recorded in `src/library/librarySources.ts`.

## What was investigated

This investigation is **not exhaustive**. Network access was limited to GitHub, and the public GitHub search was used.

| Source | Licence evidence | Result | Why |
| --- | --- | --- | --- |
| music21 corpus, Lift Every Voice and Sing | File: Public Domain, encoding CC0 | **Included** | Clear, and imports and plays. |
| music21 corpus, Bach chorales and the rest of the corpus | Mixed or none; many files have no rights text, some are CC BY-SA or non-commercial | Excluded | The corpus licence file says licences differ per file. Only the explicit CC0 hymn was taken. Bach chorale encodings with no stated licence are not used. |
| music21 corpus, per-file rights scan (D-092) | Every `.mxl`, `.xml` and `.musicxml` file outside the Palestrina, Ryan's Mammoth, Monteverdi, O'Neill's, Trecento, Josquin and Essen folders (502 files, at the pinned commit) was opened and its `<rights>` text read. 410 Bach chorale files, and all Beethoven, Mozart, Haydn, Schumann (Robert) and Schoenberg files, have no rights text. The few that do are CC BY-SA 3.0 (Beach, Ciconia, Luca), CC BY (Corelli), "Copyright", "All Rights Reserved", or public domain but not choral hymns (Foster's Brown Hair lead sheet, a Weber clarinet concertino) | Excluded | `corpus/license.txt` says some files may not be used commercially and gives no licence for files without rights text, so a file with no rights text is not clearly free. None of the files with a clear licence is a SATB hymn or carol. The corpus has no other hymn than Lift Every Voice and Sing. |
| mzealey/openhymnal (Open Hymnal Project clone) | No licence file; sources are ABC text, no MusicXML | Excluded | Redistribution rights are not stated in the repository, and converting ABC would mean producing a new score. |
| crenem/Cantus-Proprius | GPL-3.0 | Excluded | A code licence, and the hymn texts and tunes are the project's own settings. |
| cmpilato/worship-music | README and files: CC BY 3.0 or public domain | **Included** (3 of 17 songs) | Hymns with clear rights. The other songs are modern worship songs, not hymns; Christ Is Our Cornerstone (public domain) was left out because the importer rejects it (a hidden note in voice 2). |
| KunalGehlot/OpenTiles `catalogue/` | CC0 1.0 with per-piece provenance | **Included** (5 of 7 carols and hymns) | private test hymn L The Herald Angels Sing and Joy to the World are only the opening bars, so they were left out. |
| Other GitHub repositories with hymn or carol MusicXML (SBurrell23/Sheets, Dcanadian/SDA-Hymnal-World, kimyir111/PPP, crescendoacademyec/inicio, seidleroni/PianoSheetMusic, davidtorosyan/resonate, egao1980/score-parity, mattvenn/choir-app and others) | No licence for the music, or "Copyright" text, or machine-made files with no provenance | Excluded | Redistribution rights are not stated. The SDA hymnal is a modern copyrighted book. |
| sjbowden/Cantique-de-la-Mission-Belge-de-Bruxelles, KeyInSight, UkePack | No licence, or code licence only | Excluded | A licence for the code is not a licence for the score. |
| Pass B (post-release corrections): music21 `LICENSE` and `corpus/license.txt` | The software is BSD. The corpus licence says each encoding carries its own licence, some may not be used commercially, and files without a stated licence get none from the corpus | Excluded | Confirms the D-092 rule: a file with no rights text (all Bach chorales) is not clearly free. |
| Pass B: GitHub repository search for "hymnal musicxml", "hymn musicxml satb", "chorale musicxml public domain": jodi-ivan/numbered-notation-xml, olin256/mesni-zpevy-doprovody, nmharmon8/sheet-music-scanner-benchmark, reedperkins/grammatical-induction-phrase-segmentation | No licence for the repository (jodi-ivan, olin256, reedperkins) or NOASSERTION (nmharmon8); the last two are an OMR benchmark and a research repository, not hymn collections | Excluded | Redistribution rights are not stated, and none is a clear-rights SATB hymn. Searches for egao1980/score-parity, Reese-max/UkePack and SBurrell23/Sheets repeated earlier exclusions. No entry was added. |
| OpenScore Lieder | CC0 | Removed (D-091) | Art songs for voice and piano, not practice music for a choir. |
| Chorale-Corpus / Bach_JS (Bach chorales) | CC BY-NC-SA | Excluded | The non-commercial and share-alike terms are not free to redistribute. |
| MuseTrainer scores, maialib examples | No clear per-score licence | Excluded | Redistribution rights are not stated for each score. |
| The owner's private hymn investigation files | Private | Not used | They are not published or copied into this repository. |
| cpdl.org, musescore.com, hymnary.org | Not reachable from the build environment (HTTP 403) | Not checked | Listed in the guide only as unchecked places the user can visit (see below). |

## The guide's "Other places to find MusicXML"

MuseScore.com and CPDL are shown as short named links, marked "opens a website; needs internet", and described as websites that Clef2Do has not checked, with licences that vary and a note that a PDF will not work. They are not part of the library and no file from them is copied. IMSLP was left out because it is mostly PDFs.

## How the library files are made

- `src/library/librarySources.ts` lists the origins (repository and pinned commit) and the chosen files by path, with titles, categories, search names, licence and the expected rights text.
- `SOLFA_LIBRARY_WRITE=1 SOLFA_LIBRARY_SRC_DIR=<dir> pnpm exec vitest --run src/library` copies the files to `public/library/<id>-<first 8 hex of sha256>.<mxl|musicxml>` and rewrites `catalogue.json`. `<dir>` has one folder per origin id (`music21`, `worship`, `opentiles`), each holding the files at their repository paths, fetched from the pinned commit. Without `SOLFA_LIBRARY_SRC_DIR` it re-reads the files already there, so a second run changes nothing.
- `src/library/__tests__/catalogue.test.ts` runs with every `pnpm test`. It fails if a file is missing, changed or unlisted, no longer imports, does not play to the end, has a different key or parts list than the catalogue, lacks source or licence fields, uses a banned source, or if the library grows past the size budget.
- The service worker does not precache `library/*.mxl` or `library/*.musicxml`. A score is stored in the `solfa-library-v1` cache the first time it is opened, so it then works offline. The catalogue is precached.
