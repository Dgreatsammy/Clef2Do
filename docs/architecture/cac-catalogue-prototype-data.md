# Hymn catalogue: prototype data and sources

> **Update (D-110):** the demonstration editions and the two demonstration hymns described below were removed from the shipped data; see `CATALOGUE.md`. This file is kept as the record of the prototype data.

The shipped `public/catalogue/cac-catalogue.json` (`dataVersion` 2026-12-15) holds **no real CAC edition**. No verified CAC edition source or permission exists yet, and nothing was scraped. This file lists every fact in the data and where it comes from. A fact without a source is `null` or `unknown` in the data.

## 1. Hymns and scores: the 9 Music Practice Library files

Titles, composers, keys, formats, sha256 values and licences come from `public/library/catalogue.json` (each entry names its source repository, pinned commit and licence). A drift test (`src/catalogue/__tests__/shippedData.test.ts`) fails if a hymn's score no longer matches its library entry.

| Hymn | Score rights (from the library licence field) | Hymn-text rights and first line |
|---|---|---|
| Amazing Grace | licensed, CC0 1.0 | unknown. The file has no lyrics, so the text was not assessed. No first line is shown |
| Silent Night | licensed, CC0 1.0 | unknown, same reason |
| Good King Wenceslas | licensed, CC0 1.0 | unknown, same reason |
| Deck the Halls | licensed, CC0 1.0 | unknown, same reason |
| We Wish You a Merry Christmas | licensed, CC0 1.0 | unknown, same reason |
| Lift Every Voice and Sing | public domain (the file says "Public Domain (Encoding by MSAC: CC0)") | public domain as stated by the score file's source; not independently verified. First line "Lift every voice and sing" is verse 1 of the file's own lyric underlay |
| At Calvary | public domain (the file says "Public Domain") | public domain as stated by the score file's source; not independently verified. First line "Years I spent in vanity and pride" is verse 1 of the file's own underlay |
| Where You Lead | public domain (the file says "Public Domain") | public domain as stated by the score file's source; not independently verified. First line "Father, hear the prayer we offer" is verse 1 of the file's own underlay |
| For a Thousand Tongues | licensed, CC BY 3.0 | licensed, CC BY 3.0, as stated by the score file's source; not independently verified. First line "All-gracious Master, glorious God" is verse 1 of the file's own underlay; the notice "© 2020 C. Michael Pilato. License: CC-BY-3.0" is shown with it |

Full lyrics are stored for none of them (`showFullLyrics` is false everywhere).

**Source-stated rights.** For the four hymns with a public domain or CC BY text status, the only basis is the rights statement inside the library file itself, as recorded in the library catalogue. Nobody has checked the hymn text against an independent source. Their records keep their status and permitted uses (a first line may be shown) and carry `sourceStatedOnly: true`. The card says "as stated by the score file's source; not independently verified". A licence link (`licenceUrl`) is shown next to the notice wherever a record has one.

Ambiguity to flag: the library catalogue lists "O for a thousand tongues to sing" as an alternative title of *For a Thousand Tongues*, but the underlay in the file begins "All-gracious Master, glorious God" (syllables All-gra-cious). The record keeps both and says so in its note. The owner may want to check which text this score is meant to carry.

The `author` of a hymn is set only for *Lift Every Voice and Sing* (the library records the lyricist). The credits of the other files list several names without roles, so no author is assigned.

## 2. Tunes and associations

| Tune | Hymn | Role | Source |
|---|---|---|---|
| New Britain | Amazing Grace | primary | OpenTiles `provenance.json` for the library score names "New Britain"; Wikipedia, "Amazing Grace", revision 1391404051 (<https://en.wikipedia.org/w/index.php?title=Amazing_Grace&oldid=1391404051>), says the words were joined to it in 1835 and it is the tune most often used today |
| Hephzibah (John Jenkins Husband) | Amazing Grace | alternative | same Wikipedia revision: first known setting of the words to music (1808) |
| Arlington | Amazing Grace | alternative | same Wikipedia revision: late 19th century, sung about as often as New Britain |
| Stille Nacht (Franz Xaver Gruber) | Silent Night | primary | tune name recorded in the library catalogue; the OpenTiles provenance file credits Gruber |
| Tempus adest floridum | Good King Wenceslas | primary | OpenTiles `provenance.json` ("spring carol 'Tempus adest floridum', 1582") |
| Nos Galan | Deck the Halls | primary | OpenTiles `provenance.json` ("Welsh carol 'Nos Galan'") |

The OpenTiles provenance files are at <https://github.com/KunalGehlot/OpenTiles> at the commit pinned in the library catalogue (29c35d29d8edd6bcc0406af753fe93acfd341f79), under `catalogue/pieces/<piece>/provenance.json`.

Wikipedia is a secondary source. These pairings are therefore `source-stated`, not `musically-verified`, and none is checked against a hymnbook. Their association sources carry `kind: "secondary"` and their verification records are `partial` with the note "Secondary source only; not checked against a hymnal." The card shows the basis on the tune line, for example "Tune: New Britain (primary, per a secondary source)". The three other pairings carry `kind: "library-provenance"` and show "per its source".

**Many-to-many.** Hymn to tune is many-to-many in the real data: *Amazing Grace* has three tunes with different roles. Tune to hymn is one-to-one in the shipped data. No cited source in the repository or the reachable sources shows a second hymn on one of these tunes, so none was invented. The tune-to-hymn direction ("Other hymns to this tune") is tested with synthetic fixtures in `src/catalogue/__tests__/fixtures.ts`, which are labelled synthetic.

Not recorded for lack of a source: the tune names, composers and metres of *At Calvary*, *Where You Lead*, *For a Thousand Tongues*, *Lift Every Voice and Sing* and *We Wish You a Merry Christmas* are null.

## 3. Metre

Only one metre is recorded: *Amazing Grace*, `8.6.8.6`. The same Wikipedia revision says that hymns of Newton's time were commonly written in common metre (8.6.8.6) and that the tunes Amazing Grace was sung to can all be sung in common metre. That implies the text's metre; it does not state it. The verification record is therefore `partial`, and the card shows "Metre: 8.6.8.6 (not confirmed)". All other metres are null.

## 4. Topics

One topic, "Christmas", on the four hymns whose library category is "Christmas" (Silent Night, Good King Wenceslas, Deck the Halls, We Wish You a Merry Christmas). The source is the library catalogue's category field.

## 5. Demonstration editions

Two editions, both marked `demo: true` and titled "Sample edition — demonstration data, not a real hymnbook" and "Second sample edition — demonstration data, not a real hymnbook" (ids `demo-edition` and `demo-edition-b`, short names "Sample A" and "Sample B"). Their numbers are invented to show:

- the same hymn with different numbers in the two editions (*Amazing Grace* is 5 in A and 105 in B);
- the same number for different hymns ("5" is *Amazing Grace* in A and *Silent Night* in B);
- a number with a letter ("12a" is *Good King Wenceslas* in A).

The numbers carry no meaning and match no real book. The edition-listing rights are `licensed` under this repository's MIT licence, because the project wrote them.

Two further demonstration hymns, "Demonstration hymn, rights unknown" and "Demonstration hymn, restricted" (A numbers 40 and 41), exist only to show that unknown and restricted items are listed and cannot be opened. They have no score and no text.

## 6. Verification records

Every score has a `pass` record from the automated library tests (the file matches its sha256 and imports). No human has checked sol-fa or listened; see the P5 follow-ups in `docs/ROADMAP.md`. Associations have a `pass` record meaning "matches the cited source", not "checked against a hymnbook".
