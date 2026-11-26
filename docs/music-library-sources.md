# Music Practice Library sources and licences

This page records where every score in the Clef2Do Music Practice Library (`public/library/`) came from, which sources were looked at and left out, and why. It is the evidence behind `public/library/catalogue.json`.

## What the library is

- 24 individual scores, 191,060 bytes of score files in total (a test keeps the library under 2 MB).
- All of them come from one source: [OpenScore Lieder](https://github.com/OpenScore/Lieder), pinned to commit `38c5db510224d9facdc4b08d741fc788cfb58ea8`.
- Only the chosen files were copied, byte for byte. The repository was not forked or mirrored.
- These are **art songs for one voice with piano**, not congregational SATB hymns. The categories (Christmas, Sacred song, Lullaby, Evening, Art song) say so. No verified, clearly licensed SATB hymn set was found (see the table below).
- Every file imports in Clef2Do. Candidates that did not import were left out (for example Cornelius "Die Hirten" and "Christus der Kinderfreund", Beethoven "Busslied", Brahms "Geistliches Wiegenlied", Fauré "Hymne").
- Keys are read from the first measure by Clef2Do's importer. These files do not state major or minor, so the catalogue shows the key signature (for example "1 sharp"), not a key name.

## Licence evidence for OpenScore Lieder

- The repository has a `LICENSE.txt` containing the full text of [Creative Commons CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). It was read at the pinned commit.
- Each chosen file also carries `<rights>OpenScore (CC0)</rights>` inside the MusicXML. A test checks this for every file.
- Composer, lyricist, translator and the "Transcribed by" credit are read from each file's own metadata and stored in the catalogue. CC0 does not require attribution; Clef2Do shows it anyway.
- The underlying works are 18th and 19th century compositions. The OpenScore engravings are the part released under CC0.

## What was investigated

This investigation is **not exhaustive**. The GitHub search API was rate limited, and several sites could not be opened from the environment used.

| Source | Licence evidence | Result | Why |
| --- | --- | --- | --- |
| [OpenScore Lieder](https://github.com/OpenScore/Lieder) | `LICENSE.txt` is CC0 1.0 Universal; each file says `OpenScore (CC0)` | **Included** (24 scores) | Clear licence, individual files, MusicXML (.mxl), author and transcriber named in each file. Art songs, not hymns. |
| OpenScore StringQuartets (GitHub) | CC0 | Excluded | The licence is fine, but string quartets are not practice music for singers. |
| Chorale-Corpus / Bach_JS (Bach chorales) | Judged CC BY-NC-SA earlier (decision D-056) | Excluded | The non-commercial and share-alike terms are not free to redistribute. |
| MuseTrainer scores | No clear per-score licence | Excluded | Redistribution rights are not stated for each score. |
| maialib test scores | No clear per-score licence | Excluded | Same reason. |
| The owner's 16 hymn files | Judged not clearly redistributable | Excluded | Rights unclear, so they are not published. |
| bdumont/Open-Hymnal (GitHub) | None to read | Excluded | The repository is empty (the GitHub tree API reports "Git Repository is empty"). |
| sjbowden/Cantique-de-la-Mission-Belge-de-Bruxelles (GitHub) | No `LICENSE` file (404) | Excluded | A modern hymn that is still under copyright, with no licence granting reuse. |
| cpdl.org | Could not be fetched (HTTP 403) | Not verified, not included | No licence could be read. |
| musescore.com | Could not be fetched (HTTP 403) | Not verified, not included | Same. |
| hymnary.org | Could not be fetched (HTTP 403) | Not verified, not included | Same. |
| musicxml.com example set | Not verified | Not included | Licence and file terms were not checked. These are test files, not songs. |
| fourscoreandmore.org (OpenScore home) | Not verified | Not used | Not opened; the GitHub repository was used instead. |

**No verified, clearly licensed SATB congregational hymn set was found.** Add any new source to this table, with its licence evidence, before adding a file from it.

## How the library files are made

- `src/library/librarySources.ts` lists the chosen files by path, with titles, categories and search names.
- `SOLFA_LIBRARY_WRITE=1 SOLFA_LIEDER_DIR=<checkout of OpenScore/Lieder at the pinned commit> pnpm exec vitest --run src/library` copies the files to `public/library/<id>-<first 8 hex of sha256>.mxl` and rewrites `catalogue.json`. Without `SOLFA_LIEDER_DIR` it re-reads the files already there, so a second run changes nothing.
- `src/library/__tests__/catalogue.test.ts` runs with every `pnpm test`. It fails if a file is missing, changed, no longer imports, has a different key or parts list than the catalogue, lacks source or licence fields, or if the library grows past the size budget.

## Per-score provenance

Every file is byte-identical to the file at the path shown, at commit `38c5db510224d9facdc4b08d741fc788cfb58ea8` of `https://github.com/OpenScore/Lieder`. All are CC0 1.0.

| Title | Composer | Lyricist | Source path (link to the pinned file) | Licence | SHA-256 |
| --- | --- | --- | --- | --- | --- |
| Christbaum | Peter Cornelius | Peter Cornelius | [scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/1_Christbaum/lc7006856.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Cornelius%2C_Peter/Weihnachtslieder%2C_Op.8/1_Christbaum/lc7006856.mxl) | CC0 1.0 | `aed02498838cbed5c326f3814b0ff1bc19cf9c1cc6873e03f21248166ffcc3e3` |
| Die Könige | Peter Cornelius | Peter Cornelius | [scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/3a_Die_Könige/lc7011202.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Cornelius%2C_Peter/Weihnachtslieder%2C_Op.8/3a_Die_K%C3%B6nige/lc7011202.mxl) | CC0 1.0 | `22eb8d83daa136ad0eb8e8952b06a6aa91ea36e1e60b0f3745d2a568f30125f6` |
| Simeon | Peter Cornelius | Peter Cornelius | [scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/4_Simeon/lc7018964.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Cornelius%2C_Peter/Weihnachtslieder%2C_Op.8/4_Simeon/lc7018964.mxl) | CC0 1.0 | `e7dfe7d3ea611dbacfc15f5597ccfd1a597585afac5b17ac5488f45773280eb8` |
| Christkind | Peter Cornelius | Peter Cornelius | [scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/6_Christkind/lc7019290.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Cornelius%2C_Peter/Weihnachtslieder%2C_Op.8/6_Christkind/lc7019290.mxl) | CC0 1.0 | `b0dd96c147fab99dd65b4634e2c0ea0e446e18588c512ad51c7bb0c19cd3f793` |
| Wiegenlied (Cornelius) | Peter Cornelius | Peter Cornelius | [scores/Cornelius,_Peter/6_Lieder,_Op.1/3_Wiegenlied/lc5054946.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Cornelius%2C_Peter/6_Lieder%2C_Op.1/3_Wiegenlied/lc5054946.mxl) | CC0 1.0 | `d29b08c3255b67429a1b039d5f41b2fd050dc0a5cbbf9a8858a5988cff45da96` |
| Bitten | Ludwig van Beethoven | Christian Fürchtegott Gellert | [scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/1_Bitten/lc5115311.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Beethoven%2C_Ludwig_van/6_Lieder%2C_Op.48/1_Bitten/lc5115311.mxl) | CC0 1.0 | `e211bc4cb7e974c802fefc6835ab015db57983239d33b141ec1043714e6891f2` |
| Die Ehre Gottes aus der Natur | Ludwig van Beethoven | Christian Fürchtegott Gellert | [scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/4_Die_Ehre_Gottes_aus_der_Natur/lc5121134.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Beethoven%2C_Ludwig_van/6_Lieder%2C_Op.48/4_Die_Ehre_Gottes_aus_der_Natur/lc5121134.mxl) | CC0 1.0 | `b67aa71af5a4521ef9b4f3645b346598b7199c73b81471a047c4034713011b7d` |
| Gottes Macht und Vorsehung | Ludwig van Beethoven | Christian Fürchtegott Gellert | [scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/5_Gottes_Macht_und_Vorsehung/lc5121692.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Beethoven%2C_Ludwig_van/6_Lieder%2C_Op.48/5_Gottes_Macht_und_Vorsehung/lc5121692.mxl) | CC0 1.0 | `de665a004f7c55d30bf648b2b5ad17ab3afff16713a960f9441dce8ddce5b0ad` |
| Wiegenlied (Brahms) | Johannes Brahms | Traditional, from Des Knaben Wunderhorn, and Georg Scherer | [scores/Brahms,_Johannes/5_Lieder,_Op.49/4_Wiegenlied/lc5701612.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Brahms%2C_Johannes/5_Lieder%2C_Op.49/4_Wiegenlied/lc5701612.mxl) | CC0 1.0 | `5867b883ba1d159f234a3764a0f3f467afdd78cf6ee4698bca17d52d3a4f65db` |
| Abenddämmerung | Johannes Brahms | Adolf Friedrich von Schack | [scores/Brahms,_Johannes/5_Lieder,_Op.49/5_Abenddämmerung/lc4978492.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Brahms%2C_Johannes/5_Lieder%2C_Op.49/5_Abendd%C3%A4mmerung/lc4978492.mxl) | CC0 1.0 | `5c67f484735c5d97ca8de2f586c11356660a07b7fbabe2b0de85e3217dfc65f7` |
| Wiegenlied (Kinkel) | Johanna Kinkel (1846 edition originally published under the name J. Mathieux) | Johanna Kinkel | [scores/Kinkel,_Johanna/6_Lieder,_Op.15/3_Wiegenlied/lc6247576.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Kinkel%2C_Johanna/6_Lieder%2C_Op.15/3_Wiegenlied/lc6247576.mxl) | CC0 1.0 | `e8fc8d2a11da5fbf1e5d619c5b2a6ccdae020458d3d578547f9ee076bab330e1` |
| Abendfeier | Johanna Kinkel (originally published under the name Johanna Mathieux) | Emanuel Geibel | [scores/Kinkel,_Johanna/6_Gedichte,_Op.8/4_Abendfeier/lc6137812.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Kinkel%2C_Johanna/6_Gedichte%2C_Op.8/4_Abendfeier/lc6137812.mxl) | CC0 1.0 | `8954ed6ce37d2a573a87757e48b15657f569f560afad18c83c85a2c72605e13d` |
| Wiegenlied (Le Beau) | Luise Adolpha Le Beau | August Heinrich Hoffmann von Fallersleben | [scores/Le_Beau,_Luise_Adolpha/5_Lieder,_Op.7/5_Wiegenlied/lc6577137.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Le_Beau%2C_Luise_Adolpha/5_Lieder%2C_Op.7/5_Wiegenlied/lc6577137.mxl) | CC0 1.0 | `41dbda24d27643b0119a1143f527678fa6a93152a470a1a024799af810355754` |
| Niederländisches Wiegenlied | Clara Faisst | Oscar Ludwig Bernhard Wolff | [scores/Faisst,_Clara_Mathilda/4_Lieder,_Op.1/2_Niederländisches_Wiegenlied/lc6260377.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Faisst%2C_Clara_Mathilda/4_Lieder%2C_Op.1/2_Niederl%C3%A4ndisches_Wiegenlied/lc6260377.mxl) | CC0 1.0 | `3bba29012da3acee9a5344edd1d50546088d73ca729a024e972852436442da08` |
| Des Müden Abendlied | Robert Franz | Emanuel Geibel | [scores/Franz,_Robert/6_Gesänge,_Op.26/4_Des_Müden_Abendlied/lc6805149.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Franz%2C_Robert/6_Ges%C3%A4nge%2C_Op.26/4_Des_M%C3%BCden_Abendlied/lc6805149.mxl) | CC0 1.0 | `04ef527784e18786c640d6d672cd2d2df7f6fd04261595dd025d07ae615da4c1` |
| Abendglocken | Emilie Mayer | Johann Nepomuk Vogl | [scores/Mayer,_Emilie/2_Gesänge/1_Abendglocken/lc5823419.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Mayer%2C_Emilie/2_Ges%C3%A4nge/1_Abendglocken/lc5823419.mxl) | CC0 1.0 | `bf1a2552c54823d389cfd8d33da0416ced956032ba8a4918bda9e83ab1647a70` |
| Des Baches Wiegenlied | Franz Schubert | Wilhelm Müller | [scores/Schubert,_Franz/Die_schöne_Müllerin,_D.795/20_Des_Baches_Wiegenlied/lc4985931.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schubert%2C_Franz/Die_sch%C3%B6ne_M%C3%BCllerin%2C_D.795/20_Des_Baches_Wiegenlied/lc4985931.mxl) | CC0 1.0 | `54be136016046d2e9bf589eefd641b71ec1f7be329dd661f1512ae2b16ab87b1` |
| Ellens Gesang III (Ave Maria) | Franz Schubert | Sir Walter Scott | [scores/Schubert,_Franz/Op.52/6_Ellens_Gesang_III,_D.839_(Ave_Maria)/lc6389103.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schubert%2C_Franz/Op.52/6_Ellens_Gesang_III%2C_D.839_(Ave_Maria)/lc6389103.mxl) | CC0 1.0 | `7929829d7f4134eea7abfc89de2ac4665534f62a247f56bc202a80ab734b0e3b` |
| Abendbild | Fanny (Mendelssohn) Hensel | Nikolaus Lenau | [scores/Hensel,_Fanny/5_Lieder,_Op.10/3_Abendbild/lc4919798.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Hensel%2C_Fanny/5_Lieder%2C_Op.10/3_Abendbild/lc4919798.mxl) | CC0 1.0 | `12e2b96f8b51d4ecd29925a11906bd0088fb778e2591d83bbe65205364a01bd9` |
| An Laura | Corona Elisabeth Wilhelmine Schröter | Anonymous | [scores/Schröter,_Corona/25_Lieder/03_An_Laura/lc6019054.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter%2C_Corona/25_Lieder/03_An_Laura/lc6019054.mxl) | CC0 1.0 | `71c73a2085a8e99f6ad9dda03c2b9d9c0e42e6ac77d1ade954e3243471b23ea3` |
| Der Winter | Corona Elisabeth Wilhelmine Schröter | Anonymous | [scores/Schröter,_Corona/25_Lieder/21_Der_Winter/lc6053913.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter%2C_Corona/25_Lieder/21_Der_Winter/lc6053913.mxl) | CC0 1.0 | `659df769afaca8e44070e0febf186bc6a84cefaba878814ad06b0a9a59f98db6` |
| An eine Blume | Corona Elisabeth Wilhelmine Schröter | Johann Gottfried Herder | [scores/Schröter,_Corona/25_Lieder/22_An_eine_Blume/lc6053984.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter%2C_Corona/25_Lieder/22_An_eine_Blume/lc6053984.mxl) | CC0 1.0 | `8c52e340e47c44b91e5828aed607258a64748cfaa242450973e5287988b577f8` |
| Mollys Abschied | Ludwig van Beethoven | Gottfried August Bürger | [scores/Beethoven,_Ludwig_van/8_Lieder,_Op.52/5_Mollys_Abschied/lc6491411.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Beethoven%2C_Ludwig_van/8_Lieder%2C_Op.52/5_Mollys_Abschied/lc6491411.mxl) | CC0 1.0 | `404e1f9003e42b6508882096b39655f07490b787f14009e3905ac398fab659bd` |
| An einer Freundin Geburtstag | Corona Elisabeth Wilhelmine Schröter | Anonymous / Unidentified Author ( C. R. ) | [scores/Schröter,_Corona/25_Lieder/19_An_einer_Freundin_Geburtstag/lc6051638.mxl](https://github.com/OpenScore/Lieder/blob/38c5db510224d9facdc4b08d741fc788cfb58ea8/scores/Schr%C3%B6ter%2C_Corona/25_Lieder/19_An_einer_Freundin_Geburtstag/lc6051638.mxl) | CC0 1.0 | `6725180a70c62937c93b121679e5e44593a11da547c1e430d6c4f8cc59fc861f` |
